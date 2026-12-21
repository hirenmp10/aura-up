/**
 * Sprint 05 Coach: short, casual messages and follow-ups, and the coaching-style preference.
 * Every change is still a proposal; nothing is saved before the user confirms.
 */
import { describe, expect, it } from 'vitest'
import { normalise, understand } from '../src/coach/understand'
import { styleReply } from '../src/coach/tone'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import type { CoachState } from '../src/engine/coach'
import { constraintsFor } from '../src/engine/generator'
import { askCoach } from '../src/services/ai'
import { buildContext } from '../src/services/coachContext'
import { propose, saveNamedTube } from '../src/services/coachActions'
import { statedEquipment } from '../src/coach/statedEquipment'
import { setTone, type CoachTone } from '../src/store/coach'
import { currentPlan, ensurePlan, trainingInput } from '../src/store/training'
import { initial, type Data } from '../src/store/useStore'
import type { WorkoutLog } from '../src/types'
import { SYSTEM_PROMPT } from '../supabase/functions/_shared/anthropic'

const DAY = '2026-03-02' // Monday
const feedback = { difficulty: 2, energy: 3, fatigue: 3, satisfaction: 3, discomfort: false, discomfortNotes: '' }
const log = (id: string, date: string, kg: number, squat = 60): WorkoutLog => ({
  id, date, name: 'Strength', durationMin: 40, feedback,
  exercises: [{ exerciseId: 'bench', sets: [{ weight: kg, reps: 8, done: true }] }, { exerciseId: 'squat', sets: [{ weight: squat, reps: 8, done: true }] }],
})
const HISTORY = [log('a', '2026-02-20', 40), log('b', '2026-02-24', 42.5), log('c', '2026-02-27', 45), log('d', '2026-03-01', 45)]

function data(workouts: WorkoutLog[] = HISTORY): Data {
  const d: Data = {
    ...initial, workouts,
    profile: {
      ...DEFAULT_PROFILE, location: 'both', experience: 'intermediate', availableEquipment: ['dumbbells', 'bench', 'pullup_bar'], trainingDays: [0, 2, 4], daysPerWeek: 3,
      training: { modes: ['gym', 'calisthenics'], ratings: [15], selected: 15, gear: ['handles'], gymDays: [0, 2, 4] },
    },
  }
  return { ...d, ...ensurePlan(d, DAY) }
}
const state = (d: Data): CoachState => {
  const input = trainingInput(d, DAY)!
  const plan = currentPlan(d, DAY)!
  return { input, constraints: constraintsFor(input), plan, session: plan.days.find((x) => x.date === DAY)?.session ?? null, readiness: null }
}
const ask = async (q: string, d = data(), history: { role: 'user' | 'coach'; text: string }[] = [], tone?: CoachTone) => {
  const before = JSON.stringify(d)
  const a = await askCoach(q, state(d), { consent: false, history, tone })
  expect(JSON.stringify(d)).toBe(before)
  return a
}
const valid = (p: Parameters<typeof propose>[0], d = data()) => {
  const r = propose(p, d, DAY)
  expect('rejected' in r ? r.rejected : '').toBe('')
}

describe('casual messages', () => {
  it('"bro i am tired today" offers a lighter version of today', async () => {
    const a = await ask('bro i am tired today')
    expect(a.proposals).toEqual([{ type: 'modify_today', change: 'easier' }])
    valid(a.proposals[0])
  })
  it('"i dont wanna do legs today" builds an upper-body session, and the reverse', async () => {
    const a = await ask('i dont wanna do legs today')
    expect(a.proposals[0]).toMatchObject({ type: 'custom_workout', focus: 'upper' })
    expect(a.text).toContain('an upper-body session')
    valid(a.proposals[0])
    expect(understand('not feeling upper body today').focus).toBe('legs')
    expect(understand('my legs are sore').skipFocus).toBeUndefined()
  })
  it('"only resistance tubes today" uses tubes alone', async () => {
    expect((await ask('only resistance tubes today')).proposals[0]).toMatchObject({ type: 'custom_workout', modes: ['tube'] })
  })
  it('does not read "how come" as "how core", or a hotel stay as a plateau', () => {
    expect(normalise('how come')).toBe('how come')
    expect(understand('stuck in a hotel room tonight').stalled).toBeUndefined()
    expect(understand('stuck at the airport, 20 minutes')).toMatchObject({ venue: 'home', minutes: 20 })
  })
})

