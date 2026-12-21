import { describe, expect, it } from 'vitest'
import { exerciseById } from '../src/data/exercises'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { overloadFor, plateaued, recommendations } from '../src/engine/adaptive'
import { completionRate, exerciseTrends, goalProgress, monthlyComparison, personalRecords, weeklyComparison, weightTrend } from '../src/engine/analytics'
import { coachReply, QUICK_QUESTIONS, type CoachState } from '../src/engine/coach'
import { buildConstraints, isAllowed } from '../src/engine/constraints'
import { constraintsFor, generateSession, generateWeek, trainingWeekdays, type TrainingInput } from '../src/engine/generator'
import { makeEasier, makeSafe, shorten, substitutes, swapExercise, withoutEquipment } from '../src/engine/modify'
import { applyReadiness, readiness } from '../src/engine/readiness'
import { missedDays, moveProblem, moveSession, nextFreeDay } from '../src/engine/schedule'
import type { CheckIn, PlannedSession } from '../src/engine/types'
import { toMedia } from '../src/services/exerciseMedia'
import { askCoach, buildRequest, parseResponse } from '../src/services/ai'
import { addDays } from '../src/lib/date'
import type { Profile, WorkoutFeedback, WorkoutLog } from '../src/types'

// 2026-03-02 is a Monday.
const MONDAY = '2026-03-02'

const input = (profile: Partial<Profile> = {}, extra: Partial<TrainingInput> = {}): TrainingInput => ({
  profile: { ...DEFAULT_PROFILE, name: 'Test', ...profile },
  prefs: { favorites: [], avoided: [] }, workouts: [], adjustments: [], checkIns: [], today: MONDAY, ...extra,
})

const beginnerHome = { experience: 'beginner', location: 'home', availableEquipment: [], sessionMinutes: 30, goal: 'maintain' } as const
const gymPro = { experience: 'advanced', location: 'gym', goal: 'strength', sessionMinutes: 75, intensity: 'hard', trainingDays: [0, 1, 3, 4], availableEquipment: ['barbell', 'machines', 'cables', 'dumbbells', 'bench', 'pullup_bar', 'cardio'] } as const

const good: WorkoutFeedback = { difficulty: 3, energy: 4, fatigue: 2, satisfaction: 4, discomfort: false, discomfortNotes: '' }
const log = (date: string, exerciseId: string, weight: number, reps: number, feedback: WorkoutFeedback | undefined = good): WorkoutLog => ({
  id: `w-${date}-${exerciseId}`, date, name: 'Session', durationMin: 40, feedback,
  exercises: [{ exerciseId, sets: [{ weight, reps, done: true }, { weight, reps, done: true }, { weight, reps, done: true }] }],
})
const checkIn = (patch: Partial<CheckIn> = {}): CheckIn => ({
  date: MONDAY, sleepHours: 8, sleepQuality: 4, energy: 4, soreness: 2, stress: 2, motivation: 4, painAreas: [], redFlag: false, ...patch,
})
const sessions = (i: TrainingInput) => generateWeek(i).days.flatMap((d) => (d.session ? [d.session] : []))
const all = (s: PlannedSession[]) => s.flatMap((x) => x.exercises.map((p) => exerciseById(p.exerciseId)))

