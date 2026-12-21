/**
 * Turns a proposed action into a preview, checked against the training and nutrition engines.
 * A model only ever names what it wants; the app's own rules build the actual change.
 * Nothing is stored until `decide` is called with "accepted".
 */
import { coachWeek } from './coachWeek'
import { easePreview } from '../engine/review'
import { parseAction, type AiAction } from '../../supabase/functions/_shared/protocol'
import { exerciseById, TRAINING_LIBRARY } from '../data/exercises'
import { isAllowed } from '../engine/constraints'
import { recoveryTrends } from '../engine/analytics'
import { constraintsFor, generateSession, FOCUS_TITLES } from '../engine/generator'
import { makeEasier, makeHarder, shorten, substitutes, swapExercise, withoutEquipment } from '../engine/modify'
import { applyReadiness, readiness } from '../engine/readiness'
import { reportText, weeklyReport } from '../engine/report'
import { moveProblem } from '../engine/schedule'
import type { PlannedSession } from '../engine/types'
import { dayLabel } from '../lib/date'
import { estimateNutrition } from '../nutrition/estimate'
import { restrictionReason, scale, servingView, totals } from '../nutrition/foods'
import { generateDay, generateWeekMenus, replaceMeal, shoppingList } from '../nutrition/planner'
import { mealOfSlot } from '../nutrition/summary'
import { expiry, conflicts, addMemory, KEEP, saveReport, scrub } from '../store/coach'
import { planContext, putMenus } from '../store/nutrition'
import { currentPlan, ensurePlan, regenerate, reschedule, setDaySession, trainingInput } from '../store/training'
import { DAY_SPREAD } from '../data/profileDefaults'
import { labels, readModes, type Mode, type TrainingModes } from '../engine/modes'
import type { Constraints } from '../engine/constraints'
import type { Profile } from '../types'
import type { StatedEquipment } from '../coach/statedEquipment'
import type { Data } from '../store/useStore'

export interface Proposal {
  title: string
  lines: string[]
  warnings: string[]
  /** absent for information-only results: there is nothing to confirm */
  apply?: (d: Data, newId: () => string) => Partial<Data>
  confirmLabel?: string
  /** set on workout proposals: the session the card shows and the limits every edit is checked against */
  session?: PlannedSession
  limits?: Constraints
  /** a tube the user named that isn't in Profile: the card offers to save it, separately */
  saveTube?: { pounds: number; handles: boolean }
}

/**
 * The separate, optional step after a session with a tube the user named: adds that rating
 * (and handles, if they said so) to Profile. The selected tube and training modes stay as they are.
 */
export function saveNamedTube(d: Data, pounds: number, handles: boolean): Partial<Data> {
  if (!d.profile) return {}
  const kit = d.profile.training ?? { modes: [], ratings: [], gear: [], gymDays: [] }
  const gear = handles && !kit.gear.some((g) => g === 'grips' || g === 'handles') ? [...kit.gear, 'handles'] : kit.gear
  return { profile: { ...d.profile, training: { ...kit, ratings: [...new Set([...kit.ratings, pounds])].sort((a, b) => a - b), gear } } }
}

/** The card's own edits to a proposed workout. Each one is re-checked; nothing is saved until confirmed. */
export type WorkoutEdit = { kind: 'easier' } | { kind: 'harder' } | { kind: 'shorten'; minutes: number } | { kind: 'swap'; from: string; to: string }

/** Session and limits are left out, so previews pinned before they existed still match. */
export const previewKey = (p: ProposalResult) => {
  if ('rejected' in p) return JSON.stringify(p)
  const { session: _s, limits: _l, ...rest } = p
  return JSON.stringify(rest)
}
export type ProposalResult = Proposal | { rejected: string }

const no = (rejected: string): ProposalResult => ({ rejected })
const sessionLines = (s: PlannedSession) => s.exercises.map((p) => `${exerciseById(p.exerciseId).name}: ${p.sets} × ${p.reps}${p.weightKg ? ` @ ${p.weightKg} kg` : ''}`)

