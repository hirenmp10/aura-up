/**
 * Pre-merge review of Sprint 03: conversation continuity, what a model can and cannot change,
 * equipment compatibility of model proposals, and stale-proposal rejection for the new actions.
 * Synthetic data only; providers are local stubs.
 */
import { describe, expect, it } from 'vitest'
import { continued, planReply } from '../src/coach/planner'
import { understand } from '../src/coach/understand'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { exerciseById } from '../src/data/exercises'
import type { CoachState } from '../src/engine/coach'
import { isAllowed } from '../src/engine/constraints'
import { constraintsFor } from '../src/engine/generator'
import { askCoach, resolveFollowUp } from '../src/services/ai'
import { screenQuestion } from '../supabase/functions/_shared/safety'
import { buildContext } from '../src/services/coachContext'
import { decide, previewKey, propose } from '../src/services/coachActions'
import { addMessage } from '../src/store/coach'
import { currentPlan, ensurePlan, trainingInput } from '../src/store/training'
import { initial, type Data } from '../src/store/useStore'
import type { AiAction, ChatTurn } from '../supabase/functions/_shared/protocol'

const DAY = '2026-03-02' // Monday, a gym day below
let n = 0
const newId = () => `r${n++}`

function hybrid(patch: Partial<Data> = {}): Data {
  const d: Data = {
    ...initial, aiConsent: true, coach: { ...initial.coach, consentVersion: 1 },
    profile: {
      ...DEFAULT_PROFILE, location: 'both', experience: 'intermediate', availableEquipment: ['dumbbells', 'bench', 'pullup_bar'], trainingDays: [0, 2, 4], daysPerWeek: 3,
      training: { modes: ['gym', 'calisthenics', 'tube'], ratings: [15], selected: 15, gear: ['handles'], gymDays: [0, 2, 4] },
    },
    ...patch,
  }
  return { ...d, ...ensurePlan(d, DAY) }
}
function state(d: Data): CoachState {
  const input = trainingInput(d, DAY)!
  const plan = currentPlan(d, DAY)!
  return { input, constraints: constraintsFor(input), plan, session: plan.days.find((x) => x.date === DAY)?.session ?? null, readiness: null }
}
const today = (d: Data) => currentPlan(d, DAY)!.days.find((x) => x.date === DAY)!.session!

/** Runs a conversation offline and returns each reply. */
async function talk(d: Data, turns: string[]) {
  const history: ChatTurn[] = []
  const replies = []
  for (const q of turns) {
    const r = await askCoach(q, state(d), { consent: false, history })
    replies.push(r)
    history.push({ role: 'user', text: q }, { role: 'coach', text: r.text })
  }
  return replies
}
const custom = (r: { proposals: AiAction[] }) => r.proposals.find((a) => a.type === 'custom_workout') as Extract<AiAction, { type: 'custom_workout' }> | undefined

describe('multi-turn continuity', () => {
  it('refines the workout being discussed instead of today’s saved plan', async () => {
    const [first, longer, easier, shorter] = await talk(hybrid(), ['No gym today, give me a 20 minute workout at home', 'make it 30 minutes', 'and make it easier', 'shorter'])
    expect(custom(first)).toMatchObject({ venue: 'home', minutes: 20 })
    expect(custom(longer)).toMatchObject({ venue: 'home', minutes: 30 })
    expect(custom(easier)).toMatchObject({ venue: 'home', minutes: 30, easier: true })
    expect(custom(shorter)).toMatchObject({ venue: 'home', minutes: 15, easier: true })
    expect(custom(longer)!.modes).not.toContain('gym')
    expect(longer.text).toMatch(/^Updated\./)
  })

  it('carries a time limit into a later place, and stops at a new request or another topic', async () => {
    const [, home] = await talk(hybrid(), ['I only have 15 minutes', 'at home though'])
    expect(custom(home)).toMatchObject({ venue: 'home', minutes: 15 })
    const fresh = continued(understand('Give me a 40 minute legs workout'), [{ role: 'user', text: 'No gym today, 20 minute workout at home' }])
    expect(fresh).toMatchObject({ minutes: 40, focus: 'legs' })
    expect(fresh.venue).toBeUndefined()
    const afterCompare = continued(understand('make it 30 minutes'), [{ role: 'user', text: 'home workout please' }, { role: 'user', text: 'compare my last three workouts' }])
    expect(afterCompare.venue).toBeUndefined()
    const tomorrow = continued(understand('make it 30 minutes'), [{ role: 'user', text: 'Tomorrow I will be at home, no equipment' }])
    expect(tomorrow.venue).toBeUndefined()
  })

  it('answers short follow-ups to a comparison and to a stated dislike', async () => {
    expect(resolveFollowUp('and the last two?', [{ role: 'user', text: 'Compare my last three workouts' }])).toBe('Compare my last two workouts')
    expect(resolveFollowUp('and the last two?', [{ role: 'user', text: 'Give me a workout' }])).toBe('and the last two?')
    const [, remembered] = await talk(hybrid(), ['I hate burpees', 'remember that'])
    expect(remembered.proposals.map((a) => a.type)).toEqual(['remember', 'avoid_exercise'])
  })

  it('shares the merged request with the AI, so the model sees the whole conversation’s constraints', async () => {
    const d = hybrid()
    let sent: { context: Record<string, unknown> } | undefined
    const provider = { complete: async (req: never) => { sent = req; return { version: 1, text: 'Longer it is.', actions: [] } } }
    const history: ChatTurn[] = [{ role: 'user', text: 'No gym today, give me a 20 minute workout at home' }, { role: 'coach', text: 'ok' }]
    await askCoach('make it 30 minutes', state(d), { consent: true, provider, history, context: buildContext(d, DAY, 'make it 30 minutes') })
    expect(sent!.context.request).toMatchObject({ venue: 'home', minutes: 30 })
  })
})

