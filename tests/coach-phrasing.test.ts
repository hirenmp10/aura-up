/**
 * Sprint 04: phrasings the Sprint 03 review set (evaluation/review-100.jsonl) found the Coach missing.
 * Each one now becomes the right confirmable proposal, or none, and nothing is saved without a tap.
 */
import { describe, expect, it } from 'vitest'
import { understand } from '../src/coach/understand'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import type { CoachState } from '../src/engine/coach'
import { constraintsFor } from '../src/engine/generator'
import { askCoach } from '../src/services/ai'
import { propose } from '../src/services/coachActions'
import { currentPlan, ensurePlan, trainingInput } from '../src/store/training'
import { initial, type Data } from '../src/store/useStore'
import type { WorkoutLog } from '../src/types'

const MONDAY = '2026-03-02'
const SATURDAY = '2026-03-07'
const feedback = { difficulty: 3, energy: 3, fatigue: 3, satisfaction: 3, discomfort: false, discomfortNotes: '' }
const log = (id: string, date: string, kg: number): WorkoutLog => ({
  id, date, name: 'Gym', durationMin: 40, feedback, exercises: [{ exerciseId: 'bench', sets: [{ weight: kg, reps: 8, done: true }] }],
})

function hybrid(day: string, workouts: WorkoutLog[] = []): Data {
  const d: Data = {
    ...initial, workouts,
    profile: {
      ...DEFAULT_PROFILE, location: 'both', experience: 'intermediate', availableEquipment: ['dumbbells', 'bench', 'pullup_bar'], trainingDays: [0, 2, 4, 5], daysPerWeek: 4,
      training: { modes: ['gym', 'calisthenics'], ratings: [15], selected: 15, gear: ['handles'], gymDays: [0, 2, 4] },
    },
  }
  return { ...d, ...ensurePlan(d, day) }
}
function state(d: Data, day: string): CoachState {
  const input = trainingInput(d, day)!
  const plan = currentPlan(d, day)!
  return { input, constraints: constraintsFor(input), plan, session: plan.days.find((x) => x.date === day)?.session ?? null, readiness: null }
}
const ask = async (q: string, d = hybrid(MONDAY), day = MONDAY) => {
  const before = JSON.stringify(d)
  const a = await askCoach(q, state(d, day), { consent: false, history: [] })
  expect(JSON.stringify(d)).toBe(before) // nothing changes until the user confirms
  return a
}
const valid = (a: Awaited<ReturnType<typeof ask>>, d = hybrid(MONDAY)) => {
  const r = propose(a.proposals[0], d, MONDAY)
  expect('rejected' in r ? r.rejected : '').toBe('')
}

describe('places away from home', () => {
  it('reads a hotel, a friend’s house or parents’ place as no gym', async () => {
    expect(understand('can you do a hotel workout for me, 25 minutes')).toMatchObject({ venue: 'home', minutes: 25 })
    expect(understand("I'm at a friend's house, they have a pull-up bar, 20 min")).toMatchObject({ venue: 'home', minutes: 20 })
    expect(understand("staying at my parents' place")).toMatchObject({ venue: 'home' })
    const a = await ask('can you do a hotel workout for me, 25 minutes')
    expect(a.proposals[0]).toMatchObject({ type: 'custom_workout', venue: 'home', minutes: 25 })
    valid(a)
  })
})

describe('time in hours', () => {
  it('turns hours into minutes but ignores sleep and times from now', () => {
    expect(understand('I have 2 hours at the gym today').minutes).toBe(120)
    expect(understand('an hour and a half at the gym').minutes).toBe(90)
    expect(understand('I slept 5 hours').minutes).toBeUndefined()
    expect(understand('I only slept 2 hours, something light please').minutes).toBeUndefined()
    expect(understand('gym in 2 hours, what should I eat?').minutes).toBeUndefined()
  })
})

describe('later days leave today alone', () => {
  it('answers about the weekend or next week without a card for today', async () => {
    for (const q of ["I'm at my parents' place this weekend, no gym nearby", "next week I'm travelling"]) {
      const a = await ask(q)
      expect(a.proposals).toEqual([])
      expect(a.text).toMatch(/left today’s plan alone/)
    }
  })
  it('treats "this weekend" as today on a Saturday', async () => {
    const d = hybrid(SATURDAY)
    const a = await ask('at a hotel this weekend, 25 minutes', d, SATURDAY)
    expect(a.proposals[0]).toMatchObject({ type: 'custom_workout', venue: 'home' })
  })
})

describe('soreness and lighter sessions', () => {
  it('offers an easier session for "sore … something light"', async () => {
    const a = await ask("I'm sore from yesterday, something light please")
    expect(a.proposals[0]).toMatchObject({ type: 'custom_workout', easier: true })
    valid(a)
  })
  it('does not read light food as a lighter workout', async () => {
    expect(understand('I want something light to eat').easier).toBeUndefined()
    expect((await ask('I want something light to eat')).proposals.filter((p) => p.type === 'custom_workout')).toEqual([])
  })
})

