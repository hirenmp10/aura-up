/** Muscle training figures and strength analytics. Demo records are always excluded. */
import { exerciseById } from '../data/exercises'
import { GROUP_IDS, musclesFor } from '../data/muscles'
import { doneSets, workoutVolume } from '../lib/calc'
import { addDays, fromKey, toKey } from '../lib/date'
import type { MuscleGroup, Soreness, WorkoutLog } from '../types'
import { mondayOf } from './generator'

const real = (list: WorkoutLog[]) => list.filter((w) => !w.demo).sort((a, b) => a.date.localeCompare(b.date))
const round = (n: number) => Math.round(n * 10) / 10

export interface MuscleStat {
  /** sets in the last 7 days; assisting work counts half */
  weeklySets: number
  /** sets in the last 7 days where this was a main muscle */
  primarySets: number
  /** kg × reps in the last 7 days, main muscle only */
  weeklyVolumeKg: number
  /** training days per week, averaged over 4 weeks */
  daysPerWeek: number
  lastTrained: string | null
  recent: { date: string; exerciseId: string; sets: number }[]
}

export function muscleStats(workouts: WorkoutLog[], today: string): Record<MuscleGroup, MuscleStat> {
  const out = Object.fromEntries(GROUP_IDS.map((g) => [g, { weeklySets: 0, primarySets: 0, weeklyVolumeKg: 0, daysPerWeek: 0, lastTrained: null, recent: [] } as MuscleStat])) as unknown as Record<MuscleGroup, MuscleStat>
  const days = Object.fromEntries(GROUP_IDS.map((g) => [g, new Set<string>()])) as Record<MuscleGroup, Set<string>>
  const weekFrom = addDays(today, -6)
  const monthFrom = addDays(today, -27)
  for (const w of real(workouts).filter((x) => x.date <= today)) {
    for (const item of w.exercises) {
      const done = item.sets.filter((s) => s.done)
      if (!done.length) continue
      const { primary, secondary } = musclesFor(item.exerciseId)
      for (const [group, share] of [...primary.map((g) => [g, 1] as const), ...secondary.map((g) => [g, 0.5] as const)]) {
        const m = out[group]
        if (w.date >= weekFrom) {
          m.weeklySets += done.length * share
          if (share === 1) m.primarySets += done.length
          if (share === 1) m.weeklyVolumeKg += done.reduce((a, s) => a + s.weight * s.reps, 0)
        }
        if (share === 1) {
          if (w.date >= monthFrom) days[group].add(w.date)
          m.lastTrained = w.date
          m.recent.unshift({ date: w.date, exerciseId: item.exerciseId, sets: done.length })
        }
      }
    }
  }
  for (const g of GROUP_IDS) {
    out[g].daysPerWeek = round(days[g].size / 4)
    out[g].weeklyVolumeKg = Math.round(out[g].weeklyVolumeKg)
    out[g].recent = out[g].recent.slice(0, 5)
  }
  return out
}

/** Today's or the last two days' self-report. Older reports say nothing about today. */
export const currentSoreness = (list: Soreness[], muscle: MuscleGroup, today: string) =>
  list.filter((s) => s.muscle === muscle && s.date >= addDays(today, -2) && s.date <= today).sort((a, b) => a.date.localeCompare(b.date)).at(-1) ?? null

export const E1RM_SOURCE = 'Epley formula (B. Epley, “Poundage Chart”, 1985): weight × (1 + reps ÷ 30), used for sets of 1–10 reps.'

/** Estimated one-rep max, or null when the set can't support an estimate. */
export function estimate1RM(weightKg: number, reps: number): number | null {
  if (!Number.isFinite(weightKg) || !Number.isInteger(reps) || weightKg <= 0 || weightKg > 1000 || reps < 1 || reps > 10) return null
  return round(reps === 1 ? weightKg : weightKg * (1 + reps / 30))
}

export interface ExercisePoint { date: string; e1rm: number | null; topWeightKg: number; bestReps: number; volumeKg: number }

/** One point per day the exercise was done. */
export function exerciseHistory(workouts: WorkoutLog[], exerciseId: string): ExercisePoint[] {
  const out = new Map<string, ExercisePoint>()
  const weighted = exerciseById(exerciseId)?.measure === 'reps'
  for (const w of real(workouts)) {
    for (const item of w.exercises.filter((e) => e.exerciseId === exerciseId)) {
      for (const s of item.sets.filter((x) => x.done && x.reps > 0 && x.weight >= 0)) {
        const p = out.get(w.date) ?? { date: w.date, e1rm: null, topWeightKg: 0, bestReps: 0, volumeKg: 0 }
        const est = weighted ? estimate1RM(s.weight, s.reps) : null
        if (est !== null && est > (p.e1rm ?? 0)) p.e1rm = est
        p.topWeightKg = Math.max(p.topWeightKg, s.weight)
        p.bestReps = Math.max(p.bestReps, s.reps)
        if (weighted) p.volumeKg += s.weight * s.reps
        out.set(w.date, p)
      }
    }
  }
  return [...out.values()]
}