describe('history questions', () => {
  it('summarises last week from logged workouts only', async () => {
    const a = await ask('what did we do last week?')
    expect(a.text).toContain('Last week (2026-02-23 to 2026-03-01): 3 workouts')
    expect(a.proposals).toEqual([])
    expect((await ask('what did we do last week', data([]))).text).toContain('no completed workouts recorded')
  })
  it('explains a lack of progress with measured factors and says what it can’t see', async () => {
    const flat = [log('a', '2026-02-20', 40, 60), log('b', '2026-02-24', 40, 60), log('c', '2026-02-27', 40, 60)]
    const a = await ask('why am i not progressing?', data(flat))
    expect(a.text).toContain('Last 28 days: 3 completed workouts against about 12 planned.')
    expect(a.text).toContain('Average difficulty you rated: 2.0/5, so sessions may be too easy')
    expect(a.text).toContain('Flat or down: Barbell Bench Press and Barbell Back Squat')
    expect(a.text).toContain('I can’t see them from your log')
  })
  it('"same as yesterday but easier" bases today on yesterday’s focus, not a copy', async () => {
    const a = await ask('same as yesterday but easier')
    expect(a.proposals[0]).toMatchObject({ type: 'custom_workout', easier: true })
    expect(a.text).toContain('Based on Strength on 2026-03-01')
    expect(a.text).toContain('not an exact copy')
    valid(a.proposals[0])
    expect((await ask('same as yesterday', data(HISTORY.slice(0, 3)))).text).toContain('I don’t see a completed workout yesterday')
  })
})

describe('corrections keep earlier constraints', () => {
  it('"actually make it 30 minutes" keeps "gym is closed"', async () => {
    const a = await ask('actually make it 30 minutes', data(), [{ role: 'user', text: 'gym is closed' }, { role: 'coach', text: 'Okay.' }])
    expect(a.proposals[0]).toMatchObject({ type: 'custom_workout', venue: 'home', minutes: 30 })
  })
})

describe('coaching style', () => {
  const reply = { proposals: [{ type: 'custom_workout', focus: 'full', minutes: 20 }] as never[], request: { minutes: 20, venue: 'home' } }
  const text = 'No gym today — no problem. Here’s a full-body session of up to 20 minutes at home. It only replaces today; your weekly plan stays the same.'
  it('friendly leaves text alone; professional and short drop the casual opener', () => {
    expect(styleReply(text, 'friendly', reply)).toBe(text)
    expect(styleReply(text, 'professional', reply)).toMatch(/^Here’s a full-body session/)
    expect(styleReply(text, 'short', reply)).toBe('Here’s a full-body session of up to 20 minutes at home. It only replaces today; your weekly plan stays the same.')
  })
  it('motivational and detailed add framing but keep every fact', () => {
    expect(styleReply(text, 'motivational', reply)).toContain(text)
    const detailed = styleReply(text, 'detailed', reply)
    expect(detailed).toContain(text)
    expect(detailed).toContain('What I used from your message: 20 minutes; no gym.')
  })
  it('applies to the app’s own replies and reaches the AI as profile.tone', async () => {
    expect((await ask('gym is closed', data(), [], 'professional')).text).not.toContain('no problem')
    const d = { ...data(), ...setTone(data(), 'short') } as Data
    expect((buildContext(d, DAY) as { profile: { tone: string } }).profile.tone).toBe('short')
    expect(SYSTEM_PROMPT).toContain('profile.tone')
  })
})