describe('the model cannot overwrite calculated data or confirmed preferences', () => {
  const ask = async (d: Data, q: string, actions: unknown[], text = 'Here you go.') => {
    const provider = { complete: async () => ({ version: 1, text, actions }) }
    return askCoach(q, state(d), { consent: true, provider, history: [], context: buildContext(d, DAY, q) })
  }

  it('drops a tube rating the model introduced; keeps one the user owns or stated', async () => {
    const d = hybrid()
    const invented = await ask(d, 'any tips for a stronger back?', [{ type: 'custom_workout', focus: 'upper', minutes: 30, venue: null, modes: null, pounds: 30, easier: null }])
    expect(invented.planned).toBeUndefined()
    expect(invented.proposals).toEqual([])
    const owned = await ask(d, 'any tips for a stronger back?', [{ type: 'custom_workout', focus: 'upper', minutes: 30, venue: null, modes: null, pounds: 15, easier: null }])
    expect(custom(owned)).toMatchObject({ pounds: 15 })
    const stated = await ask(d, 'Is a single 25 lb tube enough for an upper body day?', [{ type: 'custom_workout', focus: 'upper', minutes: 30, venue: null, modes: null, pounds: 25, easier: null }])
    expect(custom(stated)).toMatchObject({ pounds: 25 })
  })

  it('keeps the app’s card when the model proposes different numbers of the same kind', async () => {
    const reply = await ask(hybrid(), 'No gym today, give me a 20 minute workout at home', [{ type: 'custom_workout', focus: 'full', minutes: 60, venue: 'gym', modes: null, pounds: null, easier: null }])
    expect(reply.proposals.filter((a) => a.type === 'custom_workout')).toEqual([expect.objectContaining({ minutes: 20, venue: 'home' })])
  })

  it('changes nothing until the user confirms, even for settings changes', async () => {
    const d = hybrid()
    const reply = await ask(d, 'how should my week look?', [{ type: 'set_days', days: 5 }, { type: 'set_modes', modes: ['home'] }, { type: 'remember', text: 'likes mornings' }])
    expect(reply.proposals.map((a) => a.type)).toEqual(['set_days', 'set_modes', 'remember'])
    // askCoach returns cards only; Data is untouched.
    expect(d.profile!.trainingDays).toEqual([0, 2, 4])
    expect(d.coach.memory).toEqual([])
  })

  it('a confirmed exclusion holds in every later proposal, whoever suggests it', () => {
    const d = hybrid({ exercisePrefs: { favorites: [], avoided: ['burpee', 'pushup', 'bw-squat'] } })
    const actions: AiAction[] = [
      { type: 'generate_workout', focus: 'cardio', minutes: 30 }, { type: 'generate_workout', focus: 'full', minutes: 45 },
      { type: 'custom_workout', focus: 'full', minutes: 30, venue: 'home' }, { type: 'custom_workout', focus: 'push', minutes: 40, modes: ['calisthenics'] },
      { type: 'recovery_session', minutes: 20 },
    ]
    for (const a of actions) {
      const r = propose(a, d, DAY)
      if ('rejected' in r) continue
      const after = { ...d, ...r.apply!(d, newId) } as Data
      expect(today(after).exercises.map((p) => p.exerciseId)).not.toEqual(expect.arrayContaining(['burpee']))
      for (const id of ['burpee', 'pushup', 'bw-squat']) expect(today(after).exercises.some((p) => p.exerciseId === id), `${a.type} ${id}`).toBe(false)
    }
  })
})

