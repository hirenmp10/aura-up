/** Offline, rule-based coach. Matches intents by keyword and answers from the user's own data. */
import { exerciseById, TRAINING_LIBRARY } from '../data/exercises'
import { addDays, dayLabel } from '../lib/date'
import { nutritionReply, type NutritionState } from '../nutrition/coach'
import type { DayMenu } from '../nutrition/types'
import { completionRate, muscleFrequency, weeklyComparison } from './analytics'
import { areasFromText, type Constraints } from './constraints'
import { generateSession, type TrainingInput } from './generator'
import { makeEasier, shorten, substitutes, swapExercise } from './modify'
import type { Readiness } from './readiness'
import { missedDays, nextFreeDay } from './schedule'
import type { PlannedSession, WeekPlan } from './types'

export interface CoachState {
  input: TrainingInput
  constraints: Constraints
  plan?: WeekPlan
  session: PlannedSession | null
  readiness: Readiness | null
  nutrition?: NutritionState
}

export type CoachAction =
  | { type: 'save-session'; label: string; date: string; session: PlannedSession }
  | { type: 'start'; label: string; session: PlannedSession }
  | { type: 'move'; label: string; from: string; to: string }
  | { type: 'open'; label: string; path: '/' | '/progress' | '/workouts' | '/nutrition' | '/nutrition?tab=plan' | '/nutrition?tab=shop' }
  | { type: 'save-menus'; label: string; menus: DayMenu[] }
  | { type: 'ask'; label: string; question: string }

export interface CoachReply { text: string; actions: CoachAction[] }

export type Intent = 'safety' | 'today' | 'why' | 'replace' | 'missed' | 'short' | 'progress' | 'easier' | 'muscles' | 'help'

export const QUICK_QUESTIONS = [
  'What should I train today?', 'Why was this exercise selected?', 'Replace this exercise', 'I missed yesterday’s workout',
  'I only have 15 minutes', 'Show my weekly progress', 'Make today’s workout easier', 'What muscle groups have I trained?',
]