describe('workout generator', () => {
  it('builds a beginner home workout without any equipment', () => {
    const week = sessions(input(beginnerHome))
    expect(week).toHaveLength(4)
    for (const e of all(week)) {
      expect(e.needs, e.id).toEqual([])
      expect(e.level, e.id).toBe('beginner')
    }
    for (const s of week) {
      expect(s.exercises.length).toBeGreaterThanOrEqual(3)
      expect(s.warmup.length).toBeGreaterThan(0)
      expect(s.cooldown.length).toBeGreaterThan(0)
      expect(s.minutes).toBeLessThanOrEqual(30)
      expect(s.exercises.every((p) => p.why && p.restSec > 0)).toBe(true)
    }
  })

  it('uses gym equipment and heavier work for an experienced lifter', () => {
    const week = sessions(input(gymPro))
    expect(week.map((s) => s.focus)).toEqual(['upper', 'lower', 'upper', 'lower'])
    expect(all(week).some((e) => e.needs.includes('barbell'))).toBe(true)
    expect(week[0].exercises[0].sets).toBeGreaterThanOrEqual(4)
  })

  it('never assigns unavailable equipment, for every goal', () => {
    for (const goal of ['lose', 'build', 'maintain', 'endurance', 'strength', 'mobility', 'bodyweight'] as const) {
      for (const availableEquipment of [[], ['dumbbells'], ['bands', 'bench']]) {
        for (const e of all(sessions(input({ goal, availableEquipment, location: 'home' })))) {
          expect(e.needs.every((n) => availableEquipment.includes(n)), `${goal} ${e.id}`).toBe(true)
        }
      }
    }
  })

  it('fits limited session durations', () => {
    for (const minutes of [15, 20, 30]) {
      for (const s of sessions(input({ ...gymPro, sessionMinutes: minutes }))) expect(s.minutes).toBeLessThanOrEqual(minutes)
    }
    const long = sessions(input(gymPro))[0]
    const short = shorten(long, 15)
    expect(short.minutes).toBeLessThanOrEqual(15)
    expect(short.exercises[0].exerciseId).toBe(long.exercises[0].exerciseId)
  })

  it('avoids exercises that load a recorded limitation', () => {
    for (const e of all(sessions(input({ ...gymPro, limitations: 'bad left knee and sore shoulder' })))) {
      expect(e.stresses, e.id).not.toContain('knee')
      expect(e.stresses, e.id).not.toContain('shoulder')
      expect(e.impact, e.id).toBeFalsy()
    }
  })

  it('respects preferences', () => {
    const week = sessions(input(beginnerHome, { prefs: { favorites: ['wall-pushup'], avoided: ['pushup'] } }))
    const ids = all(week).map((e) => e.id)
    expect(ids).toContain('wall-pushup')
    expect(ids).not.toContain('pushup')
  })

  it('is deterministic and includes recovery days', () => {
    expect(generateWeek(input(gymPro))).toEqual(generateWeek(input(gymPro)))
    expect(generateWeek(input(gymPro)).days.map((d) => d.type)).toContain('recovery')
  })

  it('stays conservative with invalid or incomplete input', () => {
    const c = buildConstraints({ age: Number.NaN, experience: 'expert' as never })
    expect(c).toMatchObject({ level: 'beginner', intensity: 'light', maxDays: 3 })
    const week = generateWeek(input({ age: -5, trainingDays: [99, -1], sessionMinutes: Number.NaN, availableEquipment: undefined as never }))
    expect(week.days).toHaveLength(7)
    for (const s of week.days.flatMap((d) => (d.session ? [d.session] : []))) expect(s.minutes).toBeLessThanOrEqual(30)
    expect(trainingWeekdays([0, 1, 2, 3, 4, 5, 6], 4)).toHaveLength(4)
  })

  it('protects minors and flags medical conditions', () => {
    expect(buildConstraints({ ...DEFAULT_PROFILE, age: 15, experience: 'advanced', intensity: 'hard' })).toMatchObject({ level: 'intermediate', intensity: 'moderate' })
    const medical = buildConstraints({ ...DEFAULT_PROFILE, limitations: 'heart condition' })
    expect(medical.intensity).toBe('light')
    expect(medical.notes.join()).toMatch(/doctor/)
  })
})

describe('substitution', () => {
  it('offers only safe alternatives and rejects unsafe swaps', () => {
    const i = input({ availableEquipment: ['dumbbells'], location: 'home' })
    const c = constraintsFor(i)
    const options = substitutes('squat', c)
    expect(options.map((e) => e.id)).toContain('goblet')
    expect(options.every((e) => isAllowed(e, c))).toBe(true)
    const s = generateSession(i, { id: 'x', focus: 'lower' })
    expect(swapExercise(s, s.exercises[0].exerciseId, 'squat', i, c)).toBe(s)
  })

  it('rebuilds a session for no equipment', () => {
    const i = input(gymPro)
    const s = withoutEquipment(generateSession(i, { id: 'x', focus: 'upper' }), i, constraintsFor(i))
    expect(all([s]).every((e) => !e.needs.length)).toBe(true)
  })
})