/**
 * `stated` is what the user's own message said they have (see coach/statedEquipment). It is the only
 * way equipment outside Profile can be used, and only for today's session.
 */
export function propose(action: AiAction, d: Data, today: string, stated: StatedEquipment = {}): ProposalResult {
  if (!parseAction(action)) return no('Invalid or unsupported proposal.')
  const input = trainingInput(d, today)
  if (!input) return no('Set up your profile first.')
  const c = constraintsFor(input)
  const plan = currentPlan(d, today)
  const planned = plan?.days.find((x) => x.date === today && !x.movedTo)?.session
  const checkIn = d.checkIns.find((x) => x.date === today)
  const ready = checkIn ? readiness(checkIn) : null

  const workout = (session: PlannedSession, title: string, limits: Constraints = c, note?: string): ProposalResult => {
    if (ready?.suggestion === 'rest') return no(`Today’s check-in says rest. ${ready.care ?? ''}`.trim())
    if (!plan) return no('There’s no weekly plan yet. Open Home to create one.')
    if (input.workouts.some((w) => w.date === today)) return no('You’ve already trained today. Rest and recover.')
    // The check-in limits apply to anything proposed.
    const safe = ready ? applyReadiness(session, ready, input, limits) : session
    if (!safe?.exercises.length || safe.exercises.some(p => !isAllowed(exerciseById(p.exerciseId), limits))) return no('No safe exercises fit that with your limits and equipment.')
    return workoutProposal(safe, title, limits, note ? [note] : [], today)
  }


  /** A lasting settings change: previews the regenerated week. Completed and edited days are kept. */
  const rebuild = (change: (now: Data) => Partial<Data>, title: string, summary: string[], warnings: string[]): ProposalResult => {
    const patch = change(d)
    const draft = regenerate({ ...d, ...patch }, today)
    const upcoming = draft?.days.filter((x) => x.date >= today && x.type === 'training' && !x.movedTo) ?? []
    const after = trainingInput({ ...d, ...patch }, today)!
    for (const day of upcoming) {
      const limits = constraintsFor(after, day.date)
      if (!day.session?.exercises.length || day.session.exercises.some((p) => !isAllowed(exerciseById(p.exerciseId), limits))) return no('That change leaves a day with no safe workout. Review it in Profile.')
    }
    return {
      title,
      lines: [...summary, ...upcoming.map((x) => `${dayLabel(x.date)} · ${x.session!.title} · ${x.session!.minutes} min${x.edited ? ' (your edit kept)' : ''}`)],
      warnings: [...warnings, 'Past workouts and days you edited stay as they are.'],
      confirmLabel: 'Save this change',
      apply: (now) => { const p = change(now); return { ...p, ...ensurePlan({ ...now, ...p }, today) } },
    }
  }
  const kit = readModes(input.profile.training)
  const withModes = (p: Profile, modes: Mode[]): Profile => {
    const training: TrainingModes = { ...(kit ?? { ratings: [], gear: [], gymDays: [] }), modes, ...(!modes.includes('gym') && { gymDays: [] }) }
    delete training.weekendSplit
    const location = modes.includes('gym') ? (modes.includes('home') || modes.some((m) => m !== 'gym') ? 'both' : 'gym') : 'home'
    return { ...p, training, location }
  }

  switch (action.type) {
    case 'plan_week': return coachWeek(action,d,today)
    case 'ease_recent': {
      const draft = easePreview(input,plan,action.when,action.scope)
      if (!draft.session) return no(draft.error)
      return {title:'Ease an upcoming session',lines:draft.lines,warnings:['Only this session changes.'],confirmLabel:'Apply these changes',
        apply: now => setDaySession(now,draft.date,draft.session)}
    }
    case 'tube_session': {
      const kit = c.training
      const owned = !!kit?.modes.includes('tube') && kit.selected === action.pounds && kit.ratings.includes(action.pounds)
      // A tube outside Profile counts only if the user named this exact rating themselves.
      const named = stated.tube?.pounds === action.pounds ? stated.tube : undefined
      if (!owned && !named) return no('Select this owned tube in Profile first.')
      if (named?.handles === 'no') return no('Which manufacturer-approved grip is available? A tube is never used without one.')
      const savedGrips = kit?.gear.filter((k) => k === 'grips' || k === 'handles') ?? []
      const grips = savedGrips.length ? savedGrips : named?.handles === 'yes' ? ['handles'] : []
      if (!grips.length) return no('Do you have compatible handles or factory grips? Confirm them in Profile first.')
      if (ready?.suggestion === 'light') return no('Your check-in calls for light activity. Skip resisted work today.')
      // One tube, no anchor, for today only: Profile is not changed.
      const temporary = { ...input, profile: { ...input.profile, training: { ...(kit ?? { gymDays: [] }), modes: ['tube'] as ('tube')[], ratings: [action.pounds], selected: action.pounds, gear: grips } } }
      const draft = generateSession(temporary, { id: today + '.tube', focus: 'full', minutes: action.minutes })
      const unsaved = !kit?.ratings.includes(action.pounds)
      const note = owned ? undefined : unsaved
        ? `Uses the ${action.pounds} lb tube you mentioned. It isn’t saved in Profile; this session is for today only.`
        : `Uses your ${action.pounds} lb tube for today only. Your selected tube in Profile is unchanged.`
      const result = workout(draft, `Single ${action.pounds} lb tube · no anchor`, owned ? c : constraintsFor(temporary, today), note)
      if ('rejected' in result || !unsaved) return result
      return { ...result, saveTube: { pounds: action.pounds, handles: !savedGrips.length && named?.handles === 'yes' } }
    }
    case 'generate_workout':
      return workout(generateSession(input, { id: `${today}.coach`, focus: action.focus, minutes: action.minutes, constraints: c }), `${FOCUS_TITLES[action.focus]} workout`)
    case 'custom_workout': {
      // One day only: a temporary copy of the profile shapes the session; nothing in Profile changes.
      let profile: Profile = { ...input.profile }
      let modes: Mode[] | undefined = action.modes ?? kit?.modes
      if (action.venue === 'home') {
        modes = (modes ?? ['home']).filter((m) => m !== 'gym')
        if (!modes.length) modes = ['home']
      }
      if (action.venue === 'gym' && modes && !modes.includes('gym')) modes = [...modes.filter((m) => m !== 'home'), 'gym']
      let note: string | undefined
      if (action.pounds) {
        modes = [...new Set([...(modes ?? []), 'tube' as Mode])]
        const named = stated.tube?.pounds === action.pounds ? stated.tube : undefined
        const saved = !!kit?.ratings.includes(action.pounds)
        // A rating the model supplied without the user naming it is never treated as available.
        if (!saved && !named) return no('That tube isn’t saved in Profile. Tell me its rating yourself, or add it in Profile.')
        if (named?.handles === 'no') return no('Which manufacturer-approved grip is available? A tube is never used without one.')
        if (!kit?.gear.some((g) => g === 'grips' || g === 'handles') && named?.handles !== 'yes') return no('Do you have compatible handles or factory grips for that tube? Confirm them in Profile first, then ask again.')
        if (profile.goal === 'bodyweight') return no('Your bodyweight-only goal excludes tubes. Change your goal to include resisted work first.')
        if (!saved) note = `Uses the ${action.pounds} lb tube you mentioned. It isn’t saved in Profile; this session is for today only.`
      }
      if (modes) {
        profile = withModes(profile, modes)
        if (action.pounds) {
          const grips = profile.training!.gear.some((g) => g === 'grips' || g === 'handles') ? profile.training!.gear : [...profile.training!.gear, 'handles']
          profile.training = { ...profile.training!, ratings: [action.pounds], selected: action.pounds, gear: grips }
        }
      } else if (action.venue) profile.location = action.venue
      if (modes && action.venue) profile.location = action.venue === 'gym' ? 'gym' : 'home'
      const temp = { ...input, profile }
      const limits = constraintsFor(temp, today)
      // Easing removes sets, so an eased session starts a little longer and is trimmed back to the time asked for.
      let session = generateSession(temp, { id: `${today}.coach`, focus: action.focus, minutes: action.easier ? Math.min(120, Math.round(action.minutes * 1.4)) : action.minutes, constraints: limits })
      if (action.easier) {
        session = makeEasier(session)
        if (session.minutes > action.minutes) session = shorten(session, action.minutes)
      }
      const kind = modes && modes.length > 1 && modes.some((m) => m !== 'gym' && m !== 'home') ? 'Beast Mode' : modes?.length ? modes.map((m) => labels[m]).join(' + ') : null
      const where = action.venue === 'home' ? 'Home' : action.venue === 'gym' ? 'Gym' : null
      const title = [where, kind && kind !== where ? kind : null, FOCUS_TITLES[action.focus], action.pounds ? `${action.pounds} lb tube` : null].filter(Boolean).join(' · ')
      const result = workout({ ...session, title }, `${title} · today`, limits, note)
      return 'rejected' in result ? result : { ...result, warnings: ['For today only. Your weekly plan and Profile are unchanged.', ...result.warnings] }
    }
    case 'replace_last': {
      if (!planned?.exercises.length) return no('There’s no workout planned today.')
      if (input.workouts.some((w) => w.date === today)) return no('You’ve already trained today.')
      let next = planned
      const swaps: string[] = []
      for (const p of planned.exercises.slice(-action.count)) {
        const pick = substitutes(p.exerciseId, c, next.exercises.map((x) => x.exerciseId))[0]
        if (!pick) continue
        next = swapExercise(next, p.exerciseId, pick.id, input, c)
        swaps.push(`${exerciseById(p.exerciseId).name} → ${pick.name}`)
      }
      if (!swaps.length) return no('There are no safe alternatives for those exercises with your equipment and limits.')
      const result = workout(next, swaps.length === 1 ? `Swap ${swaps[0]}` : `Swap the last ${swaps.length} exercises`)
      return 'rejected' in result ? result : { ...result, lines: [...swaps, ...result.lines] }
    }
    case 'avoid_exercise': {
      if (!TRAINING_LIBRARY.some((e) => e.id === action.exerciseId)) return no('I don’t recognise that exercise.')
      const ex = exerciseById(action.exerciseId)
      if (input.prefs.avoided.includes(action.exerciseId)) return no(`${ex.name} is already excluded.`)
      return rebuild(
        (now) => ({ exercisePrefs: { ...now.exercisePrefs, favorites: now.exercisePrefs.favorites.filter((x) => x !== action.exerciseId), avoided: [...now.exercisePrefs.avoided.filter((x) => x !== action.exerciseId), action.exerciseId] } }),
        `Stop suggesting ${ex.name}`, [`${ex.name} won’t appear in generated plans or swaps. Undo it from the exercise page.`], [])
    }
    case 'set_modes': {
      const same = kit && kit.modes.length === action.modes.length && action.modes.every((m) => kit.modes.includes(m))
      if (same) return no('Those are already your training modes.')
      if (action.modes.includes('tube') && !kit?.selected) return no('Add your tube rating and grips in Profile before adding tube training.')
      return rebuild((now) => ({ profile: withModes(now.profile!, action.modes) }), `Train with ${action.modes.map((m) => labels[m]).join(' + ')}`,
        [`From now on, your weekly plan uses ${action.modes.map((m) => labels[m]).join(', ')}.`], ['This changes your saved training modes. You can change them back in Profile.'])
    }
    case 'set_days': {
      if (action.days === input.profile.trainingDays.length) return no(`You already train ${action.days} days a week.`)
      if (action.days > c.maxDays) return no(`${action.days} days would exceed your current limit of ${c.maxDays} a week for your level and recovery.`)
      const days = DAY_SPREAD[action.days]
      return rebuild((now) => ({ profile: { ...now.profile!, trainingDays: days, daysPerWeek: action.days } }), `${action.days} training days a week`,
        [`Training days: ${days.map((x) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][x]).join(', ')}.`], ['This changes your saved training days. You can change them in Profile.'])
    }
    case 'recovery_session':
      return workout(generateSession(input, { id: `${today}.recovery`, focus: 'mobility', minutes: action.minutes, constraints: c }), 'Recovery session')
    case 'modify_today':
      if (!planned) return no('There’s no workout planned today.')
      return action.change === 'easier'
        ? workout(makeEasier(planned), 'Easier version of today')
        : workout(withoutEquipment(planned, input, c), 'No-equipment version of today')
    case 'adjust_duration':
      if (!planned) return no('There’s no workout planned today.')
      if (planned.minutes <= action.minutes) return no(`Today’s workout already fits: about ${planned.minutes} minutes.`)
      return workout(shorten(planned, action.minutes), `Today in ${Math.round(action.minutes)} minutes`)
    case 'replace_exercise': {
      if (!planned?.exercises.some((p) => p.exerciseId === action.exerciseId)) return no('That exercise isn’t in today’s workout.')
      const options = substitutes(action.exerciseId, c, planned.exercises.map((p) => p.exerciseId))
      const pick = action.replacementId ? options.find((o) => o.id === action.replacementId) : options[0]
      if (!pick) return no(action.replacementId ? 'That replacement doesn’t fit your equipment and limits.' : 'There’s no safe alternative.')
      return workout(swapExercise(planned, action.exerciseId, pick.id, input, c), `Swap ${exerciseById(action.exerciseId).name} for ${pick.name}`)
    }
    case 'reschedule': {
      if (!plan) return no('There’s no weekly plan yet.')
      const problem = moveProblem(plan, action.from, action.to, d.workouts, today)
      if (problem) return no(problem)
      const title = plan.days.find((x) => x.date === action.from)?.session?.title ?? 'workout'
      return { title: `Move ${title}`, lines: [`From ${dayLabel(action.from)} to ${dayLabel(action.to)}.`], warnings: [], confirmLabel: 'Move it', apply: (now) => reschedule(now, action.from, action.to, today).patch }
    }
    case 'meal_alternative': {
      const ctx = planContext(d)!
      const current = d.menus.find((m) => m.date === today) ?? generateDay(today, ctx)
      const meal = current.meals.find((m) => m.slot === action.slot)
      if (!meal) return no(`Your plan has no ${action.slot.toLowerCase()}.`)
      if (meal.locked || meal.loggedIds?.length) return no(`Your ${action.slot.toLowerCase()} is locked or already eaten.`)
      // replaceMeal only picks from meals that pass the diet and allergy rules.
      const next = replaceMeal(current, action.slot, ctx)
      const replacement = next.meals.find((m) => m.slot === action.slot)!
      if (next === current) return no('No other meal fits your diet and allergies.')
      const n = totals(replacement.items, ctx.custom)
      const showCalories = estimateNutrition(d.profile!, d.nutritionPrefs).showCalories
      return {
        title: `New ${action.slot.toLowerCase()}: ${replacement.name}`,
        lines: [
          ...replacement.items.map((i) => `${servingView(i.foodId, ctx.custom)?.name} × ${i.servings}`),
          `About ${showCalories ? `${Math.round(n.kcal)} kcal, ` : ''}${Math.round(n.protein)} g protein (estimates).`,
        ],
        warnings: [],
        confirmLabel: 'Use this meal',
        apply: (now) => putMenus(now, [next]),
      }
    }
    case 'shopping_list': {
      const ctx = planContext(d)!
      const saved = d.menus.filter((m) => m.date >= today)
      const menus = saved.length ? saved.slice(0, 7) : generateWeekMenus(today, ctx)
      const list = shoppingList(menus, ctx)
      if (!list.lines.length) return no('There’s nothing to buy with your current settings.')
      return {
        title: 'Shopping list',
        lines: [...list.lines.map((l) => `${l.name}: ${l.grams} g`), `About ₹${list.total} at illustrative prices.`],
        warnings: [],
        ...(!saved.length && { confirmLabel: 'Save this meal plan', apply: (now: Data) => putMenus(now, menus) }),
      }
    }
    case 'log_food': {
      const entries = action.items.map((i) => ({ ...i, view: servingView(i.foodId, d.customFoods) }))
      if (entries.some((e) => !e.view)) return no('I don’t recognise one of those foods. Add it from the Nutrition screen.')
      // Recording what was eaten is always allowed, but clashes are pointed out.
      const warnings = entries.flatMap((e) => {
        const reason = restrictionReason(e.foodId, d.profile!.diet, d.nutritionPrefs, d.customFoods)
        return reason ? [`${e.view!.name}: ${reason}`] : []
      })
      return {
        title: `Log ${action.meal.toLowerCase()}`,
        lines: entries.map((e) => `${e.view!.name} × ${e.servings} (${e.view!.serving})`),
        warnings,
        confirmLabel: 'Add to food log',
        apply: (now, newId) => ({
          food: [...now.food, ...entries.map(({ view, servings, foodId }) => {
            const n = scale(view!, servings)
            return { id: newId(), date: today, meal: mealOfSlot(action.meal), name: view!.name, serving: view!.serving, qty: servings, kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat, foodKey: foodId, ...(n.fibre !== undefined && { fibre: n.fibre }) }
          })],
        }),
      }
    }
    case 'weekly_report': {
      const report = weeklyReport(d, today)
      return { title: 'Weekly report', lines: reportText(report).split('\n'), warnings: [], confirmLabel: 'Save report', apply: (now) => saveReport(now, report) }
    }
    case 'explain_progress': {
      if (!input.workouts.length) return no('No workouts recorded yet, so there’s no trend to explain.')
      const report = weeklyReport(d, today)
      const sleep = recoveryTrends(d.checkIns, input.workouts, today).find((r) => r.key === 'sleep')
      return {
        title: 'Your progress',
        lines: [
          `This week: ${report.training.workouts} workouts, ${report.training.volumeKg} kg volume (last week ${report.training.previousVolumeKg} kg).`,
          ...report.strength.slice(0, 4).map((s) => `${exerciseById(s.exerciseId).name}: best ${s.after} ${s.unit}, previously ${s.before}.`),
          ...(sleep?.now != null ? [`Sleep over 14 days: ${sleep.now} h.`] : []),
        ],
        warnings: [],
      }
    }
    case 'remember': {
      const text = scrub(action.text)
      if (!text) return no('There’s nothing to remember there.')
      if (!d.coach.personalise) return no('Personalisation is off, so nothing is remembered.')
      const expires = expiry(text,today)
      const warnings = conflicts(d.coach.memory,text).map(m=>'Replaces “'+m.text+'”')
      return { title: 'Remember this?', lines: [text,...(expires ? ['Expires '+expires] : [])], warnings, confirmLabel: 'Remember', apply: (now, newId) => addMemory(now, text, newId(), today) }
    }
  }
}

