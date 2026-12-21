/**
 * Turns an understood request into a reply grounded in recorded data plus validated proposals.
 * Numbers here come from the app's own calculations; a model may only explain them (see `draft`).
 * Returns null when the request isn't one this planner handles, so the existing coach answers.
 */
import type { AiAction, ChatTurn } from '../../supabase/functions/_shared/protocol'
import { PROGRESSIONS, STEP_GOALS } from '../data/calisthenics'
import { exerciseById } from '../data/exercises'
import { isAllowed } from '../engine/constraints'
import { exerciseTrends, muscleFrequency, weeklyComparison } from '../engine/analytics'
import type { CoachState } from '../engine/coach'
import { labels, modes as MODE_ORDER, readModes, type Mode, type TrainingModes } from '../engine/modes'
import { completed } from '../engine/review'
import type { Focus } from '../engine/types'
import { doneSets, workoutVolume } from '../lib/calc'
import { addDays } from '../lib/date'
import type { WorkoutLog } from '../types'
import { understand, type Understanding } from './understand'

export interface PlannedReply {
  text: string
  proposals: AiAction[]
  /** what the app understood, shared with an AI as context.request */
  request: Record<string, unknown>
  /** facts and the validated change, shared with an AI as context.draft */
  draft: string[]
  kind: string
}

