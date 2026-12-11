import { sumFood } from '../lib/calc'
import { addDays } from '../lib/date'
import type { FoodEntry, Meal, WaterEntry } from '../types'
import type { Slot } from './types'

export const mealOfSlot = (slot: Slot): Meal =>
  slot === 'Breakfast' || slot === 'Lunch' || slot === 'Dinner' ? slot : 'Snack'

/** The last `n` days, oldest first. */
export function dailyNutrition(food: FoodEntry[], water: WaterEntry[], today: string, n = 7) {
  return Array.from({ length: n }, (_, i) => {
    const date = addDays(today, i - (n - 1))
    const entries = food.filter((f) => f.date === date)
    return { date, entries: entries.length, ...sumFood(entries), waterMl: water.filter((w) => w.date === date).reduce((a, w) => a + w.ml, 0) }
  })
}

/** Averages over days that have data only; a day with nothing logged is not a zero. */
export function weeklyNutrition(food: FoodEntry[], water: WaterEntry[], today: string) {
  const days = dailyNutrition(food, water, today)
  const eaten = days.filter((d) => d.entries)
  const drank = days.filter((d) => d.waterMl)
  const mean = (list: number[]) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null)
  return {
    loggedDays: eaten.length,
    avgKcal: mean(eaten.map((d) => d.kcal)),
    avgProtein: mean(eaten.map((d) => d.protein)),
    waterDays: drank.length,
    avgWaterMl: mean(drank.map((d) => d.waterMl)),
  }
}

/** Distinct foods logged recently, newest first. */
export function recentFoods(food: FoodEntry[], limit = 12) {
  const seen = new Map<string, FoodEntry>()
  for (const f of [...food].filter((x) => !x.demo).reverse().sort((a, b) => b.date.localeCompare(a.date))) {
    const key = `${f.name}|${f.serving}`
    if (!seen.has(key)) seen.set(key, f)
  }
  return [...seen.values()].slice(0, limit)
}