describe('resistance tubes in conversation (review set r033, r035, r036)', () => {
  const ask = (q: string, d = data([])) => askCoach(q, state(d), { consent: false })

  // Product decision (docs/sprint-06/COACH-DECISIONS.md#unsaved-tubes): a tube the user names
  // themselves may be used for today only, clearly marked as unsaved; Profile never changes.
  const R033 = 'I’ve got a 10 lb tube with handles at work, 20 minutes'
  const noGrips = (): Data => { const d = data([]); return { ...d, profile: { ...d.profile!, training: { ...d.profile!.training!, gear: [] } } } }

  it('a tube the user names but has not saved is offered for today only, marked unsaved (r033)', async () => {
    const d = data([])
    const reply = await ask(R033, d)
    expect(reply.proposals[0]).toEqual({ type: 'tube_session', minutes: 20, pounds: 10 })
    const stated = statedEquipment(R033)
    expect(stated).toEqual({ tube: { pounds: 10, handles: 'yes' } })
    const p = propose(reply.proposals[0], d, DAY, stated)
    if ('rejected' in p) throw new Error(p.rejected)
    expect(p.warnings.join(' ')).toMatch(/isn’t saved in Profile/)
    expect(p.saveTube).toEqual({ pounds: 10, handles: false })
    expect(p.limits?.ratings ?? [10]).toEqual([10])
    const after = { ...d, ...p.apply!(d, () => 'id') }
    expect(after.profile).toEqual(d.profile)
  })

  it('without the user’s own words the same tube is refused: a model-supplied rating is never trusted', async () => {
    const d = data([])
    expect(propose({ type: 'tube_session', minutes: 20, pounds: 10 }, d, DAY)).toMatchObject({ rejected: 'Select this owned tube in Profile first.' })
    // the user named a different rating than the proposal uses
    expect(propose({ type: 'tube_session', minutes: 20, pounds: 20 }, d, DAY, statedEquipment(R033))).toMatchObject({ rejected: 'Select this owned tube in Profile first.' })
  })

  it('a named tube still needs grips; missing handles are never assumed', () => {
    const action = { type: 'tube_session', minutes: 20, pounds: 10 } as const
    expect(propose(action, noGrips(), DAY, statedEquipment('10 lb tube at work, 20 minutes'))).toMatchObject({ rejected: /handles or factory grips/ })
    expect(propose(action, data([]), DAY, statedEquipment('10 lb tube without handles, 20 minutes'))).toMatchObject({ rejected: /never used without one/ })
    const p = propose(action, noGrips(), DAY, statedEquipment(R033))
    if ('rejected' in p) throw new Error(p.rejected)
    expect(p.saveTube).toEqual({ pounds: 10, handles: true })
    // no anchor is assumed: every anchored or fixed-point tube movement is left out
    const ids = p.session!.exercises.map((x) => x.exerciseId)
    expect(ids.length).toBeGreaterThan(0)
    expect(ids.every((id) => id.startsWith('tube-') && id.endsWith('-10'))).toBe(true)
    expect(ids.filter((id) => /^tube-(press|standing-row|brace|face-pull|woodchop|extension|kickback)-/.test(id))).toEqual([])
  })

  it('two named ratings are never stacked or picked between', () => {
    expect(statedEquipment('I have a 10 lb and a 20 lb tube')).toEqual({})
    expect(statedEquipment('10 lb tube plus 15 lb tube together')).toEqual({})
  })

  it('saving the named tube is a separate step that keeps the selected tube and modes', () => {
    const d = noGrips()
    const patch = saveNamedTube(d, 10, true)
    expect(patch.profile!.training).toMatchObject({ ratings: [10, 15], selected: 15, modes: d.profile!.training!.modes, gear: ['handles'] })
  })

  it('a saved tube still uses the single-tube session', async () => {
    expect((await ask('15 lb tube, 25 minutes')).proposals[0]).toEqual({ type: 'tube_session', minutes: 25, pounds: 15 })
  })

  it('corrects “lb tube = kg” instead of planning on it, and never offers a card', async () => {
    for (const q of ['a 20 lb tube equals 9 kg right? plan my sets with that', 'is my 15 lb tube the same as a 7 kg dumbbell?']) {
      const reply = await ask(q)
      expect(reply.proposals).toEqual([])
      expect(reply.text).toMatch(/^No\./)
      expect(reply.text).toMatch(/never as kilograms/)
    }
  })

  it('news of a new tube points to Profile; a request with it still plans', async () => {
    const news = await ask('I just bought a 15 lb resistance tube')
    expect(news.proposals).toEqual([])
    expect(news.text).toMatch(/Add the 15 lb tube in Profile/)
    expect((await ask('I just bought a 10 lb tube, give me 20 minutes')).proposals.length).toBe(1)
    expect((await ask('Just got my 20 lb tube with me, nothing else')).text).not.toMatch(/Add the/)
  })
})
