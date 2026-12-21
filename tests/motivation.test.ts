/** Sprint 05: streaks reward meeting your own weekly target and never punish rest; badges ignore sample data. */
import { describe, expect, it } from 'vitest'
import { achievements } from '../src/data/achievements'
import { bestWeekStreak, nextWorkout, weekStreak } from '../src/engine/motivation'
import type { WeekPlan } from '../src/engine/types'
import { initial } from '../src/store/useStore'
import type { WorkoutLog } from '../src/types'

const w = (date: string, demo = false): WorkoutLog => ({ id: date + demo, date, name: 'x', durationMin: 30, exercises: [{ exerciseId: 'pushup', sets: [{ weight: 0, reps: 10, done: true }] }], ...(demo && { demo }) })
// Weeks starting Mon 2026-02-09, 02-16, 02-23 and 03-02.
const three = [w('2026-02-09'), w('2026-02-11'), w('2026-02-13'), w('2026-02-16'), w('2026-02-18'), w('2026-02-20'), w('2026-02-23'), w('2026-02-25'), w('2026-02-27')]

describe('week streak', () => {
  it('counts weeks that met the target; rest days in between never break it', () => {
    expect(weekStreak(three, 3, '2026-03-02')).toMatchObject({ weeks: 3, thisWeek: 0, metThisWeek: false })
  })

  it('a week still in progress neither breaks nor adds until its target is met', () => {
    expect(weekStreak([...three, w('2026-03-03')], 3, '2026-03-04').weeks).toBe(3)
    expect(weekStreak([...three, w('2026-03-02'), w('2026-03-03'), w('2026-03-04')], 3, '2026-03-04')).toMatchObject({ weeks: 4, metThisWeek: true })
  })

  it('a missed week ends it, and extra sessions in one day count once', () => {
    const gap = three.filter((x) => x.date >= '2026-02-16' && x.date < '2026-02-23')
    expect(weekStreak(gap, 3, '2026-03-02').weeks).toBe(0)
    expect(weekStreak([w('2026-02-23'), { ...w('2026-02-23'), id: 'again' }, w('2026-02-24')], 3, '2026-03-02').weeks).toBe(0)
  })

  it('ignores sample data', () => {
    expect(weekStreak(three.map((x) => ({ ...x, demo: true })), 3, '2026-03-02').weeks).toBe(0)
  })

  it('the best streak keeps an earned badge after the run ends', () => {
    expect(bestWeekStreak(three, 3)).toBe(3)
    const badge = (list: WorkoutLog[]) => achievements({ ...initial, workouts: list, targetDays: 3 }).find((a) => a.id === 'streak')!
    expect(badge(three).unlocked).toBe(true)
    expect(badge(three.slice(0, 6)).unlocked).toBe(false)
    expect(badge(three).desc).not.toMatch(/in a row|days running/)
  })
})

describe('next workout', () => {
  const plan: WeekPlan = { weekStart: '2026-03-02', signature: 's', days: [
    { date: '2026-03-02', type: 'training', session: { id: 'a', focus: 'full', title: 'A', warmup: [], exercises: [], cooldown: [], minutes: 30, muscles: [], notes: [] } },
    { date: '2026-03-03', type: 'rest' },
    { date: '2026-03-04', type: 'training', movedTo: '2026-03-05', session: { id: 'b', focus: 'full', title: 'B', warmup: [], exercises: [], cooldown: [], minutes: 30, muscles: [], notes: [] } },
    { date: '2026-03-06', type: 'training', session: { id: 'c', focus: 'full', title: 'C', warmup: [], exercises: [], cooldown: [], minutes: 30, muscles: [], notes: [] } },
  ] }
  it('is today until today is done, then skips rest and moved days', () => {
    expect(nextWorkout(plan, [], '2026-03-02')?.session?.title).toBe('A')
    expect(nextWorkout(plan, [w('2026-03-02')], '2026-03-02')?.session?.title).toBe('C')
    expect(nextWorkout(plan, [w('2026-03-02', true)], '2026-03-02')?.session?.title).toBe('A')
    expect(nextWorkout(plan, [], '2026-03-07')).toBeNull()
  })
})