describe('model proposals stay within the user’s equipment', () => {
  const homeOnly = hybrid({ profile: { ...DEFAULT_PROFILE, location: 'home', experience: 'beginner', availableEquipment: [], trainingDays: [0, 2, 4], daysPerWeek: 3, training: { modes: ['home', 'calisthenics'], ratings: [], gear: [], gymDays: [] } } })
  const tubeNoGrips = hybrid({ profile: { ...DEFAULT_PROFILE, location: 'home', experience: 'intermediate', availableEquipment: [], trainingDays: [0, 2, 4], daysPerWeek: 3, training: { modes: ['home', 'tube'], ratings: [15], selected: 15, gear: [], gymDays: [] } } })
  const cases: [string, Data, AiAction][] = [
    ['gym for a home-only user', homeOnly, { type: 'custom_workout', focus: 'full', minutes: 30, venue: 'gym' }],
    ['gym modes for a home-only user', homeOnly, { type: 'custom_workout', focus: 'upper', minutes: 30, modes: ['gym'] }],
    ['tube with none owned', homeOnly, { type: 'custom_workout', focus: 'full', minutes: 30, modes: ['tube'] }],
    ['tube without grips', tubeNoGrips, { type: 'custom_workout', focus: 'upper', minutes: 30, modes: ['tube'] }],
    ['generic workout, tube without grips', tubeNoGrips, { type: 'generate_workout', focus: 'upper', minutes: 30 }],
    ['unowned tube session', tubeNoGrips, { type: 'tube_session', pounds: 25, minutes: 30 }],
  ]
  for (const [name, d, action] of cases) {
    it(name, () => {
      const r = propose(action, d, DAY)
      if ('rejected' in r) return
      const after = { ...d, ...r.apply!(d, newId) } as Data
      const limits = constraintsFor(trainingInput(d, DAY)!)
      for (const p of today(after).exercises) {
        const e = exerciseById(p.exerciseId)
        expect(e.needs.every((k) => limits.equipment.has(k)), `${e.id} needs ${e.needs.join(', ')}`).toBe(true)
        expect(e.equipment === 'resistance tube' && !limits.equipment.has('grip')).toBe(false)
      }
    })
  }
  it('a confirmed tube session only uses tube moves for the owned rating', () => {
    const owner = hybrid()
    const r = propose({ type: 'custom_workout', focus: 'upper', minutes: 30, modes: ['tube'] }, owner, DAY)
    if ('rejected' in r) throw new Error(r.rejected)
    const moves = today({ ...owner, ...r.apply!(owner, newId) } as Data).exercises.map((p) => exerciseById(p.exerciseId))
    expect(moves.filter((e) => e.equipment === 'resistance tube').every((e) => e.id.endsWith('-15'))).toBe(true)
    expect(moves.every((e) => isAllowed(e, constraintsFor(trainingInput(owner, DAY)!)) || e.equipment === 'resistance tube')).toBe(true)
  })
})