const REVIEW = /review|difficult|too hard|couldn['’]?t finish|flagged|final two|yesterday/i
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** The training area a logged workout mostly hit: legs, upper body or both. */
function areaOf(w: WorkoutLog): Focus {
  const groups = w.exercises.filter((e) => e.sets.some((s) => s.done)).map((e) => exerciseById(e.exerciseId)?.muscle)
  const legs = groups.filter((g) => g === 'Legs').length
  const upper = groups.filter((g) => g && ['Chest', 'Back', 'Shoulders', 'Arms'].includes(g)).length
  return legs && legs >= upper * 2 ? 'legs' : upper && upper >= legs * 2 ? 'upper' : 'full'
}

/** "a full-body session", "an upper-body session", "a leg session". */
function sessionOf(focus: Focus) {
  const label = ({ full: 'full-body', upper: 'upper-body', lower: 'lower-body', legs: 'leg' } as Partial<Record<Focus, string>>)[focus] ?? focus
  return `${/^[aeiou]/.test(label) ? 'an' : 'a'} ${label} session`
}

/** Monday of the week that holds a date key. */
const mondayOf = (key: string) => addDays(key, -((new Date(`${key}T12:00:00`).getDay() + 6) % 7))

/** Best completed set of one exercise in each workout that has one, oldest first: heaviest, then most reps. */
function bestSets(id: string, logs: WorkoutLog[]) {
  return logs.flatMap((w) => {
    const sets = w.exercises.filter((e) => e.exerciseId === id).flatMap((e) => e.sets.filter((x) => x.done && x.reps > 0))
    if (!sets.length) return []
    const top = sets.reduce((a, b) => (b.weight > a.weight || (b.weight === a.weight && b.reps > a.reps) ? b : a))
    return [top.weight > 0 ? `${+top.weight.toFixed(2)} kg × ${top.reps}` : `${top.reps} reps`]
  })
}

function sessionSummary(w: WorkoutLog) {
  const volume = Math.round(workoutVolume(w))
  const names = [...new Set(w.exercises.filter((e) => e.sets.some((s) => s.done)).map((e) => exerciseById(e.exerciseId)?.name ?? 'Unknown'))]
  return `${w.date} · ${plural(doneSets(w), 'completed set')} · ${w.durationMin} min · ${w.name}${volume ? ` · ${volume} kg volume` : ''}${w.feedback ? ` · difficulty ${w.feedback.difficulty}/5` : ''} · ${names.slice(0, 4).join(', ')}${names.length > 4 ? '…' : ''}`
}

/** The disciplines available today for a request, starting from the user's saved selection. */
export function todaysModes(u: Understanding, kit: TrainingModes | undefined): Mode[] | undefined {
  const saved = kit?.modes
  let modes = new Set<Mode>(saved ?? [])
  // Beast Mode adds a tube only when one is owned with confirmed grips or handles; never a stacked setup.
  const tubeReady = !!kit?.selected && kit.gear.some((g) => g === 'grips' || g === 'handles')
  if (u.beast) modes = new Set<Mode>([...modes, 'calisthenics', ...(u.pounds || tubeReady ? ['tube' as Mode] : [])])
  for (const m of u.modes ?? []) modes.add(m)
  if (u.onlyKit && u.modes?.length) modes = new Set(u.modes)
  if (u.venue === 'home') { modes.delete('gym'); if (u.beast || saved?.includes('home')) modes.add('home') }
  if (u.venue === 'gym') { modes.add('gym'); modes.delete('home') }
  if (!modes.size) return u.venue === 'home' ? ['home'] : undefined
  return MODE_ORDER.filter((m) => modes.has(m))
}

/** Least-trained area over 28 days, from logged sets. */
function neglected(workouts: WorkoutLog[], today: string): { focus: Focus; evidence: string } {
  const rows = muscleFrequency(workouts, today)
  const sets = (m: string) => rows.find((r) => r.muscle === m)?.sets ?? 0
  const upper = sets('Chest') + sets('Back') + sets('Shoulders') + sets('Arms')
  const lower = sets('Legs')
  const evidence = rows.length ? `Last 28 days: ${rows.slice(0, 5).map((r) => `${r.muscle} ${r.sets} sets`).join(', ')}.` : 'No sets logged in the last 28 days.'
  if (!rows.length) return { focus: 'full', evidence }
  if (lower * 2 < upper) return { focus: 'legs', evidence }
  if (upper < lower) return { focus: 'upper', evidence }
  return { focus: 'full', evidence }
}

/** Slots a follow-up can refine. */
/** Equipment a message names, by Profile id. Only kit the Profile can list. */
const NAMED_KIT: [RegExp, string, string][] = [
  [/\bbarbells?\b/, 'barbell', 'A barbell'], [/\bdumb-?bells?\b/, 'dumbbells', 'Dumbbells'],
  [/\b(cables?|cable machine)\b/, 'cables', 'A cable machine'], [/\bpull-?up bar\b/, 'pullup_bar', 'A pull-up bar'],
]
/** "barbell bench press at home" when Profile lists no barbell: say so instead of silently leaving it out. */
const unsavedKit = (text: string, saved: string[]) => NAMED_KIT.filter(([r, id]) => r.test(text) && !saved.includes(id)).map(([, , name]) => name)

const CARRY = ['minutes', 'venue', 'modes', 'pounds', 'easier', 'harder', 'tired', 'focus', 'beast', 'onlyKit', 'basedOnHistory'] as const
const hasSlots = (u: Understanding) => CARRY.some((k) => u[k] !== undefined)
/** Turns that ask about something else end a refinement chain. */
const otherIntent = (u: Understanding) => !!(u.compareLast || u.improving || u.replaceLast || u.dislikes || u.days || u.quitGym || u.skill || u.tomorrow || u.explain || u.setModes || u.progressOf || u.weekSummary || u.repeat)
const REFINES = /^(?:ok(?:ay)?|and|but|actually|also|now|then|instead|make it|can you make it|maybe|what about|how about)\b|\b(?:though|instead|too)\W*$/
const FRESH = /\b(?:give me|make me|build me|create|design|suggest|plan me|i want|i need|can i get)\b[^.]{0,30}\b(?:workout|session|routine)\b/

/**
 * "Make it 30 minutes", "and easier", "at home though": a short follow-up refines the workout the
 * user was just discussing, so earlier constraints (place, kit, time) carry over until a new request.
 */
export function continued(u: Understanding, history: ChatTurn[]): Understanding {
  if (!hasSlots(u) || otherIntent(u) || (FRESH.test(u.text) && !REFINES.test(u.text))) return u
  const earlier: Understanding[] = []
  for (const turn of [...history].reverse().filter((h) => h.role === 'user').slice(0, 3)) {
    const p = understand(turn.text)
    if (!hasSlots(p) || otherIntent(p)) break
    earlier.unshift(p)
    if (!REFINES.test(p.text)) break // the request the chain started from
  }
  if (!earlier.length) return u
  const merged: Understanding = { text: u.text }
  for (const p of [...earlier, u]) {
    for (const k of CARRY) if (p[k] !== undefined) (merged as unknown as Record<string, unknown>)[k] = p[k]
    if (p.easier) delete merged.harder
    if (p.harder) { delete merged.easier; delete merged.tired }
  }
  return { ...u, ...merged, wantsWorkout: true }
}

/** Where the user is on the pull-up ladder, from logged sets only, and the next step their kit and limits allow. */
function pullUpLadder(logs: WorkoutLog[], state: CoachState) {
  const steps = PROGRESSIONS.pullup.steps
  const done = (id: string) => logs.filter((w) => w.exercises.some((e) => e.exerciseId === id && e.sets.some((s) => s.done && s.reps > 0))).length
  const reached = steps.reduce((at, id, i) => (done(id) ? i : at), -1)
  const allowed = steps.filter((id, i) => i > reached && isAllowed(exerciseById(id), state.constraints))
  const at = reached >= 0 ? `Your furthest logged step is ${exerciseById(steps[reached]).name} (${plural(done(steps[reached]), 'day')}).` : ''
  const next = allowed[0]
  if (!next) return at
  const goal = STEP_GOALS[steps[reached] ?? '']
  return [at, `Next step on the ladder: ${exerciseById(next).name}${goal && reached >= 0 ? ` once ${exerciseById(steps[reached]).name} feels solid at ${goal}` : ''}.`].filter(Boolean).join(' ')
}

export function planReply(question: string, state: CoachState, history: ChatTurn[] = []): PlannedReply | null {
  const asked = understand(question)
  const u = continued(asked, history)
  const { input, session } = state
  const today = input.today
  const kit = readModes(input.profile.training)
  const logs = completed(input.workouts, today)
  const request: Record<string, unknown> = Object.fromEntries(Object.entries(u).filter(([k, v]) => k !== 'text' && v !== undefined && v !== false))
  const reply = (kind: string, text: string, proposals: AiAction[] = [], draft: string[] = []): PlannedReply => ({ kind, text, proposals, request, draft: [text, ...draft].slice(0, 12) })
  const lastUser = [...history].reverse().find((h) => h.role === 'user')?.text ?? ''

  // Permanent change of where the user trains.
  if (u.quitGym) {
    const current = kit?.modes ?? (input.profile.location === 'gym' ? ['gym' as Mode] : [])
    if (!current.includes('gym') && input.profile.location !== 'gym') return reply('quit_gym', 'Your weekly plan already trains you without a gym, so nothing needs to change.')
    const next = current.filter((m) => m !== 'gym')
    const modes: Mode[] = next.length ? (next.includes('home') ? next : ['home', ...next]) : ['home']
    return reply('quit_gym',
      `Understood — that’s a lasting change, not just today. I can switch your weekly default to ${list(modes.map((m) => labels[m]))} so future sessions are built for home. Your workout history stays as it is.`,
      [{ type: 'set_modes', modes }])
  }

  // Exercise dislikes become a real exclusion, not just a note.
  if (u.dislikes?.length) {
    const names = u.dislikes.map((id) => exerciseById(id).name)
    const fresh = u.dislikes.filter((id) => !input.prefs.avoided.includes(id))
    if (!fresh.length) return reply('dislike', `${list(names)} ${names.length > 1 ? 'are' : 'is'} already excluded from your plans.`)
    return reply('dislike',
      `Noted. I can stop suggesting ${list(fresh.map((id) => exerciseById(id).name))} in generated plans and swaps. You can undo it from the exercise page.`,
      fresh.slice(0, 3).map((exerciseId) => ({ type: 'avoid_exercise', exerciseId }) as AiAction))
  }

  // A lasting change of disciplines ("calisthenics only from now on", "add tubes to my weekly plan").
  if (u.setModes && u.modes?.length) {
    const current: Mode[] = kit?.modes ?? (input.profile.location === 'gym' ? ['gym'] : input.profile.location === 'home' ? ['home'] : ['gym', 'home'])
    const wanted = new Set<Mode>(u.setModes === 'only' ? u.modes : [...current, ...u.modes])
    const modes = MODE_ORDER.filter((m) => wanted.has(m))
    if (modes.length === current.length && modes.every((m) => current.includes(m))) return reply('set_modes', `Your weekly plan already uses ${list(modes.map((m) => labels[m]))}.`)
    return reply('set_modes',
      `That’s a lasting change, not just today. I can switch your weekly plan to ${list(modes.map((m) => labels[m]))}, so future sessions are built from ${modes.length > 1 ? 'those' : 'that'}. Your workout history stays as it is.`,
      [{ type: 'set_modes', modes }])
  }

  if (u.days && !u.minutes) {
    if (u.days === input.profile.trainingDays.length) return reply('days', `Your plan already has ${u.days} training days a week.`)
    return reply('days', `I can rebuild this week’s plan around ${u.days} training days. Edited or completed days stay as they are.`, [{ type: 'set_days', days: u.days }])
  }

  // "Sub out the final two moves" is about today; "the final two were too hard yesterday" is a review.
  const aboutReview = REVIEW.test(question.replace(/\b(?:last|final) (?:one|two|three|\d)(?: exercises?| moves?)?\b/gi, ''))
  if (u.replaceLast && !REVIEW.test(lastUser) && !aboutReview) {
    if (!session?.exercises.length) return reply('replace_last', 'There’s no workout planned for today. Which session should I change?')
    const n = Math.min(u.replaceLast, session.exercises.length)
    const names = session.exercises.slice(-n).map((p) => exerciseById(p.exerciseId).name)
    return reply('replace_last', `Here are swaps for the last ${n === 1 ? 'exercise' : `${n} exercises`} in today’s plan (${list(names)}). Replacements train the same movement or muscle and fit your equipment and limits.`, [{ type: 'replace_last', count: n }])
  }

  if (u.weekSummary) {
    const start = u.weekSummary === 'this' ? mondayOf(today) : addDays(mondayOf(today), -7)
    const end = u.weekSummary === 'this' ? today : addDays(start, 6)
    const week = logs.filter((w) => w.date >= start && w.date <= end)
    const label = `${u.weekSummary === 'this' ? 'This week' : 'Last week'} (${start} to ${end})`
    if (!week.length) return reply('week_summary', `${label}: no completed workouts recorded.`)
    const sets = week.reduce((n, w) => n + doneSets(w), 0)
    const minutes = week.reduce((n, w) => n + (w.durationMin || 0), 0)
    return reply('week_summary', [`${label}: ${plural(week.length, 'workout')}, ${plural(sets, 'completed set')}, ${minutes} min.`, ...week.map(sessionSummary)].join('\n'))
  }

  if (u.repeat) {
    const day = addDays(today, -1)
    const yesterday = logs.filter((w) => w.date === day).at(-1)
    const source = u.repeat === 'yesterday' ? yesterday : logs.at(-1)
    if (!source) return reply('repeat', u.repeat === 'yesterday' && logs.length ? `I don’t see a completed workout yesterday. Your last one was ${logs.at(-1)!.name} on ${logs.at(-1)!.date}. Say “same as last time” to base today on it.` : 'There’s no completed workout recorded yet to repeat.')
    const focus = areaOf(source)
    const minutes = Math.max(10, Math.min(120, u.minutes ?? source.durationMin ?? input.profile.sessionMinutes))
    const easier = !!(u.easier || u.tired)
    const modes = todaysModes(u, kit)
    const action: AiAction = { type: 'custom_workout', focus, minutes, ...(u.venue && { venue: u.venue }), ...(modes && { modes }), ...(easier && { easier: true }) }
    const names = [...new Set(source.exercises.filter((e) => e.sets.some((x) => x.done)).map((e) => exerciseById(e.exerciseId)?.name).filter(Boolean))].slice(0, 4)
    return reply('repeat',
      `Based on ${source.name} on ${source.date} (${list(names as string[])}): ${sessionOf(focus)} of up to ${minutes} minutes${easier ? ', with fewer sets and longer rests' : ''}. It uses the same focus and your current kit, not an exact copy of every set. It only replaces today.`,
      [action], [sessionSummary(source)])
  }

  if (u.compareLast) {
    const recent = logs.slice(-u.compareLast)
    if (!recent.length) return reply('compare', 'There are no completed workouts recorded yet, so there’s nothing to compare.')
    const lines = recent.map(sessionSummary)
    const shared = [...new Set(recent.flatMap((w) => w.exercises.map((e) => e.exerciseId)))].filter((id) => recent.filter((w) => w.exercises.some((e) => e.exerciseId === id && e.sets.some((s) => s.done))).length >= 2)
    const moves = shared.slice(0, 3).map((id) => `${exerciseById(id).name}: ${bestSets(id, recent).join(' → ')}`)
    const caveat = recent.length < u.compareLast ? `Only ${plural(recent.length, 'completed workout')} recorded. ` : ''
    return reply('compare', [`${caveat}Your last ${plural(recent.length, 'workout')}, oldest first:`, ...lines, ...(moves.length ? ['Same exercises, best set each time:', ...moves] : ['They share no exercise, so sets and volume aren’t directly comparable.'])].join('\n'))
  }

  // "Did my squat go up?": one exercise's logged sets, not a general verdict.
  if (u.progressOf?.length) {
    const lines = u.progressOf.slice(0, 2).map((id) => {
      const name = exerciseById(id).name
      const best = bestSets(id, logs)
      if (!best.length) return `${name}: no completed sets logged yet, so there’s nothing to compare.`
      const trend = exerciseTrends(logs).find((t) => t.exerciseId === id)
      const change = trend?.changePct ?? null
      const verdict = change === null ? `${plural(best.length, 'logged session')}; I need three to call a trend` : change > 0 ? `up ${change}%` : change < 0 ? `down ${-change}%` : 'no change'
      return `${name}: ${verdict} (best set each session: ${best.slice(-5).join(' → ')}).`
    })
    return reply('progress', [...lines, 'This compares your best logged sets; it can’t judge technique or how a set felt.'].join('\n'))
  }

  if (u.improving) {
    if (logs.length < 3) return reply('improving', `I can’t tell yet: ${plural(logs.length, 'completed workout')} recorded. I need at least three sessions of the same exercise to see a trend, so keep logging and ask again.`)
    const trends = exerciseTrends(logs).filter((t) => t.changePct !== null).sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0))
    const week = weeklyComparison(logs, today)
    const up = trends.filter((t) => (t.changePct ?? 0) > 0)
    const flat = trends.filter((t) => t.changePct === 0 || (t.changePct ?? 0) < 0)
    const lines = [
      ...up.slice(0, 3).map((t) => `${exerciseById(t.exerciseId).name}: +${t.changePct}% over ${t.sessions} sessions`),
      ...flat.slice(0, 2).map((t) => `${exerciseById(t.exerciseId).name}: ${t.changePct}% over ${t.sessions} sessions`),
      ...week.slice(0, 3).map((r) => `${r.label}: ${r.current} this week vs ${r.previous} last week`),
    ]
    const verdict = !trends.length
      ? 'No single exercise has three logged sessions yet, so I can’t measure a trend honestly.'
      : up.length > flat.length ? 'Yes — on the evidence you’ve logged, most repeated exercises are moving up.' : up.length ? 'Partly. Some exercises are moving up, others are flat or down.' : 'Not on these numbers: your repeated exercises are flat or down.'
    const factors: string[] = []
    if (u.stalled) {
      const recent = logs.filter((w) => w.date >= addDays(today, -27))
      const planned = input.profile.trainingDays.length * 4
      factors.push(`Last 28 days: ${plural(recent.length, 'completed workout')} against about ${planned} planned.`)
      const rated = recent.filter((w) => w.feedback)
      if (rated.length) {
        const avg = rated.reduce((n, w) => n + w.feedback!.difficulty, 0) / rated.length
        factors.push(`Average difficulty you rated: ${avg.toFixed(1)}/5${avg < 2.5 ? ', so sessions may be too easy to drive change' : avg > 4 ? ', so recovery may be holding you back' : ''}.`)
      }
      if (flat.length) factors.push(`Flat or down: ${list(flat.slice(0, 3).map((t) => exerciseById(t.exerciseId).name))}. Adding a rep or a small load step there is the usual next move.`)
      factors.push('Sleep, food and stress also matter, and I can’t see them from your log.')
    }
    return reply('improving', [verdict, ...lines, ...factors, 'Trends compare first and last best sets; they can’t judge technique or how a set felt.'].join('\n'))
  }

  if (u.skill === 'pullup') {
    const pulls = logs.filter((w) => w.exercises.some((e) => e.exerciseId === 'pullup' && e.sets.some((s) => s.done && s.reps > 0)))
    const assisted = pulls.filter((w) => w.practice?.pullup?.assistance)
    const unassisted = pulls.filter((w) => !w.practice?.pullup?.assistance)
    const best = Math.max(0, ...unassisted.flatMap((w) => w.exercises.filter((e) => e.exerciseId === 'pullup').flatMap((e) => e.sets.filter((s) => s.done).map((s) => s.reps))))
    const rows = logs.filter((w) => w.exercises.some((e) => ['db-row', 'band-row', 'lat-pull', 'prone-w'].includes(e.exerciseId))).length
    const bar = input.profile.availableEquipment.includes('pullup_bar')
    const evidence = best ? `You’ve logged an unassisted best of ${plural(best, 'rep')}.` : assisted.length ? `You’ve logged ${plural(assisted.length, 'assisted session')} and no unassisted rep yet.` : 'I don’t see any pull-up sets in your log yet.'
    const ladder = pullUpLadder(logs, state)
    const text = [
      `Great goal. ${evidence} ${rows ? `You’ve also logged rowing work on ${plural(rows, 'day')}.` : ''}`.trim(),
      'A safe path: build pulling strength with rows and pulldowns, practise hanging and slow lowering only when your shoulders are pain-free, and treat band assistance as a separate record. I won’t mark you ready from a single session.',
      ladder,
      bar ? 'You have a pull-up bar listed, so I can add a pulling session today.' : 'There’s no pull-up bar in your equipment, so I’ll focus on rows for now. Add one in Profile when you have it.',
    ].filter(Boolean).join('\n')
    return reply('skill', text, [
      { type: 'remember', text: 'Goal: first unassisted pull-up' },
      { type: 'custom_workout', focus: 'pull', minutes: Math.min(45, input.profile.sessionMinutes) },
    ])
  }

  if (u.explain && !u.wantsWorkout) {
    const planned = session?.exercises ?? []
    if (!planned.length) return null
    return reply('explain', [`Why today’s ${session!.title} looks like this:`, ...planned.slice(0, 6).map((p) => `${exerciseById(p.exerciseId).name}: ${p.why ?? 'fits your plan.'}`)].join('\n'))
  }

  // A one-off session shaped by today's constraints.
  const changesToday = u.skipFocus || u.venue || u.pounds || u.beast || u.modes?.length || u.basedOnHistory || (u.tired && u.wantsWorkout) || (u.focus && u.wantsWorkout && u.focus !== session?.focus)
  // "This weekend" on a Saturday or Sunday means today.
  const weekendNow = /^(this|on the|at the|over the) weekend$/.test(u.when ?? '') && [0, 6].includes(new Date(`${today}T12:00:00`).getDay())
  if (u.tomorrow && !weekendNow && (u.wantsWorkout || u.venue)) {
    const when = u.when ?? 'tomorrow'
    return reply('tomorrow', `That’s about ${when}, so I’ve left today’s plan alone. Ask me ${when === 'tomorrow' ? 'tomorrow' : 'on the day'} and I’ll build the session around what you have then. To keep it in mind until then, say “Remember …”.`)
  }
  // "bro i'm tired today": a lighter version of today's own plan, still behind confirmation.
  if (u.tired && !u.wantsWorkout && !u.tomorrow && !otherIntent(u) && session?.exercises.length) {
    return reply('easier_today', `Thanks for telling me. Here’s a lighter version of today’s ${session.title}: fewer sets and longer rests. Nothing changes until you confirm.`, [{ type: 'modify_today', change: 'easier' }])
  }
  // Recovery requests keep their dedicated recovery session.
  if (u.wantsWorkout && changesToday && u.focus !== 'mobility') {
    const modes = todaysModes(u, kit)
    const pick = u.basedOnHistory ? neglected(logs, today) : null
    const focus: Focus = u.focus ?? pick?.focus ?? session?.focus ?? 'full'
    const minutes = Math.max(10, Math.min(120, u.minutes ?? session?.minutes ?? input.profile.sessionMinutes))
    const easier = !!(u.easier || u.tired)
    const action: AiAction = {
      type: 'custom_workout', focus, minutes: Math.round(minutes),
      ...(u.venue && { venue: u.venue }), ...(modes && { modes }), ...(u.pounds && { pounds: u.pounds }), ...(easier && { easier: true }),
    }
    const where = u.venue === 'home' ? 'at home' : u.venue === 'gym' ? 'at the gym' : ''
    const shown = (modes ?? []).filter((m) => m !== 'home' && m !== 'gym')
    const kitText = u.pounds ? ` with your ${u.pounds} lb tube` : shown.length ? ` with ${list(shown.map((m) => labels[m]))}` : ''
    const opener = u !== asked ? 'Updated. ' : u.skipFocus ? `No ${u.skipFocus === 'legs' ? 'legs' : u.skipFocus === 'upper' ? 'upper body' : u.skipFocus} today. ` : u.venue === 'home' && /gym/.test(u.text) ? 'No gym today — no problem. ' : u.tired ? 'Thanks for telling me you’re tired; I’ll keep it lighter. ' : u.beast ? 'Beast Mode it is. ' : ''
    const basis = pick ? `${pick.evidence} ${focus === 'full' && !u.focus ? 'That’s fairly balanced, so it’s full-body.' : 'I picked the area you’ve trained least.'} ` : ''
    const missing = unsavedKit(u.text, input.profile.availableEquipment)
    const unsaved = missing.length ? ` ${list(missing)} ${missing.length > 1 ? 'aren’t' : 'isn’t'} in your Profile equipment, so this uses only what you’ve saved. If you have it, add it in Profile and ask again.` : ''
    const owned = u.pounds && kit?.ratings.length && !kit.ratings.includes(u.pounds) ? ` Your profile lists ${list(kit.ratings.map((r) => `${r} lb`))}; this one-off uses the ${u.pounds} lb you mentioned.` : ''
    return reply('custom_workout',
      `${opener}Here’s ${sessionOf(focus)} of up to ${minutes} minutes ${where}${kitText}${easier ? ', with fewer sets and longer rests' : ''}. ${basis}It only replaces today; your weekly plan stays the same.${owned}${unsaved}`.replace(/\s+/g, ' ').trim(),
      [action], pick ? [pick.evidence] : [])
  }
  return null
}

export const recentWindow = (today: string) => addDays(today, -27)
