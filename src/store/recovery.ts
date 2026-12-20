import { keepGroups } from '../engine/workouts'
import { toKey } from '../lib/date'
import type { Session, WorkoutLog } from '../types'

/** After this long without a change, the user had stopped training. */
const IDLE_MS = 3 * 3600_000

export const lastActive = (s: Session) => s.updatedAt ?? s.startedAt

/** Time paused up to `now`, including a pause still running. */
export const pausedFor = (s: Session, now: number) => (s.pausedMs ?? 0) + (s.pausedAt ? Math.max(0, now - s.pausedAt) : 0)

/**
 * The record a session turns into, or null with nothing done.
 * A workout finished long after it was interrupted keeps its own day and real length.
 */
export function completedLog(session: Session, now: number, fallbackId: string): WorkoutLog | null {
  const exercises = keepGroups(session.exercises.map((e) => ({ ...e, sets: e.sets.filter((s) => s.done) })), (e) => e.sets.length > 0)
  if (!exercises.length) return null
  const interrupted = now - lastActive(session) > IDLE_MS
  const end = interrupted ? lastActive(session) : now
  return {
    ...(session.exercises.some(e=>!e.sets.some(s=>s.done)) && { skippedIds:session.exercises.filter(e=>!e.sets.some(s=>s.done)).map(e=>e.exerciseId) }),
    // The session's own id, so finishing it twice can only ever produce one record.
    id: session.id ?? fallbackId,
    date: toKey(new Date(interrupted ? session.startedAt : now)),
    name: session.name, planId: session.planId,
    durationMin: Math.max(1, Math.round((end - session.startedAt - pausedFor(session, end)) / 60000)),
    exercises: exercises.map(({ skipped: _, ...e }) => e),
    ...(session.notes && Object.keys(session.notes).length && { notes: session.notes }),
  }
}