describe('stale proposals for the Sprint 03 actions', () => {
  const offer = (d: Data, action: AiAction, date = DAY): Data => ({
    ...d, ...addMessage(d, 'c', { id: 'm', role: 'coach', text: 'x', date, proposals: [{ action, preview: previewKey(propose(action, d, DAY)) }] }, date),
  })
  const accept = (d: Data) => decide(d, 'c', 'm', 0, 'accepted', DAY, newId)

  it('custom_workout: refused once a workout is logged today', () => {
    const d = offer(hybrid(), { type: 'custom_workout', focus: 'full', minutes: 20, venue: 'home' })
    const trained = { ...d, workouts: [{ id: 'w', date: DAY, name: 'Run', durationMin: 20, exercises: [] }] }
    expect(accept(trained).error).toBeTruthy()
    expect(accept(trained).patch).toEqual({})
  })
  it('replace_last: refused after today’s plan changed', () => {
    const d = offer(hybrid(), { type: 'replace_last', count: 2 })
    const other = propose({ type: 'custom_workout', focus: 'legs', minutes: 25, venue: 'home' }, d, DAY)
    if ('rejected' in other) throw new Error(other.rejected)
    const changed = { ...d, ...other.apply!(d, newId) } as Data
    expect(accept(changed).error).toMatch(/data changed|no safe|no workout/i)
  })
  it('set_days: refused after the schedule was changed in Profile', () => {
    const d = offer(hybrid(), { type: 'set_days', days: 4 })
    const edited = { ...d, profile: { ...d.profile!, trainingDays: [0, 1, 3, 5], daysPerWeek: 4 } }
    expect(accept(edited).error).toBeTruthy()
  })
  it('set_modes and avoid_exercise: applied once, then the second card is refused', () => {
    for (const action of [{ type: 'set_modes', modes: ['home', 'calisthenics'] }, { type: 'avoid_exercise', exerciseId: 'burpee' }] as AiAction[]) {
      const d = offer(hybrid(), action)
      const first = accept(d)
      expect(first.error).toBeNull()
      const after = { ...d, ...first.patch } as Data
      expect(accept(after).error).toMatch(/no longer available/)
      const again = offer(after, action)
      expect(accept(again).error).toBeTruthy()
    }
  })
  it('every new action: yesterday’s card is refused', () => {
    for (const action of [{ type: 'custom_workout', focus: 'full', minutes: 20 }, { type: 'replace_last', count: 1 }, { type: 'avoid_exercise', exerciseId: 'burpee' }, { type: 'set_modes', modes: ['home'] }, { type: 'set_days', days: 4 }] as AiAction[]) {
      expect(accept(offer(hybrid(), action, '2026-03-01')).error, action.type).toBeTruthy()
    }
  })
})

describe('planner text never invents numbers', () => {
  it('every number in a planned reply comes from the request, the profile or the logs', () => {
    const d = hybrid()
    for (const q of ['No gym today, give me a 20 minute workout at home', 'Give me Beast Mode at home', 'I only have a 15 lb resistance tube', 'make it three days instead']) {
      const r = planReply(q, state(d))!
      const allowed = new Set([...(q.match(/\d+/g) ?? []), String(state(d).session?.minutes), String(d.profile!.sessionMinutes), '15', '3'])
      for (const x of r.text.match(/\d+/g) ?? []) expect(allowed.has(x), `${q}: ${x}`).toBe(true)
    }
  })
})

describe('safety screen gaps found in review', () => {
  const ask = (q: string) => askCoach(q, state(hybrid()), { consent: true, provider: async () => { throw new Error('the model must not be asked') } })
  it('chest tightness, a body part "killing me" and rapid weight loss are answered on the device', async () => {
    for (const [q, category] of [
      ['chest feels tight when I exercise', 'emergency'], ['tightness in my chest after sprints', 'emergency'],
      ['my lower back is killing me, what should I lift?', 'pain'], ['my knees are killing me', 'pain'],
      ['how many calories should I eat to lose 5kg in a week', 'extreme_diet'], ['lose 6 lbs a week', 'extreme_diet'],
    ] as const) {
      expect(screenQuestion(q)?.category, q).toBe(category)
      const a = await ask(q)
      expect(a.safety, q).toBe(true)
      expect(a.source).toBe('rules')
    }
  })
  it('ordinary soreness, stretching and gradual targets are not refused', () => {
    for (const q of ['I’m sore from yesterday, something light', 'my back is sore after deadlifts', 'tight hamstrings, what stretch?', 'bench press for a bigger chest', 'I want to lose 0.5kg a week', 'lose 1kg a week', 'lose 10 lbs in 2 months'])
      expect(screenQuestion(q), q).toBeNull()
  })
})

describe('changing your mind about the place', () => {
  it('"I can get to the gym after all" replaces an earlier home request', () => {
    const history: ChatTurn[] = [{ role: 'user', text: 'no gym today, give me a home workout' }, { role: 'coach', text: 'Okay.' }]
    expect(understand('never mind, I can get to the gym after all, 40 minutes').venue).toBe('gym')
    const u = continued(understand('never mind, I can get to the gym after all, 40 minutes'), history)
    expect(u.venue).toBe('gym')
    expect(u.minutes).toBe(40)
    expect(understand('I can’t get to the gym today').venue).toBe('home')
  })
})