export function detectIntent(q: string): Intent {
  const s = q.toLowerCase()
  if (/chest pain|faint|dizz|can'?t breathe|breathless|numb|injur|\bpain\b|hurts?\b|swollen|swell(ed|ing)\b/.test(s)) return 'safety'
  if (/\bwhy\b/.test(s)) return 'why'
  if (/replace|swap|substitute|instead|alternative/.test(s)) return 'replace'
  if (/miss|skipped/.test(s)) return 'missed'
  if (/\d+\s*min|less time|short on time|quick/.test(s)) return 'short'
  if (/easier|tired|too hard|exhausted/.test(s)) return 'easier'
  if (/muscle/.test(s)) return 'muscles'
  if (/progress|this week|weekly|how am i/.test(s)) return 'progress'
  if (/today|train|workout|what should/.test(s)) return 'today'
  return 'help'
}

/** The exercise named in the question, else null. */
const namedExercise = (q: string, s: PlannedSession | null) => {
  const text = q.toLowerCase()
  return s?.exercises.find((p) => text.includes(exerciseById(p.exerciseId).name.toLowerCase()))?.exerciseId
    ?? TRAINING_LIBRARY.find((e) => text.includes(e.name.toLowerCase()))?.id
}

const list = (s: PlannedSession) => s.exercises.map((p) => `• ${exerciseById(p.exerciseId).name}: ${p.sets} × ${p.reps}`).join('\n')

export function coachReply(question: string, state: CoachState): CoachReply {
  const { input, constraints: c, plan, session, readiness } = state
  const { today, workouts } = input
  const intent = detectIntent(question)
  const reply = (text: string, actions: CoachAction[] = []): CoachReply => ({ text, actions })
  const ask = (label: string, q = label): CoachAction => ({ type: 'ask', label, question: q })

  if (intent === 'safety') {
    const areas = areasFromText(question)
    return reply(
      `I can’t assess pain or symptoms. Stop any exercise that causes it. For chest pain, fainting or trouble breathing, call your local emergency number now. For pain that is sharp or lasts more than a few days, see a doctor or physiotherapist.${areas.length ? ' Record it in today’s check-in and I’ll leave out exercises that load that area.' : ''}`,
      [{ type: 'open', label: 'Open check-in', path: '/' }],
    )
  }
  const food = state.nutrition && nutritionReply(question, state.nutrition)
  if (food) return food
  if (readiness?.suggestion === 'rest' &&['today', 'short', 'easier', 'replace'].includes(intent)) {
    return reply(`Today I recommend rest. ${readiness.care ?? readiness.reasons.join(' ')}`)
  }
  if (intent === 'progress') {
    if (!workouts.length) return reply('You haven’t logged a workout yet, so there’s no progress to show. Your first one starts the record.', [ask('What should I train today?')])
    const rows = weeklyComparison(workouts, today)
    const done = completionRate(plan, workouts, today)
    return reply(
      `This week so far:\n${rows.map((r) => `• ${r.label}: ${r.current} (last week by now: ${r.previous})`).join('\n')}${done ? `\nPlanned sessions completed: ${done.done} of ${done.due}.` : ''}`,
      [{ type: 'open', label: 'Full progress', path: '/progress' }],
    )
  }
  if (intent === 'muscles') {
    const m = muscleFrequency(workouts, today)
    return reply(m.length ? `In the last 4 weeks:\n${m.map((x) => `• ${x.muscle}: ${x.sets} sets over ${x.sessions} session${x.sessions > 1 ? 's' : ''}`).join('\n')}` : 'No workouts logged in the last 4 weeks, so no muscle groups to report.')
  }
  if (intent === 'missed') {
    const missed = plan ? missedDays(plan, workouts, today).at(-1) : undefined
    if (!plan || !missed) return reply('I don’t see a missed session in this week’s plan. You’re on track to continue as scheduled.', [ask('What should I train today?')])
    const to = nextFreeDay(plan, missed.date, workouts, today)
    const when = missed.date === addDays(today, -1) ? 'yesterday' : `on ${dayLabel(missed.date)}`
    return to
      ? reply(`You missed ${missed.session!.title} ${when}. I can move it to ${dayLabel(to)}. I won’t stack two sessions in one day.`, [{ type: 'move', label: `Move to ${dayLabel(to)}`, from: missed.date, to }])
      : reply(`You missed ${missed.session!.title} ${when}. There’s no free day left without crowding your recovery, so let it go and carry on. One missed session makes little difference.`)
  }

  if (!session || !session.exercises.length) {
    if (intent === 'help') return help()
    const extra = generateSession(input, { id: `${today}.extra`, focus: 'mobility', minutes: 15, constraints: c })
    return reply('Nothing is scheduled today. Rest is part of the plan, but here’s a gentle option if you’d like to move.', extra.exercises.length ? [{ type: 'save-session', label: 'Add 15 min mobility', date: today, session: extra }] : [])
  }

  switch (intent) {
    case 'today':
      return reply(`${session.title}, about ${session.minutes} minutes:\n${list(session)}${readiness ? `\nAdjusted for your check-in: ${readiness.reasons[0]}` : ''}`, [
        { type: 'start', label: 'Start workout', session },
        ask('Make it easier', 'Make today’s workout easier'),
        ask('Only 15 minutes', 'I only have 15 minutes'),
      ])
    case 'why': {
      const id = namedExercise(question, session)
      const p = session.exercises.find((x) => x.exerciseId === id)
      if (p) return reply(`${exerciseById(p.exerciseId).name}: ${p.why}`, [ask('Replace it', `Replace ${exerciseById(p.exerciseId).name}`)])
      return reply('Which exercise?', session.exercises.map((x) => ask(exerciseById(x.exerciseId).name, `Why was ${exerciseById(x.exerciseId).name} selected?`)))
    }
    case 'replace': {
      const id = namedExercise(question, session)
      if (!id || !session.exercises.some((p) => p.exerciseId === id)) {
        return reply('Which exercise should I replace?', session.exercises.map((x) => ask(exerciseById(x.exerciseId).name, `Replace ${exerciseById(x.exerciseId).name}`)))
      }
      const options = substitutes(id, c, session.exercises.map((p) => p.exerciseId)).slice(0, 3)
      if (!options.length) return reply(`There’s no safe alternative to ${exerciseById(id).name} with your equipment and limits. You can remove it from today’s session.`)
      return reply(`Alternatives to ${exerciseById(id).name} that fit your equipment and limits:`, options.map((o) => ({ type: 'save-session', label: `Use ${o.name}`, date: today, session: swapExercise(session, id, o.id, input, c) })))
    }
    case 'short': {
      const minutes = Math.min(120, Math.max(10, Number(question.match(/(\d+)\s*min/i)?.[1] ?? 15)))
      if (session.minutes <= minutes) {
        return reply(`Today’s workout already fits: about ${session.minutes} minutes.`, [{ type: 'start', label: 'Start workout', session }])
      }
      const short = shorten(session, minutes)
      return reply(`Here’s a shorter version, about ${short.minutes} minutes:\n${list(short)}`, [{ type: 'save-session', label: 'Use this version', date: today, session: short }])
    }
    case 'easier': {
      const easy = makeEasier(session)
      if (session.exercises.every((p) => p.sets === 1 && !p.weightKg)) {
        return reply('Today is already about as light as it gets. Take longer rests, do fewer reps, or take the day off. That’s fine too.')
      }
      return reply(`Easier version, with fewer sets and longer rest:\n${list(easy)}`, [{ type: 'save-session', label: 'Use easier version', date: today, session: easy }])
    }
    default:
      return help()
  }

  function help() {
    return reply('I’m a rule-based assistant, so I understand a set of topics rather than free conversation. Try one of these:', QUICK_QUESTIONS.slice(0, 4).map((q) => ask(q)))
  }
}
