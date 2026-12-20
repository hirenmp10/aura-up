/** Sprint 05: progress ranges use only logged, non-demo records and never invent comparisons. */
import { describe, expect, it } from 'vitest'
import { bucketFor, changePct, filterRange, rangePeriods, rangeStart, rangeTotals } from '../src/engine/ranges'
import { muscleDistribution } from '../src/engine/strength'
import type { WorkoutLog } from '../src/types'

const TODAY = '2026-12-20' // a Sunday
const w = (date: string, extra: Partial<WorkoutLog> = {}): WorkoutLog => ({
  id: date + (extra.demo ? 'd' : ''), date, name: 'x', durationMin: 30,
  exercises: [{ exerciseId: 'pushup', sets: [{ weight: 0, reps: 10, done: true }, { weight: 0, reps: 10, done: false }] }], ...extra,
})

describe('range boundaries', () => {
  it('include today and count back the stated number of days', () => {
    expect(rangeStart('7d', TODAY)).toBe('2026-12-14')
    expect(rangeStart('28d', TODAY)).toBe('2026-11-23')
    expect(rangeStart('1y', TODAY)).toBe('2025-12-21')
    expect(rangeStart('all', TODAY)).toBe('')
    const list = [w('2026-12-13'), w('2026-12-14'), w('2026-12-20'), w('2026-12-21')]
    expect(filterRange(list, '7d', TODAY).map((x) => x.date)).toEqual(['2026-12-14', '2026-12-20'])
  })

  it('pick day, week and month buckets by range length', () => {
    expect(['7d', '28d', '3m', '6m', '1y', 'all'].map((r) => bucketFor(r as never))).toEqual(['day', 'week', 'week', 'month', 'month', 'month'])
  })
})

describe('range periods', () => {
  it('start at the first real workout, keep rest periods as zeros and skip demo data', () => {
    const periods = rangePeriods([w('2026-12-01'), w('2026-12-15'), w('2026-12-16', { demo: true })], '1y', TODAY)
    expect(periods.map((p) => p.start)).toEqual(['2026-12-01'])
    expect(periods[0]).toMatchObject({ workouts: 2, days: 2, sets: 2, minutes: 60, avgMinutes: 30 })

    const weeks = rangePeriods([w('2026-11-24'), w('2026-12-15')], '28d', TODAY)
    expect(weeks.map((p) => [p.start, p.workouts])).toEqual([['2026-11-23', 1], ['2026-11-30', 0], ['2026-12-07', 0], ['2026-12-14', 1]])
    expect(weeks[1].avgMinutes).toBeNull()
  })

  it('return nothing without real workouts, and ignore future-dated records', () => {
    expect(rangePeriods([w('2026-12-10', { demo: true })], '28d', TODAY)).toEqual([])
    expect(rangePeriods([w('2026-12-25')], '28d', TODAY)).toEqual([])
  })

  it('never count days before the range start inside the first bucket', () => {
    // 3m starts on Mon 2026-09-21; a workout on the 20th is outside it.
    const periods = rangePeriods([w('2026-09-20'), w('2026-09-22')], '3m', TODAY)
    expect(periods[0]).toMatchObject({ start: '2026-09-21', workouts: 1 })
  })
})

describe('range totals', () => {
  it('compare with the same length of time just before', () => {
    const list = [w('2026-12-15'), w('2026-12-16'), w('2026-12-10')]
    const { current, previous } = rangeTotals(list, '7d', TODAY)
    expect(current).toMatchObject({ workouts: 2, days: 2, sets: 2 })
    expect(previous).toMatchObject({ workouts: 1 })
    expect(changePct(current.workouts, previous?.workouts)).toBe(100)
  })

  it('show no comparison when nothing was logged before, or for all time', () => {
    expect(rangeTotals([w('2026-12-15')], '7d', TODAY).previous).toBeNull()
    expect(rangeTotals([w('2026-12-15'), w('2026-01-01')], 'all', TODAY)).toMatchObject({ current: { workouts: 2 }, previous: null })
    expect(rangeTotals([w('2026-12-15'), w('2026-12-10', { demo: true })], '7d', TODAY).previous).toBeNull()
    expect(changePct(3, 0)).toBeNull()
    expect(changePct(3, undefined)).toBeNull()
  })
})

describe('muscle split for a range', () => {
  it('keeps the 28-day default and accepts a range start', () => {
    const list = [w('2026-12-15'), w('2026-10-01')]
    const sets = (from?: string) => muscleDistribution(list, TODAY, from).reduce((a, m) => a + m.sets, 0)
    expect(sets()).toBe(1)
    expect(sets(rangeStart('3m', TODAY))).toBe(2)
  })
})
