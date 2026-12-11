import type { FoodEntry, Meal, Profile, WaterEntry, WeightEntry, WorkoutLog } from '../types'
import { addDays, todayKey } from '../lib/date'
import { FOODS } from './foods'
import { planById } from './plans'

/** Sample records so charts have something to show. Every record is flagged `demo: true`. */
export function makeDemoData(profile: Profile) {
  const today = todayKey()
  const trend = profile.goal === 'build' ? -0.22 : profile.goal === 'lose' ? 0.42 : 0.04

  const weights: WeightEntry[] = Array.from({ length: 12 }, (_, n) => {
    const weeksAgo = 12 - n
    const wobble = [0.2, -0.15, 0.1, -0.05][n % 4]
    return { date: addDays(today, -weeksAgo * 7), kg: +(profile.weightKg + trend * weeksAgo + wobble).toFixed(1), demo: true }
  })

  const plan = planById(profile.equipment === 'gym' ? 'foundation' : profile.equipment === 'dumbbells' ? 'dumbbell' : 'home')!
  const offsets = [34, 32, 29, 27, 25, 22, 20, 18, 15, 13, 11, 8, 6, 4, 2, 1]
  const workouts: WorkoutLog[] = offsets.map((ago, n) => {
    const day = plan.days[n % plan.days.length]
    return {
      id: `demo-w${n}`, date: addDays(today, -ago), name: day.name, planId: plan.id,
      durationMin: 32 + ((n * 7) % 20), demo: true,
      exercises: day.items.map((it, k) => ({
        exerciseId: it.exerciseId,
        sets: Array.from({ length: it.sets }, () => ({
          weight: plan.equipment === 'bodyweight' ? 0 : 10 + k * 4 + Math.floor(n / 3) * 2.5,
          reps: it.reps, done: true,
        })),
      })),
    }
  })

  const food: FoodEntry[] = []
  const menu: [Meal, string][][] = [
    [['Breakfast', 'idli'], ['Lunch', 'rajma'], ['Lunch', 'rice'], ['Snack', 'chana'], ['Dinner', 'dal'], ['Dinner', 'roti']],
    [['Breakfast', 'poha'], ['Lunch', 'chole'], ['Lunch', 'roti'], ['Snack', 'banana'], ['Dinner', 'khichdi'], ['Dinner', 'curd']],
    [['Breakfast', 'dosa'], ['Lunch', 'soya'], ['Lunch', 'rice'], ['Snack', 'sprouts'], ['Dinner', 'dal'], ['Dinner', 'roti']],
  ]
  const water: WaterEntry[] = []
  for (let ago = 6; ago >= 0; ago--) {
    const date = addDays(today, -ago)
    const items = ago === 0 ? menu[0].slice(0, 3) : menu[ago % 3]
    items.forEach(([meal, id], k) => {
      const { name, serving, kcal, protein, carbs, fat } = FOODS.find((x) => x.id === id)!
      const qty = id === 'roti' ? 3 : 1
      food.push({ id: `demo-f${ago}-${k}`, date, meal, name, serving, qty, kcal: kcal * qty, protein: protein * qty, carbs: carbs * qty, fat: fat * qty, demo: true })
    })
    water.push({ id: `demo-h${ago}`, date, ml: ago === 0 ? 1000 : [2750, 2000, 3000, 2250][ago % 4], demo: true })
  }

  return { weights, workouts, food, water }
}