describe('missed workouts and scheduling', () => {
  const plan = generateWeek(input({ ...gymPro, trainingDays: [0, 1, 3, 4] }))
  const wednesday = addDays(MONDAY, 2)

  it('finds missed sessions and offers only the most recent one', () => {
    expect(missedDays(plan, [], wednesday).map((d) => d.date)).toEqual([MONDAY, addDays(MONDAY, 1)])
    const recs = recommendations(input(gymPro, { today: wednesday }), plan).filter((r) => r.kind === 'reschedule')
    expect(recs).toHaveLength(1)
    expect(recs[0].fromDate).toBe(addDays(MONDAY, 1))
  })

  it('refuses conflicting or overloading moves', () => {
    expect(moveProblem(plan, MONDAY, addDays(MONDAY, 3), [], MONDAY)).toMatch(/already has a session/)
    // Mon, Tue, Thu, Fri: moving Mon onto Wed would give four days running.
    expect(moveProblem(plan, MONDAY, wednesday, [], MONDAY)).toMatch(/in a row/)
    expect(moveProblem(plan, addDays(MONDAY, 1), MONDAY, [], wednesday)).toMatch(/passed/)
  })

  it('moves a session without stacking', () => {
    const to = nextFreeDay(plan, MONDAY, [], wednesday)!
    const moved = moveSession(plan, MONDAY, to)
    expect(moved.days.find((d) => d.date === to)!.session).toBeDefined()
    expect(moved.days.find((d) => d.date === MONDAY)).toMatchObject({ type: 'rest', movedTo: to })
    expect(moved.days.filter((d) => d.session)).toHaveLength(4)
  })
})

describe('readiness', () => {
  const i = input(gymPro)
  const s = generateSession(i, { id: 'x', focus: 'lower' })

  it('suggests normal training when rested', () => {
    expect(readiness(checkIn()).suggestion).toBe('normal')
  })

  it('reduces or replaces training under high fatigue', () => {
    const tired = readiness(checkIn({ sleepHours: 4.5, sleepQuality: 2, energy: 1, soreness: 5, stress: 4, motivation: 2 }))
    expect(['light', 'rest']).toContain(tired.suggestion)
    expect(tired.reasons.length).toBeGreaterThan(1)
    const middling = readiness(checkIn({ sleepHours: 6, energy: 3, soreness: 3, stress: 3, sleepQuality: 3, motivation: 3 }))
    expect(middling.suggestion).toBe('reduced')
    const easier = applyReadiness(s, middling, i, constraintsFor(i))!
    expect(easier.exercises[0].sets).toBe(s.exercises[0].sets - 1)
  })

  it('removes affected exercises and advises care when pain is reported', () => {
    const report = checkIn({ painAreas: ['knee'] })
    const r = readiness(report)
    expect(r.care).toMatch(/physiotherapist/)
    const j = input(gymPro, { checkIns: [report] })
    const adjusted = applyReadiness(s, r, j, constraintsFor(j))!
    expect(all([adjusted]).some((e) => e.stresses.includes('knee'))).toBe(false)
  })

  it('says rest for warning symptoms', () => {
    const r = readiness(checkIn({ redFlag: true }))
    expect(r.suggestion).toBe('rest')
    expect(r.care).toMatch(/emergency/)
    expect(applyReadiness(s, r, i, constraintsFor(i))).toBeNull()
  })

  it('removes exercises after discomfort in workout feedback', () => {
    const sore = log('2026-02-27', 'squat', 60, 8, { ...good, discomfort: true, discomfortNotes: 'knee ached' })
    const j = input(gymPro, { workouts: [sore] })
    expect(all(sessions(j)).some((e) => e.stresses.includes('knee'))).toBe(false)
    expect(makeSafe(s, j, constraintsFor(j)).exercises.map((p) => p.exerciseId)).not.toContain('squat')
    expect(recommendations(j, undefined).some((r) => r.kind === 'recovery')).toBe(true)
  })

  it('makes a session easier', () => {
    expect(makeEasier(s).exercises[0].restSec).toBe(s.exercises[0].restSec + 30)
  })
})

