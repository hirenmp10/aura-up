import { exerciseById } from '../data/exercises'
import { doneSets, workoutVolume } from '../lib/calc'
import { addDays, fromKey } from '../lib/date'
import type { Profile, WeightEntry, WorkoutLog } from '../types'
import { performances } from './adaptive'
import { mondayOf } from './generator'
import { readiness } from './readiness'
import { isDone } from './schedule'
import type { CheckIn, WeekPlan } from './types'

const within = <T extends { date: string }>(list: T[], from: string, to: string) => list.filter((x) => x.date >= from && x.date <= to)
const mean = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null)

export interface Comparison { label: string; current: number; previous: number; /** null = not enough to compare */ changePct: number | null }

function compare(workouts: WorkoutLog[], cur: [string, string], prev: [string, string], minPrevious: number): Comparison[] {
  const a = within(workouts, ...cur)
  const b = within(workouts, ...prev)
  const metrics: [string, (l: WorkoutLog[]) => number][] = [
    ['Workouts', (l) => l.length],
    ['Minutes', (l) => l.reduce((n, w) => n + w.durationMin, 0)],
    ['Sets', (l) => l.reduce((n, w) => n + doneSets(w), 0)],
    ['Volume (kg)', (l) => Math.round(l.reduce((n, w) => n + workoutVolume(w), 0))],
  ]
  return metrics.map(([label, f]) => {
    const current = f(a)
    const previous = f(b)
    return { label, current, previous, changePct: b.length >= minPrevious && previous > 0 ? Math.round(((current - previous) / previous) * 100) : null }
  })
}

/** This week so far against the same days last week. */
export function weeklyComparison(workouts: WorkoutLog[], today: string) {
  const start = mondayOf(today)
  return compare(workouts, [start, today], [addDays(start, -7), addDays(today, -7)], 1)
}

export const monthlyComparison = (workouts: WorkoutLog[], today: string) =>
  compare(workouts, [addDays(today, -27), today], [addDays(today, -55), addDays(today, -28)], 2)

/** Training days per week against the target, oldest first, only from the first recorded week. */
export function consistency(workouts: WorkoutLog[], targetDays: number, today: string, weeks = 6) {
  const first = workouts.reduce((min, w) => (w.date < min ? w.date : min), today)
  const target = Math.max(1, targetDays || 1)
  return Array.from({ length: weeks }, (_, i) => addDays(mondayOf(today), -7 * (weeks - 1 - i)))
    .filter((start) => start >= mondayOf(first))
    .map((weekStart) => {
      const days = new Set(within(workouts, weekStart, weekStart === mondayOf(today) ? today : addDays(weekStart, 6)).map((w) => w.date)).size
      return { weekStart, days, target, pct: Math.min(100, Math.round((days / target) * 100)) }
    })
}

/** Share of this week's planned sessions (up to today) that were done. null if none were due yet. */
export function completionRate(plan: WeekPlan | undefined, workouts: WorkoutLog[], today: string, since = '') {
  const due = plan?.days.filter((d) => d.type === 'training' && !d.movedTo && d.date >= since && (d.date < today || (d.date === today && isDone(d, workouts)))) ?? []
  if (!due.length) return null
  const done = due.filter((d) => isDone(d, workouts)).length
  return { done, due: due.length, pct: Math.round((done / due.length) * 100) }
}

export type RecordType = 'max_weight' | 'max_reps' | 'max_volume' | 'longest_duration'
export interface PersonalRecord { exerciseId: string; type: RecordType; value: number; date: string }

export function personalRecords(workouts: WorkoutLog[]): PersonalRecord[] {
  const best = new Map<string, PersonalRecord>()
  const offer = (exerciseId: string, type: RecordType, value: number, date: string) => {
    const key = `${exerciseId}|${type}`
    if (value > 0 && value > (best.get(key)?.value ?? 0)) best.set(key, { exerciseId, type, value: Math.round(value * 100) / 100, date })
  }
  for (const w of [...workouts].filter((x) => !x.demo).sort((a, b) => a.date.localeCompare(b.date))) {
    for (const item of w.exercises) {
      const e = exerciseById(item.exerciseId)
      if (!e || w.practice?.[item.exerciseId]?.assistance) continue
      const sets = item.sets.filter((s) => s.done)
      for (const s of sets) {
        if (e.measure === 'reps') {
          offer(e.id, 'max_weight', s.weight, w.date)
          if (!s.weight) offer(e.id, 'max_reps', s.reps, w.date)
        } else offer(e.id, 'longest_duration', s.reps, w.date)
      }
      offer(e.id, 'max_volume', sets.reduce((a, s) => a + s.weight * s.reps, 0), w.date)
    }
  }
  return [...best.values()]
}

