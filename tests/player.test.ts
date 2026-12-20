/** Sprint 05 workout player: pause, skip, replace, notes, previous performance, and one record per session. */
import { describe, expect, it } from 'vitest'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { exerciseById } from '../src/data/exercises'
import { isAllowed } from '../src/engine/constraints'
import { constraintsFor } from '../src/engine/generator'
import { activeSeconds, currentIndex, pause, previousPerformance, replaceInSession, resume, sessionReplacements, setNote, setSkipped } from '../src/engine/player'
import { completedLog } from '../src/store/recovery'
import { trainingInput } from '../src/store/training'
import { fromRows, toRows } from '../src/services/sync/rows'
import { initial, type Data } from '../src/store/useStore'
import type { Session, WorkoutLog } from '../src/types'

const T0 = Date.UTC(2026, 2, 2, 8)
const MIN = 60_000
const session = (over: Partial<Session> = {}): Session => ({
  id: 's1', name: 'Test', startedAt: T0, updatedAt: T0,
  exercises: [
    { exerciseId: 'pushup', restSec: 60, sets: [{ weight: 0, reps: 10, done: false }, { weight: 0, reps: 10, done: false }] },
    { exerciseId: 'goblet', restSec: 90, sets: [{ weight: 16, reps: 10, done: false }] },
  ],
  ...over,
})
const done = (s: Session, ex: number): Session => ({ ...s, exercises: s.exercises.map((e, i) => (i === ex ? { ...e, sets: e.sets.map((x) => ({ ...x, done: true })) } : e)) })

describe('pause and resume', () => {
  it('leaves paused time out of the timer and the saved duration', () => {
    let s = pause(session(), T0 + 10 * MIN)
    expect(activeSeconds(s, T0 + 30 * MIN)).toBe(600)
    s = resume(s, T0 + 30 * MIN)
    expect(s.pausedAt).toBeUndefined()
    expect(s.pausedMs).toBe(20 * MIN)
    s = done(s, 0)
    expect(completedLog(s, T0 + 40 * MIN, 'x')!.durationMin).toBe(20)
  })

  it('counts a pause still running when finished', () => {
    const s = done(pause(session(), T0 + 15 * MIN), 0)
    expect(completedLog(s, T0 + 45 * MIN, 'x')!.durationMin).toBe(15)
  })

  it('pausing twice or resuming while training changes nothing', () => {
    const p = pause(session(), T0 + MIN)
    expect(pause(p, T0 + 2 * MIN)).toBe(p)
    const s = session()
    expect(resume(s, T0)).toBe(s)
  })
})

describe('skip, current exercise and notes', () => {
  it('moves "now" past done and skipped exercises, and records skipped ones', () => {
    let s = session()
    expect(currentIndex(s)).toBe(0)
    s = setSkipped(s, 0, true, T0 + MIN)
    expect(currentIndex(s)).toBe(1)
    s = done(s, 1)
    expect(currentIndex(s)).toBe(-1)
    const log = completedLog(s, T0 + 20 * MIN, 'x')!
    expect(log.skippedIds).toEqual(['pushup'])
    expect(log.exercises.map((e) => e.exerciseId)).toEqual(['goblet'])
    expect(JSON.stringify(log)).not.toContain('skipped"')
  })

  it('bringing an exercise back clears the flag', () => {
    const s = setSkipped(setSkipped(session(), 0, true, T0), 0, false, T0)
    expect(s.exercises[0]).not.toHaveProperty('skipped')
  })

  it('keeps notes, trims them to 500 characters and drops empty ones', () => {
    let s = setNote(session(), 'pushup', 'hands on blue line', T0)
    s = setNote(s, 'goblet', '   ', T0)
    expect(s.notes).toEqual({ pushup: 'hands on blue line' })
    expect(setNote(s, 'pushup', 'x'.repeat(900), T0).notes!.pushup).toHaveLength(500)
    expect(completedLog(done(s, 0), T0 + 10 * MIN, 'x')!.notes).toEqual({ pushup: 'hands on blue line' })
  })
})

describe('replace during a workout', () => {
  const d: Data = { ...initial, profile: { ...DEFAULT_PROFILE, avoidAreas: ['knee'] } }
  const input = trainingInput(d, '2026-03-02')!
  const c = constraintsFor(input)

  it('offers only checked alternatives, and refuses one outside the limits', () => {
    const s = session()
    const options = sessionReplacements(s, 0, c)
    expect(options.length).toBeGreaterThan(0)
    for (const o of options) expect(isAllowed(exerciseById(o.id), c)).toBe(true)
    expect(isAllowed(exerciseById('squat'), c)).toBe(false)
    expect(replaceInSession(s, 1, 'squat', input, c, T0)).toBeNull()
    const next = replaceInSession(s, 0, options[0].id, input, c, T0)!
    expect(next.exercises[0].exerciseId).toBe(options[0].id)
    expect(next.exercises[0].sets).toHaveLength(2)
  })

  it('cannot replace an exercise that already has a finished set', () => {
    const s = done(session(), 0)
    expect(sessionReplacements(s, 0, c)).toEqual([])
  })
})

describe('previous performance', () => {
  const log = (id: string, date: string, weight: number, reps: number, extra: Partial<WorkoutLog> = {}): WorkoutLog => ({
    id, date, name: 'x', durationMin: 30, exercises: [{ exerciseId: 'goblet', sets: [{ weight, reps, done: true }, { weight: weight - 2, reps: reps + 2, done: true }] }], ...extra,
  })
  it('uses the latest real workout and ignores sample data and this session', () => {
    const list = [log('a', '2026-02-20', 14, 10), log('b', '2026-02-25', 16, 8), log('demo', '2026-02-28', 99, 9, { demo: true }), log('s1', '2026-03-02', 20, 5)]
    expect(previousPerformance(list, 'goblet', 's1')).toEqual({ date: '2026-02-25', sets: 2, best: { weight: 16, reps: 8 } })
    expect(previousPerformance(list, 'pushup')).toBeNull()
  })
})

describe('one record per session', () => {
  it('finishing the same session twice cannot create a second workout', () => {
    const s = done(session(), 0)
    const a = completedLog(s, T0 + 10 * MIN, 'f1')!
    const b = completedLog(s, T0 + 12 * MIN, 'f2')!
    expect(a.id).toBe(b.id)
  })

  it('notes stay on this device through a sync round trip', () => {
    const w: WorkoutLog = { id: 'w1', date: '2026-03-02', name: 'x', durationMin: 20, exercises: [{ exerciseId: 'pushup', sets: [{ weight: 0, reps: 12, done: true }] }], notes: { pushup: 'hands on the blue line' } }
    const local: Data = { ...initial, profile: DEFAULT_PROFILE, workouts: [w] }
    const back = fromRows(toRows(local), local)
    expect(back.workouts?.[0]).toMatchObject({ notes: { pushup: 'hands on the blue line' } })
  })
})