function workoutProposal(session: PlannedSession, title: string, limits: Constraints, extra: string[], today: string): Proposal {
  return {
    title,
    lines: [`About ${session.minutes} minutes, replacing today’s plan:`, ...sessionLines(session)],
    warnings: [...extra, ...session.notes],
    confirmLabel: 'Use this workout',
    session,
    limits,
    apply: (now) => setDaySession(now, today, session),
  }
}

/**
 * Applies the card's edits to a workout proposal, rebuilt from current data.
 * Every step is checked against the same limits as the original: equipment, injuries,
 * avoided exercises and today's check-in. One failing edit rejects the whole result.
 */
export function refineWorkout(action: AiAction, edits: WorkoutEdit[], d: Data, today: string, stated: StatedEquipment = {}): ProposalResult {
  const base = propose(action, d, today, stated)
  if (!edits.length || 'rejected' in base) return base
  if (!base.session || !base.limits) return no('This suggestion can’t be edited.')
  const input = trainingInput(d, today)!
  const limits = base.limits
  const check = d.checkIns.find((x) => x.date === today)
  const ready = check ? readiness(check) : null
  let session = base.session
  for (const edit of edits) {
    let next = session
    if (edit.kind === 'easier') next = makeEasier(session)
    else if (edit.kind === 'harder') {
      if (ready && ready.suggestion !== 'normal') return no('Today’s check-in asks for an easier day, so I can’t make this harder.')
      next = makeHarder(session, limits)
      if (next === session) return no('This is already at the most sets for your level.')
    } else if (edit.kind === 'shorten') {
      if (!(edit.minutes >= 10 && edit.minutes < session.minutes)) return no(`Pick a time shorter than ${session.minutes} minutes and at least 10.`)
      next = shorten(session, edit.minutes)
    } else {
      if (!session.exercises.some((p) => p.exerciseId === edit.from)) return no('That exercise isn’t in this workout any more.')
      const options = substitutes(edit.from, limits, session.exercises.map((p) => p.exerciseId))
      if (!options.some((o) => o.id === edit.to)) return no('That replacement doesn’t fit your equipment and limits.')
      next = swapExercise(session, edit.from, edit.to, input, limits)
    }
    if (!next.exercises.length || next.exercises.some((p) => !isAllowed(exerciseById(p.exerciseId), limits))) return no('That change leaves no safe workout.')
    session = next
  }
  const kept = base.warnings.filter((w) => !base.session!.notes.includes(w))
  const result = workoutProposal(session, base.title, limits, kept, today)
  return { ...result, title: `${base.title} (edited)`, ...(base.saveTube && { saveTube: base.saveTube }) }
}

