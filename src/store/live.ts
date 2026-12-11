/** Saving confirmed Live Trainer sets. Only appends to a workout that Live Trainer itself created. */
import { todayKey } from '../lib/date'
import type { WorkoutLog } from '../types'
import type { Data } from './useStore'

export interface ConfirmedSet {
  exerciseId: string
  /** reps, or seconds for a hold */
  reps: number
  weight: number
}

export interface LiveRecord {
  /** the workout created by this live session, or null before the first set */
  workoutId: string | null
  startedAt: number
  /** set when training from today's plan, so it counts as that session */
  planId?: string
  name: string
}

export function recordLiveSet(d: Data, live: LiveRecord, set: ConfirmedSet, newId: () => string, now = Date.now()): { patch: Partial<Data>; workoutId: string | null } {
  const reps = Math.round(set.reps)
  if (!Number.isFinite(reps) || reps < 1) return { patch: {}, workoutId: live.workoutId }
  const logged = { weight: Number.isFinite(set.weight) && set.weight > 0 ? set.weight : 0, reps: Math.min(reps, 3600), done: true }
  const durationMin = Math.max(1, Math.round((now - live.startedAt) / 60000))
  const existing = d.workouts.find((w) => w.id === live.workoutId)

  if (!existing) {
    const workout: WorkoutLog = {
      id: newId(), date: todayKey(), name: live.name, ...(live.planId && { planId: live.planId }),
      durationMin, exercises: [{ exerciseId: set.exerciseId, sets: [logged] }],
    }
    return { patch: { workouts: [...d.workouts, workout].sort((a, b) => a.date.localeCompare(b.date)) }, workoutId: workout.id }
  }

  const found = existing.exercises.some((e) => e.exerciseId === set.exerciseId)
  const exercises = found
    ? existing.exercises.map((e) => (e.exerciseId === set.exerciseId ? { ...e, sets: [...e.sets, logged] } : e))
    : [...existing.exercises, { exerciseId: set.exerciseId, sets: [logged] }]
  return { patch: { workouts: d.workouts.map((w) => (w.id === existing.id ? { ...w, exercises, durationMin } : w)) }, workoutId: existing.id }
}