describe('progressive overload', () => {
  const lifts = (a: WorkoutLog, b: WorkoutLog) => input(gymPro, { workouts: [a, b] })

  it('needs two successful, manageable sessions', () => {
    expect(overloadFor(lifts(log('2026-02-23', 'bench', 60, 8), log('2026-02-26', 'bench', 60, 8)), 'bench')).toMatchObject({ weightKg: 62.5 })
    expect(overloadFor(input(gymPro, { workouts: [log('2026-02-26', 'bench', 60, 8)] }), 'bench')).toBeNull()
  })

  it('does not increase on thin or negative evidence', () => {
    const ok = log('2026-02-23', 'bench', 60, 8)
    const cases = [
      log('2026-02-26', 'bench', 60, 3),
      log('2026-02-26', 'bench', 60, 8, { ...good, difficulty: 5 }),
      log('2026-02-26', 'bench', 60, 8, { ...good, discomfort: true }),
      { ...log('2026-02-26', 'bench', 60, 8), feedback: undefined },
      { ...log('2026-02-26', 'bench', 60, 8), demo: true },
    ]
    for (const second of cases) expect(overloadFor(lifts(ok, second), 'bench')).toBeNull()
  })

  it('adds reps rather than weight for under-18s', () => {
    const i = input({ ...gymPro, age: 16 }, { workouts: [log('2026-02-23', 'bench', 30, 8), log('2026-02-26', 'bench', 30, 8)] })
    const r = overloadFor(i, 'bench')
    expect(r?.weightKg).toBeUndefined()
    expect(r?.reps).toBe(9)
  })

  it('suggests less volume when fatigue is high, and spots plateaus', () => {
    const hard = { ...good, fatigue: 5, difficulty: 5 }
    const recs = recommendations(input(gymPro, { workouts: [log('2026-02-26', 'bench', 60, 8, hard), log('2026-02-28', 'squat', 80, 8, hard)] }), undefined)
    expect(recs.some((r) => r.kind === 'volume' && r.setsDelta === -1)).toBe(true)
    expect(recs.some((r) => r.kind === 'overload')).toBe(false)
    const flat = [1, 3, 5, 7, 9].map((d) => log(`2026-02-0${d}`, 'bench', 60, 5))
    expect(plateaued(flat, 'bench')).toBe(true)
  })
})

describe('one set fewer this week', () => {
  const rated = (daysAgo: number, fatigue: number, difficulty: number) =>
    log(addDays(MONDAY, -daysAgo), 'bench', 40, 10, { ...good, fatigue, difficulty })
  const volume = (...workouts: WorkoutLog[]) =>
    recommendations(input({}, { workouts }), undefined).find((r) => r.kind === 'volume')

  it('names fatigue alone at its threshold using only recent rated workouts', () => {
    const suggestion = volume(
      rated(0, 5, 2), rated(13, 3, 2), rated(14, 1, 5),
      { ...rated(2, 1, 5), demo: true }, { ...rated(1, 1, 5), feedback: undefined },
    )
    expect(suggestion?.why).toBe('Your fatigue averaged 4 out of 5 across your last two rated workouts.')
  })

  it('names difficulty alone at its threshold', () => {
    expect(volume(rated(3, 2, 4), rated(0, 2, 5))?.why)
      .toBe('Your difficulty averaged 4.5 out of 5 across your last two rated workouts.')
  })

  it('reports both averages from the last three ratings, rounding only for display', () => {
    expect(volume(rated(4, 1, 1), rated(2, 4, 4), rated(1, 4, 5), rated(0, 5, 5))?.why)
      .toBe('Your fatigue averaged 4.3 out of 5 and difficulty averaged 4.7 out of 5 across your last three rated workouts.')
  })

  it('requires at least two ratings and at least one high average', () => {
    expect(volume(rated(0, 5, 5))).toBeUndefined()
    expect(volume(rated(2, 3, 4), rated(1, 3, 4), rated(0, 5, 5))).toBeUndefined()
  })
})

describe('progress calculations', () => {
  it('reports nothing invented for empty history', () => {
    expect(weeklyComparison([], MONDAY).every((r) => r.changePct === null && r.current === 0)).toBe(true)
    expect(monthlyComparison([], MONDAY).every((r) => r.changePct === null)).toBe(true)
    expect(personalRecords([])).toEqual([])
    expect(exerciseTrends([])).toEqual([])
    expect(weightTrend([], MONDAY)).toBeNull()
    expect(completionRate(undefined, [], MONDAY)).toBeNull()
    expect(goalProgress(DEFAULT_PROFILE, []).status).toBe('no-target')
    expect(recommendations(input(), undefined)).toEqual([])
  })

  it('withholds percentages for small samples', () => {
    expect(exerciseTrends([log('2026-02-01', 'bench', 50, 5), log('2026-02-03', 'bench', 60, 5)])[0].changePct).toBeNull()
    expect(weightTrend([{ date: '2026-02-27', kg: 70 }, { date: '2026-02-28', kg: 69 }, { date: MONDAY, kg: 68 }], MONDAY)).toBeNull()
  })

  it('calculates records, trends and weight change from history', () => {
    const history = [log('2026-02-01', 'bench', 50, 8), log('2026-02-08', 'bench', 55, 8), log('2026-02-15', 'bench', 60, 8)]
    expect(personalRecords(history)).toContainEqual({ exerciseId: 'bench', type: 'max_weight', value: 60, date: '2026-02-15' })
    expect(exerciseTrends(history)[0].changePct).toBe(20)
    const weights = [{ date: '2026-02-02', kg: 72 }, { date: '2026-02-16', kg: 71 }, { date: MONDAY, kg: 70 }]
    expect(weightTrend(weights, MONDAY)!.perWeekKg).toBe(-0.5)
    expect(goalProgress({ ...DEFAULT_PROFILE, heightCm: 170, targetWeightKg: 45 }, weights).status).toBe('unsafe')
  })
})

