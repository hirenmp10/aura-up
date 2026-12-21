/**
 * Estimated muscle recovery from the user's own logged sets and soreness reports. A rule of thumb, not a
 * measurement: about two days for large muscles and a day and a half for small ones after moderate work, longer
 * after a big session or while the user reports soreness. Only dates are logged, so a day counts as 24 hours.
 */
import { GROUP_IDS } from '../data/muscles'
import { fromKey } from '../lib/date'
import type { MuscleGroup, Soreness, WorkoutLog } from '../types'
import { currentSoreness, muscleStats, type MuscleStat } from './strength'

export type RecoveryState = 'fresh' | 'ready' | 'recovering' | 'rest'

export interface Recovery {
  state: RecoveryState
  /** 0–100; 100 once the estimated time has passed */
  percent: number
  /** estimated hours still to go, 0 when ready */
  hoursLeft: number
  /** main-muscle sets in the last session that trained it */
  lastSets: number
}

const SMALL = new Set<MuscleGroup>(['biceps', 'triceps', 'forearms', 'calves', 'abs', 'obliques'])

export const RECOVERY_NOTE = 'An estimate from your logged sets and soreness reports, not a measurement. How you feel comes first.'

export const RECOVERY_COLOR: Record<RecoveryState, string> = { fresh: '#9aa3a8', ready: '#c8f542', recovering: '#f5c542', rest: '#ff8a4c' }
export const RECOVERY_LABEL: Record<RecoveryState, string> = { fresh: 'Not trained recently', ready: 'Recovered', recovering: 'Recovering', rest: 'Needs rest' }

/** Hours a muscle is estimated to need after `sets` main-muscle sets in one day. */
export function hoursNeeded(muscle: MuscleGroup, sets: number, soreness = 0) {
  const base = SMALL.has(muscle) ? 36 : 48
  const load = sets >= 6 ? 24 : sets >= 3 ? 0 : -12
  return base + load + (soreness >= 2 ? 24 : 0)
}

export function recoveryOf(muscle: MuscleGroup, stat: MuscleStat, soreness: Soreness[], today: string): Recovery {
  const sore = currentSoreness(soreness, muscle, today)
  const level = sore?.level ?? 0
  if (!stat.lastTrained) {
    return level >= 3 ? { state: 'rest', percent: 0, hoursLeft: 24, lastSets: 0 } : { state: 'fresh', percent: 100, hoursLeft: 0, lastSets: 0 }
  }
  const lastSets = stat.recent.filter((r) => r.date === stat.lastTrained).reduce((a, r) => a + r.sets, 0)
  const days = Math.max(0, Math.round((fromKey(today).getTime() - fromKey(stat.lastTrained).getTime()) / 86_400_000))
  const need = hoursNeeded(muscle, lastSets, level)
  const elapsed = days * 24
  const percent = Math.min(100, Math.round((elapsed / need) * 100))
  const hoursLeft = Math.max(0, need - elapsed)
  // A report of real soreness always means rest, whatever the clock says.
  const state: RecoveryState = level >= 3 ? 'rest' : percent >= 100 ? 'ready' : percent >= 50 ? 'recovering' : 'rest'
  return { state, percent: level >= 3 ? Math.min(percent, 40) : percent, hoursLeft, lastSets }
}

export function recoveryMap(workouts: WorkoutLog[], soreness: Soreness[], today: string): Record<MuscleGroup, Recovery> {
  const stats = muscleStats(workouts, today)
  return Object.fromEntries(GROUP_IDS.map((g) => [g, recoveryOf(g, stats[g], soreness, today)])) as Record<MuscleGroup, Recovery>
}

/** Muscles worth training next: recovered (or untrained) and below about 10 main sets this week, least trained first. */
export function trainNext(workouts: WorkoutLog[], soreness: Soreness[], today: string, limit = 4): MuscleGroup[] {
  const stats = muscleStats(workouts, today)
  const rec = recoveryMap(workouts, soreness, today)
  return GROUP_IDS.filter((g) => (rec[g].state === 'ready' || rec[g].state === 'fresh') && stats[g].primarySets < 10)
    .sort((a, b) => stats[a].primarySets - stats[b].primarySets)
    .slice(0, limit)
}