/** Five or more sessions where the last three never beat the earlier best. */
export function isPlateau(history: ExercisePoint[]) {
  if (history.length < 5) return false
  // Compare like with like: estimates if every session has one, otherwise weight or reps.
  const score = history.every((p) => p.e1rm !== null) ? (p: ExercisePoint) => p.e1rm!
    : history.some((p) => p.topWeightKg > 0) ? (p: ExercisePoint) => p.topWeightKg
      : (p: ExercisePoint) => p.bestReps
  const earlier = Math.max(...history.slice(0, -3).map(score))
  return history.slice(-3).every((p) => score(p) <= earlier)
}

export interface RecordEvent { date: string; exerciseId: string; kind: 'weight' | 'reps'; value: number }

/** Each time a previous best was beaten. A first attempt is a starting point, not a record. */
export function recordEvents(workouts: WorkoutLog[]): RecordEvent[] {
  const best = new Map<string, number>()
  const out: RecordEvent[] = []
  for (const w of real(workouts)) {
    for (const item of w.exercises) {
      const done = item.sets.filter((s) => s.done)
      if (!done.length) continue
      const top = Math.max(...done.map((s) => s.weight))
      const kind = top > 0 ? 'weight' : 'reps'
      const value = top > 0 ? top : Math.max(...done.map((s) => s.reps))
      const key = `${item.exerciseId}|${kind}`
      const before = best.get(key)
      if (before !== undefined && value > before) out.push({ date: w.date, exerciseId: item.exerciseId, kind, value })
      if (before === undefined || value > before) best.set(key, value)
    }
  }
  return out
}

export interface Period { start: string; label: string; workouts: number; days: number; minutes: number; sets: number; volumeKg: number; avgMinutes: number | null }

function period(list: WorkoutLog[], start: string, label: string): Period {
  const minutes = list.reduce((a, w) => a + w.durationMin, 0)
  return {
    start, label, workouts: list.length, days: new Set(list.map((w) => w.date)).size, minutes,
    sets: list.reduce((a, w) => a + doneSets(w), 0),
    volumeKg: Math.round(list.reduce((a, w) => a + workoutVolume(w), 0)),
    avgMinutes: list.length ? Math.round(minutes / list.length) : null,
  }
}

/** Oldest first. Weeks before the first recorded workout are left out. */
export function weeklySummaries(workouts: WorkoutLog[], today: string, count = 8): Period[] {
  const list = real(workouts)
  if (!list.length) return []
  return Array.from({ length: count }, (_, i) => addDays(mondayOf(today), -7 * (count - 1 - i)))
    .filter((start) => addDays(start, 6) >= list[0].date)
    .map((start) => period(list.filter((w) => w.date >= start && w.date <= addDays(start, 6)), start, start.slice(5)))
}

export function monthlySummaries(workouts: WorkoutLog[], today: string, count = 6): Period[] {
  const list = real(workouts)
  if (!list.length) return []
  const now = fromKey(today)
  return Array.from({ length: count }, (_, i) => toKey(new Date(now.getFullYear(), now.getMonth() - (count - 1 - i), 1)).slice(0, 7))
    .filter((month) => month >= list[0].date.slice(0, 7))
    .map((month) => period(list.filter((w) => w.date.startsWith(month)), `${month}-01`, month))
}

/** Share of main-muscle sets per group from `from` to today (default: the last 28 days). */
export function muscleDistribution(workouts: WorkoutLog[], today: string, from = addDays(today, -27)) {
  const totals = new Map<MuscleGroup, number>()
  for (const w of real(workouts).filter((x) => x.date >= from && x.date <= today)) {
    for (const item of w.exercises) {
      const sets = item.sets.filter((s) => s.done).length
      if (sets) for (const g of musclesFor(item.exerciseId).primary) totals.set(g, (totals.get(g) ?? 0) + sets)
    }
  }
  const all = [...totals.values()].reduce((a, b) => a + b, 0)
  return [...totals].sort((a, b) => b[1] - a[1]).map(([muscle, sets]) => ({ muscle, sets, pct: Math.round((sets / all) * 100) }))
}