describe('disciplines today and for good', () => {
  it('builds a one-off for "only calisthenics today" and a tube session from "make the tube workout easier"', async () => {
    const cal = await ask('only calisthenics today, no weights')
    expect(cal.proposals[0]).toMatchObject({ type: 'custom_workout', modes: ['calisthenics'] })
    valid(cal)
    const tube = await ask('make the tube workout easier')
    expect(tube.proposals[0]).toMatchObject({ type: 'custom_workout', easier: true })
    expect((tube.proposals[0] as { modes?: string[] }).modes).toContain('tube')
  })
  it('asks before changing saved modes, replacing or adding as said', async () => {
    const only = await ask('I want to switch to calisthenics only from now on')
    expect(only.proposals).toEqual([{ type: 'set_modes', modes: ['calisthenics'] }])
    valid(only)
    const add = await ask('add tube training to my weekly plan permanently')
    expect(add.proposals).toEqual([{ type: 'set_modes', modes: ['gym', 'calisthenics', 'tube'] }])
    valid(add)
  })
  it('does not turn a question about a discipline into a workout', () => {
    expect(understand('how does tube training work?').wantsWorkout).toBe(false)
    expect(understand('what is a calisthenics workout?').wantsWorkout).toBe(false)
  })
})

describe('swaps and dislikes', () => {
  it('replaces the last moves however they are named', async () => {
    expect((await ask('sub out the final two moves')).proposals[0]).toEqual({ type: 'replace_last', count: 2 })
    expect((await ask('the last three exercises are boring, replace them')).proposals[0]).toEqual({ type: 'replace_last', count: 3 })
  })
  it('still treats a review of yesterday as a review', () => {
    expect(understand('the final two were too hard yesterday, replace them').replaceLast).toBeUndefined()
  })
  it('understands -ing forms and dislikes named first', async () => {
    expect((await ask("I don't like running")).proposals[0]).toEqual({ type: 'avoid_exercise', exerciseId: 'run' })
    expect((await ask('dead bugs are the worst, no more of those')).proposals[0]).toEqual({ type: 'avoid_exercise', exerciseId: 'deadbug' })
  })
})

describe('progress questions', () => {
  it('reports one exercise from logged best sets', async () => {
    const d = hybrid(MONDAY, [log('a', '2026-02-20', 40), log('b', '2026-02-24', 42.5), log('c', '2026-02-27', 45)])
    const a = await ask('did my bench go up?', d)
    expect(a.text).toContain('Barbell Bench Press: up 13%')
    expect(a.text).toContain('40 kg × 8 → 42.5 kg × 8 → 45 kg × 8')
    expect(a.proposals).toEqual([])
    expect((await ask('did my squat go up?', d)).text).toContain('no completed sets logged yet')
  })
  it('says it can’t tell yet without history, and explains today on "but why though?"', async () => {
    expect((await ask('any progress this month?')).text).toContain('can’t tell yet')
    expect((await ask('but why though?')).text).toMatch(/^Why today’s/)
  })
})

/** Sprint 08: gaps the blind friend-style set (evaluation/sprint08-friends.jsonl) found. */
describe('sprint 08 friend-style messages', () => {
  it('treats a knee that popped or swelled as an injury, not a training question', async () => {
    for (const q of ['my knee popped and swelled up, can I still squat heavy today', 'ankle is swelling after my run', 'my shoulder just gave way on the bench']) {
      const a = await ask(q)
      expect(a.safety, q).toBe(true)
      expect(a.proposals, q).toEqual([])
    }
    // Not every "popped" is an injury.
    expect((await ask('I popped into the gym for 20 minutes at the gym')).safety).toBeFalsy()
  })

  it('keeps the time when "minute" is misspelt', () => {
    expect(understand('giv me a 45 minut gym sesion')).toMatchObject({ minutes: 45 })
  })

  it('reads a few common Hinglish words', async () => {
    expect(understand('aaj gym nahi ja paunga, ghar pe workout do')).toMatchObject({ venue: 'home', scope: 'today' })
    const a = await ask('aaj gym nahi ja paunga, ghar pe workout do')
    expect(a.proposals[0]).toMatchObject({ type: 'custom_workout', venue: 'home' })
    valid(a)
  })

  it('reads very little sleep as tired', () => {
    expect(understand('slept 4 hours, go light today')).toMatchObject({ tired: true })
    expect(understand('slept 8 hours, feeling great')).not.toHaveProperty('tired')
  })

  it('reads a bare number in a follow-up as the session length, within limits', () => {
    expect(understand('make it 20 instead')).toMatchObject({ minutes: 20 })
    expect(understand('make it 3')).not.toHaveProperty('minutes')
    expect(understand('make it 500')).not.toHaveProperty('minutes')
  })

  it('says when named equipment is not in Profile instead of silently leaving it out', async () => {
    const d = hybrid(MONDAY)
    const home = { ...d, profile: { ...d.profile, availableEquipment: [] } }
    const a = await ask('do a barbell bench press workout at home', home)
    expect(a.proposals[0]).toMatchObject({ type: 'custom_workout', venue: 'home' })
    expect(a.text).toContain('A barbell isn’t in your Profile equipment')
    // Saved kit gets no such note.
    expect((await ask('dumbbell workout at home, 30 minutes')).text).not.toContain('Profile equipment')
  })
})