/** Replacement choices for one exercise in a proposed workout, already checked against its limits. */
export function replacementsFor(result: Proposal, exerciseId: string, max = 4) {
  if (!result.session || !result.limits) return []
  return substitutes(exerciseId, result.limits, result.session.exercises.map((p) => p.exerciseId)).slice(0, max)
}

/**
 * Applies or declines one proposal on a message, and records the decision.
 * The proposal is rebuilt from current data, so a stale preview can't be applied.
 */
export function decide(d: Data, conversationId: string, messageId: string, index: number, decision: 'accepted' | 'rejected', today: string, newId: () => string, edits: WorkoutEdit[] = []): { patch: Partial<Data>; error: string | null } {
  const message = d.coach.conversations.find((c) => c.id === conversationId)?.messages.find((m) => m.id === messageId)
  const item = message?.proposals?.[index]
  if (!message || !item || item.decision) return { patch: {}, error: 'That suggestion is no longer available.' }
  // The pinned preview is of the original suggestion; edits are re-applied on top of it.
  if (decision === 'accepted' && item.preview && previewKey(propose(item.action, d, today, item.stated)) !== item.preview) return {patch:{},error:'Your data changed. Ask for a fresh preview.'}
  const result = decision === 'accepted' ? refineWorkout(item.action, edits, d, today, item.stated) : propose(item.action, d, today, item.stated)
  if (decision === 'accepted') {
    if (message.date !== today) return { patch: {}, error: 'That suggestion is out of date. Ask again.' }
    if ('rejected' in result) return { patch: {}, error: result.rejected }
    if (!result.apply) return { patch: {}, error: null }
  }
  const change = decision === 'accepted' && 'apply' in result ? result.apply!(d, newId) : {}
  const coach = (change as Partial<Data>).coach ?? d.coach
  const title = 'title' in result ? result.title : item.action.type.replaceAll('_', ' ')
  return {
    error: null,
    patch: {
      ...change,
      coach: {
        ...coach,
        history: [...coach.history, { id: newId(), date: today, type: item.action.type, title, decision }].slice(-KEEP.history),
        conversations: coach.conversations.map((c) =>
          c.id !== conversationId ? c : { ...c, messages: c.messages.map((m) => (m.id !== messageId ? m : { ...m, proposals: m.proposals!.map((p, i) => (i === index ? { ...p, decision } : p)) })) },
        ),
      },
    },
  }
}
