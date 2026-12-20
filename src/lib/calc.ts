import type { FoodEntry, Profile, Targets, WeightUnit, WorkoutLog } from '../types'
import { addDays, todayKey } from './date'

/** Starting-point estimate (Mifflin-St Jeor × moderate activity). Users can edit every value. */
export function estimateTargets(p: Profile): Targets {
  const sexTerm = p.sex === 'male' ? 5 : p.sex === 'female' ? -161 : -78
  const bmr = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + sexTerm
  const activity = 1.3 + p.daysPerWeek * 0.05
  // Recomposition trains like muscle gain but eats near maintenance.
  const recomp = p.goals?.primary === 'recomp' && p.goal === 'build'
  const wanted = recomp ? 0 : { lose: -400, build: 250, maintain: 0, endurance: 150, strength: 150, mobility: 0, bodyweight: 0 }[p.goal]
  // No calorie deficit for under-18s or anyone already at a low body mass index.
  const lowBmi = p.weightKg / (p.heightCm / 100) ** 2 < 18.5
  const adjust = wanted < 0 && (p.age < 18 || lowBmi) ? 0 : wanted
  const kcal = Math.max(p.age < 18 ? 1800 : 1200, Math.round((bmr * activity + adjust) / 10) * 10)
  const protein = Math.round(p.weightKg * (['build', 'lose', 'strength'].includes(p.goal) ? 1.7 : 1.4))
  const fat = Math.round((kcal * 0.27) / 9)
  const carbs = Math.max(50, Math.round((kcal - protein * 4 - fat * 9) / 4))
  const waterMl = Math.min(4000, Math.max(2000, Math.round((p.weightKg * 35) / 250) * 250))
  const activeMin = p.experience === 'beginner' ? 30 : p.experience === 'intermediate' ? 45 : 60
  return { kcal, protein, carbs, fat, waterMl, activeMin }
}

const LB = 2.20462
export const toUnit = (kg: number, unit: WeightUnit) => +(unit === 'lb' ? kg * LB : kg).toFixed(1)
export const fromUnit = (v: number, unit: WeightUnit) => +(unit === 'lb' ? v / LB : v).toFixed(2)

export const sumFood = (list: FoodEntry[]) =>
  list.reduce(
    (a, f) => ({ kcal: a.kcal + f.kcal, protein: a.protein + f.protein, carbs: a.carbs + f.carbs, fat: a.fat + f.fat }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 },
  )

export const workoutVolume = (w: WorkoutLog) =>
  w.exercises.reduce((a, e) => a + e.sets.reduce((b, s) => b + (s.done ? s.weight * s.reps : 0), 0), 0)
export const doneSets = (w: Pick<WorkoutLog, 'exercises'>) =>
  w.exercises.reduce((a, e) => a + e.sets.filter((s) => s.done).length, 0)

/** Consecutive training days ending today (or yesterday), and the longest run ever. */
export function streaks(workouts: WorkoutLog[]) {
  const days = [...new Set(workouts.map((w) => w.date))].sort()
  let best = 0
  let run = 0
  days.forEach((d, i) => {
    run = i && addDays(days[i - 1], 1) === d ? run + 1 : 1
    best = Math.max(best, run)
  })
  const set = new Set(days)
  let cursor = set.has(todayKey()) ? todayKey() : addDays(todayKey(), -1)
  let current = 0
  while (set.has(cursor)) {
    current++
    cursor = addDays(cursor, -1)
  }
  return { current, best }
}
