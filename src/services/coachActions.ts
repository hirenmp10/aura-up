/**
 * Turns a proposed action into a preview, checked against the training and nutrition engines.
 * A model only ever names what it wants; the app's own rules build the actual change.
 * Nothing is stored until `decide` is called with "accepted".
 */
import { coachWeek } from './coachWeek'
import { easePreview } from '../engine/review'
import { parseAction, type AiAction } from '../../supabase/functions/_shared/protocol'
import { exerciseById } from '../data/exercises'
import { isAllowed } from '../engine/constraints'
import { recoveryTrends } from '../engine/analytics'
import { constraintsFor, generateSession, FOCUS_TITLES } from '../engine/generator'
import { makeEasier, shorten, substitutes, swapExercise, withoutEquipment } from '../engine/modify'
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
import { currentPlan, reschedule, setDaySession, trainingInput } from '../store/training'
import type { Data } from '../store/useStore'

export interface Proposal {
  title: string
  lines: string[]
  warnings: string[]
  /** absent for information-only results: there is nothing to confirm */
  apply?: (d: Data, newId: () => string) => Partial<Data>
  confirmLabel?: string
}

export const previewKey = (p: ProposalResult) => JSON.stringify(p)
export type ProposalResult = Proposal | { rejected: string }

const no = (rejected: string): ProposalResult => ({ rejected })
const sessionLines = (s: PlannedSession) => s.exercises.map((p) => `${exerciseById(p.exerciseId).name}: ${p.sets} × ${p.reps}${p.weightKg ? ` @ ${p.weightKg} kg` : ''}`)

export function propose(action: AiAction, d: Data, today: string): ProposalResult {
  if (!parseAction(action)) return no('Invalid or unsupported proposal.')
  const input = trainingInput(d, today)
  if (!input) return no('Set up your profile first.')
  const c = constraintsFor(input)
  const plan = currentPlan(d, today)
  const planned = plan?.days.find((x) => x.date === today && !x.movedTo)?.session
  const checkIn = d.checkIns.find((x) => x.date === today)
  const ready = checkIn ? readiness(checkIn) : null

  const workout = (session: PlannedSession, title: string): ProposalResult => {
    if (ready?.suggestion === 'rest') return no(`Today’s check-in says rest. ${ready.care ?? ''}`.trim())
    if (!plan) return no('There’s no weekly plan yet. Open Home to create one.')
    if (input.workouts.some((w) => w.date === today)) return no('You’ve already trained today. Rest and recover.')
    // The check-in limits apply to anything proposed.
    const safe = ready ? applyReadiness(session, ready, input, c) : session
    if (!safe?.exercises.length || safe.exercises.some(p => !isAllowed(exerciseById(p.exerciseId), c))) return no('No safe exercises fit that with your limits and equipment.')
    return {
      title,
      lines: [`About ${safe.minutes} minutes, replacing today’s plan:`, ...sessionLines(safe)],
      warnings: safe.notes,
      confirmLabel: 'Use this workout',
      apply: (now) => setDaySession(now, today, safe),
    }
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
      if (!kit?.modes.includes('tube') || kit.selected !== action.pounds || !kit.ratings.includes(action.pounds)) return no('Select this owned tube in Profile first.')
      if (!kit.gear.some(k => k === 'grips' || k === 'handles')) return no('Do you have compatible handles or factory grips? Confirm them in Profile first.')
      const temporary = { ...input, profile:{ ...input.profile,training:{ ...kit,modes:['tube'] as ('tube')[],gear:kit.gear.filter(k=>['handles','grips'].includes(k)) } } }
      if (ready?.suggestion === 'light') return no('Your check-in calls for light activity. Skip resisted work today.')
      const draft = generateSession(temporary,{id:today+'.tube',focus:'full',minutes:action.minutes})
      return workout(draft, `Single ${action.pounds} lb tube · no anchor`)
    }
    case 'generate_workout':
      return workout(generateSession(input, { id: `${today}.coach`, focus: action.focus, minutes: action.minutes, constraints: c }), `${FOCUS_TITLES[action.focus]} workout`)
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

/**
 * Applies or declines one proposal on a message, and records the decision.
 * The proposal is rebuilt from current data, so a stale preview can't be applied.
 */
export function decide(d: Data, conversationId: string, messageId: string, index: number, decision: 'accepted' | 'rejected', today: string, newId: () => string): { patch: Partial<Data>; error: string | null } {
  const message = d.coach.conversations.find((c) => c.id === conversationId)?.messages.find((m) => m.id === messageId)
  const item = message?.proposals?.[index]
  if (!message || !item || item.decision) return { patch: {}, error: 'That suggestion is no longer available.' }
  const result = propose(item.action, d, today)
  if (decision === 'accepted' && item.preview && previewKey(result) !== item.preview) return {patch:{},error:'Your data changed. Ask for a fresh preview.'}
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
