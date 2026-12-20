import { useMemo } from 'react'
import { exerciseById, isCustomId } from '../data/exercises'
import { buildConstraints, recentPainAreas, restrictionReasons } from '../engine/constraints'
import { venue } from '../engine/modes'
import { todayKey } from '../lib/date'
import { useStore } from '../store/useStore'

/** The same limits the plan is built with, including recently reported pain. */
export function useConstraints() {
  const profile = useStore((s) => s.profile)
  const prefs = useStore((s) => s.exercisePrefs)
  const checkIns = useStore((s) => s.checkIns)
  const workouts = useStore((s) => s.workouts)
  return useMemo(() => buildConstraints({ ...profile, location: venue(profile ?? {},todayKey()) }, prefs, recentPainAreas(checkIns, workouts, todayKey())), [profile, prefs, checkIns, workouts])
}

/**
 * For the user's own exercises: says when one hasn't been checked, or exactly which limit it
 * conflicts with. Shows nothing otherwise; passing the checks is not a claim that it is safe.
 */
export function LimitNote({ id }: { id: string }) {
  const constraints = useConstraints()
  // Subscribing keeps the note current while the exercise is being edited.
  useStore((s) => s.customExercises)
  if (!isCustomId(id)) return null
  const e = exerciseById(id)
  if (!e.custom?.assessed) return <span className="block text-xs font-bold text-fog">Not checked against your limits · never suggested</span>
  const reasons = restrictionReasons(e, constraints)
  return reasons.length ? <span className="block text-xs font-bold text-ember">{reasons.join(' ')}</span> : null
}
