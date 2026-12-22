import { workoutVolume } from '../lib/calc'
import { exerciseById } from '../data/exercises'
import { addDays } from '../lib/date'
import type { WorkoutLog } from '../types'

/** Seven calendar dates. Missing logs carry no implied reps, rest or missed sessions. */
export function activityDays(logs: WorkoutLog[], today: string) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i - 6)
    const sessions = logs.filter(w => !w.demo && w.date === date)
    let reps = 0, sets = 0
    for (const s of sessions) for (const e of s.exercises) {
      const completed = e.sets.filter(x => x.done)
      sets += completed.length
      if (exerciseById(e.exerciseId)?.measure === 'reps') {
        reps += completed.reduce((n, x) => n + x.reps, 0)
      }
    }
    return { date, volume: sessions.reduce((total, session) => total + workoutVolume(session), 0), workouts: sessions.length, sets, reps, minutes: sessions.reduce((n,w) => n+w.durationMin,0) }
  })
}
