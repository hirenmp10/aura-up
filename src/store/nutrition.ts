import {needsReview} from "../science/safety"
/** Pure state transitions for the nutrition engine. The store wraps these. */
import { addDays, fromKey, todayKey } from '../lib/date'
import { estimateNutrition } from '../nutrition/estimate'
import { scale, servingView } from '../nutrition/foods'
import { generateDay, generateWeekMenus, type PlanContext } from '../nutrition/planner'
import { mealOfSlot } from '../nutrition/summary'
import type { DayMenu, Slot } from '../nutrition/types'
import type { FoodEntry, Meal } from '../types'
import type { Data } from './useStore'

export function planContext(d: Data): PlanContext | null {
  const p = d.profile
  if (!p) return null
  const estimate = estimateNutrition(p, d.nutritionPrefs)
  // Under-18s and people with a health condition never get a plan below the estimate.
  const floor = p.age < 18 || d.nutritionPrefs.conditions.length ? estimate.kcal : 1200
  return {
    diet: p.diet,
    prefs: d.nutritionPrefs,
    kcal: Math.max(floor, d.targets.kcal || estimate.kcal),
    protein: d.targets.protein || estimate.protein,
    custom: d.customFoods,
    prices: d.prices,
    favorites: d.favoriteFoods,
    isTrainingDay: (date) => p.trainingDays.includes((fromKey(date).getDay() + 6) % 7),
  }
}

export function putMenus(d: Data, menus: DayMenu[]): Pick<Data, 'menus'> {
  const dates = new Set(menus.map((m) => m.date))
  return { menus: [...d.menus.filter((m) => !dates.has(m.date)), ...menus].sort((a, b) => a.date.localeCompare(b.date)).slice(-35) }
}

export function generateMenus(d: Data, date: string, days: 1 | 7, variant = 0): Partial<Data> {
  const ctx = planContext(d)
  if (!ctx || !d.profile || needsReview(d.profile,d.nutritionPrefs.conditions)) return {}
  const next = days === 7
    ? generateWeekMenus(date, ctx, d.menus, variant)
    : [generateDay(date, ctx, d.menus.find((m) => m.date === date), new Map(), variant)]
  return putMenus(d, next)
}

/** Records a planned meal as eaten. Doing it twice does nothing. */
export function logMeal(d: Data, date: string, slot: Slot, newId: () => string): Partial<Data> {
  const menu = d.menus.find((m) => m.date === date)
  const meal = menu?.meals.find((m) => m.slot === slot)
  if (!menu || !meal || meal.loggedIds?.length || !meal.items.length || date > todayKey()) return {}
  const entries: FoodEntry[] = meal.items.flatMap((item) => {
    const v = servingView(item.foodId, d.customFoods)
    if (!v) return []
    const n = scale(v, item.servings)
    return [{
      id: newId(), date, meal: mealOfSlot(slot), name: v.name, serving: v.serving, qty: item.servings,
      kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat, foodKey: item.foodId, ...(n.fibre !== undefined && { fibre: n.fibre }),
    }]
  })
  const meals = menu.meals.map((m) => (m.slot === slot ? { ...m, loggedIds: entries.map((e) => e.id) } : m))
  return { food: [...d.food, ...entries], ...putMenus(d, [{ ...menu, meals }]) }
}

/** Deletes a food entry and, if its planned meal has none left, marks it not eaten. */
export function removeFoodEntry(d: Data, id: string): Partial<Data> {
  return {
    food: d.food.filter((f) => f.id !== id),
    menus: d.menus.map((menu) => ({
      ...menu,
      meals: menu.meals.map((m) => {
        if (!m.loggedIds?.includes(id)) return m
        const left = m.loggedIds.filter((x) => x !== id)
        return { ...m, loggedIds: left.length ? left : undefined }
      }),
    })),
  }
}

/** Changes how much was eaten (nutrients scale with it) or which meal it belongs to. */
export function editFoodEntry(d: Data, id: string, patch: { qty?: number; meal?: Meal }): Partial<Data> {
  return {
    food: d.food.map((f) => {
      if (f.id !== id) return f
      const qty = patch.qty !== undefined && Number.isFinite(patch.qty) && patch.qty > 0 ? Math.min(50, patch.qty) : f.qty
      const k = f.qty > 0 ? qty / f.qty : 1
      const r = (n: number) => Math.round(n * k * 100) / 100
      return { ...f, meal: patch.meal ?? f.meal, qty, kcal: r(f.kcal), protein: r(f.protein), carbs: r(f.carbs), fat: r(f.fat), ...(f.fibre !== undefined && { fibre: r(f.fibre) }) }
    }),
  }
}

/** Copies one meal from another day. */
export function copyMeal(d: Data, from: string, to: string, meal: Meal, newId: () => string): Partial<Data> {
  const copies = d.food.filter((f) => f.date === from && f.meal === meal && !f.demo).map((f) => ({ ...f, id: newId(), date: to }))
  return copies.length ? { food: [...d.food, ...copies] } : {}
}

export const weekAhead = (menus: DayMenu[], today = todayKey()) => menus.filter((m) => m.date >= today && m.date <= addDays(today, 6))