/** Per-exercise trend. A percentage is only given with three or more sessions. */
export function exerciseTrends(workouts: WorkoutLog[]) {
  const ids = [...new Set(workouts.flatMap((w) => w.exercises.map((e) => e.exerciseId)))].filter(exerciseById)
  return ids
    .map((id) => {
      const history = performances(workouts.filter(w=>!w.practice?.[id]?.assistance).map((w) => ({ ...w, demo: false })), id)
      const first = history[0]?.score ?? 0
      const last = history.at(-1)?.score ?? 0
      return {
        exerciseId: id, sessions: history.length, weighted: history.some((p) => p.weight > 0),
        changePct: history.length >= 3 && first > 0 ? Math.round(((last - first) / first) * 100) : null,
      }
    })
    .sort((a, b) => b.sessions - a.sessions)
}

export function muscleFrequency(workouts: WorkoutLog[], today: string, days = 28) {
  const out = new Map<string, { muscle: string; sets: number; sessions: number }>()
  for (const w of within(workouts, addDays(today, -(days - 1)), today)) {
    const seen = new Set<string>()
    for (const item of w.exercises) {
      const muscle = exerciseById(item.exerciseId)?.muscle
      if (!muscle || !item.sets.some(s => s.done)) continue
      const row = out.get(muscle) ?? { muscle, sets: 0, sessions: 0 }
      row.sets += item.sets.filter((s) => s.done).length
      if (!seen.has(muscle)) row.sessions++
      seen.add(muscle)
      out.set(muscle, row)
    }
  }
  return [...out.values()].sort((a, b) => b.sets - a.sets)
}

const dayNumber = (k: string) => Math.round(fromKey(k).getTime() / 86400000)

/** Average weekly change by least squares over 8 weeks. Needs 3+ weigh-ins spanning 2+ weeks. */
export function weightTrend(weights: WeightEntry[], today: string) {
  const list = within(weights, addDays(today, -55), today).sort((a, b) => a.date.localeCompare(b.date))
  if (list.length < 3 || dayNumber(list.at(-1)!.date) - dayNumber(list[0].date) < 14) return null
  const x = list.map((w) => dayNumber(w.date))
  const mx = mean(x)!
  const my = mean(list.map((w) => w.kg))!
  const slope = x.reduce((a, xi, i) => a + (xi - mx) * (list[i].kg - my), 0) / x.reduce((a, xi) => a + (xi - mx) ** 2, 0)
  return { perWeekKg: Math.round(slope * 7 * 100) / 100, entries: list.length }
}

export function goalProgress(profile: Profile, weights: WeightEntry[]) {
  const target = profile.targetWeightKg
  if (!target) return { status: 'no-target' as const }
  if (target / (profile.heightCm / 100) ** 2 < 18.5) return { status: 'unsafe' as const }
  const sorted = [...weights].sort((a, b) => a.date.localeCompare(b.date))
  if (sorted.length < 2) return { status: 'no-data' as const }
  const start = sorted[0].kg
  const current = sorted.at(-1)!.kg
  const total = target - start
  const pct = Math.abs(total) < 0.1 ? null : Math.round(Math.min(1, Math.max(0, (current - start) / total)) * 100)
  return { status: 'ok' as const, start, current, target, pct, remainingKg: Math.round(Math.abs(target - current) * 10) / 10 }
}

/** Last 14 days against the 14 before. Averages need at least 3 entries. */
export function recoveryTrends(checkIns: CheckIn[], workouts: WorkoutLog[], today: string) {
  const window = (from: number, to: number) => {
    const c = within(checkIns, addDays(today, from), addDays(today, to))
    const f = within(workouts, addDays(today, from), addDays(today, to)).flatMap((w) => (w.feedback ? [w.feedback] : []))
    const avg = (list: number[]) => (list.length >= 3 ? Math.round(mean(list)! * 10) / 10 : null)
    return {
      sleep: avg(c.map((x) => x.sleepHours)),
      readiness: avg(c.map((x) => readiness(x).score)),
      fatigue: avg(f.map((x) => x.fatigue)),
      difficulty: avg(f.map((x) => x.difficulty)),
      satisfaction: avg(f.map((x) => x.satisfaction)),
    }
  }
  const now = window(-13, 0)
  const before = window(-27, -14)
  return (['sleep', 'readiness', 'fatigue', 'difficulty', 'satisfaction'] as const).map((key) => ({ key, now: now[key], before: before[key] }))
}
