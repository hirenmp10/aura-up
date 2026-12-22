import { GROUP_IDS, musclesFor } from '../data/muscles'
import { addDays } from '../lib/date'
import type { MuscleGroup, WorkoutLog } from '../types'

/** One entry per logged exercise. A camera preview or unfinished set has no effect. */
export function mapSets(workouts: WorkoutLog[], today: string) {
  const first = addDays(today, -6)
  return workouts.filter(w => !w.demo && w.date >= first && w.date <= today)
    .flatMap(w => w.exercises.map(e => ({
      date: w.date, exercise: e.exerciseId, sets: e.sets.filter(s => s.done).length,
      ...musclesFor(e.exerciseId),
    }))).filter(row => row.sets > 0).sort((a,b) => b.date.localeCompare(a.date))
}

export const ASSIST_COLOR = '#70b6db'
export function trainingOverlay(rows: ReturnType<typeof mapSets>) {
  const main = new Map<MuscleGroup, number>()
  const supporting = new Set<MuscleGroup>()
  for (const row of rows) {
    for (const g of row.primary) main.set(g, (main.get(g) ?? 0) + row.sets)
    for (const g of row.secondary) supporting.add(g)
  }
  const peak = Math.max(1, ...main.values())
  const intensity = Object.fromEntries(GROUP_IDS.map(g => [g, (main.get(g) ?? 0) / peak]))
  const colors = Object.fromEntries([...supporting].filter(g => !main.has(g)).map(g => [g, ASSIST_COLOR]))
  return { intensity, colors, main, supporting }
}