describe('coach', () => {
  const i = input(gymPro)
  const state: CoachState = { input: i, constraints: constraintsFor(i), plan: generateWeek(i), session: generateWeek(i).days[0].session!, readiness: null }

  it('answers every quick question', () => {
    for (const q of QUICK_QUESTIONS) expect(coachReply(q, state).text.length, q).toBeGreaterThan(10)
  })

  it('offers real actions', () => {
    const short = coachReply('I only have 15 minutes', state).actions[0]
    expect(short.type === 'save-session' && short.session.minutes <= 15).toBe(true)
    const name = exerciseById(state.session!.exercises[0].exerciseId).name
    expect(coachReply(`Replace ${name}`, state).actions[0].type).toBe('save-session')
    expect(coachReply(`Why was ${name} selected?`, state).text).toContain(name)
  })

  it('does not coach through warning symptoms', () => {
    expect(coachReply('I have chest pain, what should I train?', state).text).toMatch(/emergency/)
  })

  it('uses an external provider only with consent and falls back safely', async () => {
    let calls = 0
    const provider = { complete: async () => { calls++; return { version: 1, text: 'from ai' } } }
    expect((await askCoach('tell me about tempo runs', state, { consent: false, provider })).source).toBe('rules')
    expect(calls).toBe(0)
    expect((await askCoach('tell me about tempo runs', state, { consent: true, provider })).text).toBe('from ai')
    expect((await askCoach('I have knee pain', state, { consent: true, provider })).source).toBe('rules')
    const broken = [
      { complete: async () => ({ nonsense: true }) },
      { complete: async () => { throw new Error('down') } },
      { complete: () => new Promise<never>(() => {}) },
    ]
    for (const p of broken) expect((await askCoach('tell me about tempo runs', state, { consent: true, provider: p, timeoutMs: 20 })).source).toBe('rules')
  })

  it('validates requests and responses and sends no identifying data', () => {
    expect(() => buildRequest('  ', state)).toThrow()
    expect(() => buildRequest('x'.repeat(501), state)).toThrow()
    expect(parseResponse({ version: 1, text: '' })).toBeNull()
    expect(parseResponse(null)).toBeNull()
    const sent = JSON.stringify(buildRequest('hello', { ...state, input: input({ ...gymPro, name: 'Zed Person', limitations: 'private note' }) }))
    expect(sent).not.toMatch(/Zed|private note/)
  })
})

describe('exercise media', () => {
  it.each(['pending', 'unverified', 'rejected', undefined] as const)('filters %s rows before combining views', (verification_status) => {
    const row = { view: 'side', asset_sha256: 'a'.repeat(64), license: 'Test', source: 'professional', exercises: { key: 'bw-squat' },
      video_url: 'https://example.test/side.mp4', verification_status } as const
    expect(toMedia([row, { ...row, view: 'primary' }])).toEqual({})
    const media = toMedia([row, { ...row, view: 'front', video_url: 'https://example.test/front.mp4', verification_status: 'verified' }])
    expect(Object.keys(media['bw-squat'].clips!)).toEqual(['front'])
    expect(media['bw-squat'].clips!.front).toMatchObject({ source: 'professional', verification: 'verified', url: 'https://example.test/front.mp4' })
  })

  it('only shows verified HTTPS videos', () => {
    const row = { view: 'primary', asset_sha256: 'a'.repeat(64), license: 'Test', source: 'professional', exercises: { key: 'bench' } } as const
    const media = toMedia([
      { ...row, video_url: 'https://example.test/a.mp4', verification_status: 'unverified' },
      { ...row, video_url: 'https://example.test/b.mp4', verification_status: 'verified' },
      { ...row, exercises: { key: 'squat' }, video_url: 'https://example.test/c.mp4', verification_status: 'rejected' },
      { ...row, exercises: { key: 'plank' }, video_url: 'http://example.test/d.mp4', verification_status: 'verified' },
    ])
    expect(Object.keys(media)).toEqual(['bench'])
    expect(media.bench.clips!.primary!.url).toBe('https://example.test/b.mp4')
  })
})
