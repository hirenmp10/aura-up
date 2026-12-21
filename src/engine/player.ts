/**
 * Workout player transitions. Pure: each takes the active session (or the app data) and returns the next one,
 * so the store applies them with `update` and tests can check them without a browser.
 */
import { exerciseById } from '../data/exercises'
import { pausedFor } from '../store/recovery'
import type { Session, WorkoutLog } from '../types'
import type { Constraints } from './constraints'
import { toPlanned, type TrainingInput } from './generator'
import { substitutes } from './modify'

const touch = (s: Session, now: number): Session => ({ ...s, updatedAt: now })

export function pause(s: Session, now: number): Session {
  return s.pausedAt ? s : touch({ ...s, pausedAt: now }, now)
}

export function resume(s: Session, now: number): Session {
  if (!s.pausedAt) return s
  const { pausedAt: _, ...rest } = s
  return touch({ ...rest, pausedMs: pausedFor(s, now) }, now)
}

/** Seconds of training so far, not counting pauses. */
export const activeSeconds = (s: Session, now: number) => Math.max(0, (now - s.startedAt - pausedFor(s, now)) / 1000)

/** The exercise to work on: the first one with an unfinished set that hasn't been skipped. */
export const currentIndex = (s: Session) => s.exercises.findIndex((e) => !e.skipped && e.sets.some((x) => !x.done))

export function setSkipped(s: Session, index: number, skipped: boolean, now: number): Session {
  return touch({ ...s, exercises: s.exercises.map((e, i) => (i !== index ? e : skipped ? { ...e, skipped: true } : (({ skipped: _, ...rest }) => rest)(e))) }, now)
}

export function setNote(s: Session, exerciseId: string, text: string, now: number): Session {
  const notes = { ...s.notes }
  const clean = text.slice(0, 500)
  if (clean.trim()) notes[exerciseId] = clean
  else delete notes[exerciseId]
  return touch({ ...s, notes }, now)
}

/** Safe swaps for an exercise not yet started, checked against the user's limits. */
export function sessionReplacements(s: Session, index: number, c: Constraints, max = 4) {
  const item = s.exercises[index]
  if (!item || item.sets.some((x) => x.done)) return []
  return substitutes(item.exerciseId, c, s.exercises.map((e) => e.exerciseId)).slice(0, max)
}

/**
 * Swaps an exercise that has no finished sets. The new one gets its own prescription;
 * a replacement outside the limits, or one already in the workout, is refused.
 */
export function replaceInSession(s: Session, index: number, replacementId: string, input: TrainingInput, c: Constraints, now: number): Session | null {
  if (!sessionReplacements(s, index, c, Infinity).some((o) => o.id === replacementId)) return null
  const item = s.exercises[index]
  const p = toPlanned(exerciseById(replacementId), input, c)
  const { [item.exerciseId]: _n, ...notes } = s.notes ?? {}
  return touch({
    ...s, notes,
    exercises: s.exercises.map((e, i) => (i !== index ? e : {
      exerciseId: replacementId, restSec: p.restSec, ...(e.linked && { linked: true }),
      sets: Array.from({ length: e.sets.length || p.sets }, () => ({ weight: p.weightKg, reps: p.reps, done: false })),
    })),
  }, now)
}

export interface Previous { date: string; sets: number; best: { weight: number; reps: number } }

/** The most recent real (non-sample) workout that included this exercise. */
export function previousPerformance(workouts: WorkoutLog[], exerciseId: string, excludeId?: string): Previous | null {
  for (let i = workouts.length - 1; i >= 0; i--) {
    const w = workouts[i]
    if (w.demo || w.id === excludeId) continue
    const sets = w.exercises.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets.filter((x) => x.done))
    if (!sets.length) continue
    const best = sets.reduce((a, b) => (b.weight > a.weight || (b.weight === a.weight && b.reps > a.reps) ? b : a))
    return { date: w.date, sets: sets.length, best: { weight: best.weight, reps: best.reps } }
  }
  return null
}
