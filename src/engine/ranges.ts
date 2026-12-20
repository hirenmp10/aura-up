/**
 * Date ranges for progress charts. Every figure here comes from logged,
 * non-demo records inside the range; nothing is filled in or smoothed.
 */
import { doneSets, workoutVolume } from '../lib/calc'
import { addDays, fromKey, toKey } from '../lib/date'
import type { WorkoutLog } from '../types'
import { mondayOf } from './generator'

export const RANGE_OPTIONS = ['7d', '28d', '3m', '6m', '1y', 'all'] as const
export type Range = (typeof RANGE_OPTIONS)[number]

const DAYS: Record<Exclude<Range, 'all'>, number> = { '7d': 7, '28d': 28, '3m': 91, '6m': 182, '1y': 365 }

/** First day inside the range (inclusive), or '' for all time. */
export function rangeStart(range: Range, today: string): string {
  return range === 'all' ? '' : addDays(today, -(DAYS[range] - 1))
}

export const inRange = (date: string, range: Range, today: string) => date >= rangeStart(range, today) && date <= today

export function filterRange<T extends { date: string }>(list: T[], range: Range, today: string): T[] {
  return list.filter((x) => inRange(x.date, range, today))
}

export type Bucket = 'day' | 'week' | 'month'
/** Short ranges by day, the middle ones by week, long ones by month. */
export const bucketFor = (range: Range): Bucket => (range === '7d' ? 'day' : range === '28d' || range === '3m' ? 'week' : 'month')

export interface RangePeriod { start: string; workouts: number; days: number; minutes: number; sets: number; volumeKg: number; avgMinutes: number | null }

const startOf = (date: string, bucket: Bucket) => (bucket === 'day' ? date : bucket === 'week' ? mondayOf(date) : `${date.slice(0, 7)}-01`)
const next = (start: string, bucket: Bucket) => {
  if (bucket === 'day') return addDays(start, 1)
  if (bucket === 'week') return addDays(start, 7)
  const d = fromKey(start)
  return toKey(new Date(d.getFullYear(), d.getMonth() + 1, 1))
}

/**
 * Oldest first. Periods start at the range start or the first real workout,
 * whichever is later, so the chart never shows empty months before you began.
 * Periods inside that span with no training are kept, as zeros.
 */
export function rangePeriods(workouts: WorkoutLog[], range: Range, today: string): RangePeriod[] {
  const list = workouts.filter((w) => !w.demo && w.date <= today).sort((a, b) => a.date.localeCompare(b.date))
  if (!list.length) return []
  const from = [rangeStart(range, today), list[0].date].sort().at(-1)!
  if (from > today) return []
  const bucket = bucketFor(range)
  const out: RangePeriod[] = []
  for (let start = startOf(from, bucket); start <= today; start = next(start, bucket)) {
    const end = addDays(next(start, bucket), -1)
    const items = list.filter((w) => w.date >= start && w.date <= end && w.date >= from)
    const minutes = items.reduce((a, w) => a + w.durationMin, 0)
    out.push({
      start, workouts: items.length, days: new Set(items.map((w) => w.date)).size, minutes,
      sets: items.reduce((a, w) => a + doneSets(w), 0),
      volumeKg: Math.round(items.reduce((a, w) => a + workoutVolume(w), 0)),
      avgMinutes: items.length ? Math.round(minutes / items.length) : null,
    })
  }
  return out
}

export interface RangeTotals { workouts: number; days: number; minutes: number; sets: number; volumeKg: number }

function totals(list: WorkoutLog[]): RangeTotals {
  return {
    workouts: list.length, days: new Set(list.map((w) => w.date)).size,
    minutes: list.reduce((a, w) => a + w.durationMin, 0),
    sets: list.reduce((a, w) => a + doneSets(w), 0),
    volumeKg: Math.round(list.reduce((a, w) => a + workoutVolume(w), 0)),
  }
}

/**
 * Totals for the range and for the same length of time just before it.
 * `previous` is null for "all", and when nothing was logged before, so a
 * comparison is only shown when there is something real to compare with.
 */
export function rangeTotals(workouts: WorkoutLog[], range: Range, today: string): { current: RangeTotals; previous: RangeTotals | null } {
  const list = workouts.filter((w) => !w.demo)
  const current = totals(filterRange(list, range, today))
  if (range === 'all') return { current, previous: null }
  const start = rangeStart(range, today)
  const prevEnd = addDays(start, -1)
  const prevStart = addDays(start, -DAYS[range])
  const before = list.filter((w) => w.date >= prevStart && w.date <= prevEnd)
  return { current, previous: before.length ? totals(before) : null }
}

/** Whole-number percentage change, or null when there is no base to compare with. */
export const changePct = (current: number, previous: number | undefined) =>
  previous === undefined || previous <= 0 ? null : Math.round(((current - previous) / previous) * 100)
