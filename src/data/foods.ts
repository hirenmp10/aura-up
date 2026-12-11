/** Per-serving list kept for the quick food picker and demo data. Built from the catalogue. */
import { DIET_ALLOWS, servingView } from '../nutrition/foods'
import type { Diet, Food } from '../types'
import { FOOD_DB } from './foodDb'

export const FOODS: Food[] = FOOD_DB.map((f) => {
  const v = servingView(f.id)!
  return { id: f.id, name: f.name, serving: v.serving, kcal: Math.round(v.kcal), protein: v.protein, carbs: v.carbs, fat: v.fat, diet: f.diet }
})

export const foodsForDiet = (diet: Diet) =>
  FOODS.filter((x) => DIET_ALLOWS[diet].includes(x.diet) && (diet !== 'jain' || FOOD_DB.find((f) => f.id === x.id)!.jain))
