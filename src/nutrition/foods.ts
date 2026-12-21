/** One view over catalogue and custom foods, plus the hard dietary rules. */
import { ingredientById } from '../data/ingredients'
import { foodById, FOOD_DB } from '../data/foodDb'
import type { Diet } from '../types'
import { provenanceOf, type Provenance } from './provenance'
import { ALLERGEN_LABELS, type CustomFood, type DietClass, type FoodItem, type MealItem, type Nutrients, type NutritionPrefs } from './types'

export interface ServingView extends Nutrients {
  id: string
  name: string
  serving: string
  custom: boolean
  estimate: 'typical' | 'recipe' | 'yours'
  /** null for the user's own foods, whose numbers are theirs */
  provenance: Provenance | null
}

const round = (n: number) => Math.round(n * 10) / 10

export function scale(n: Nutrients, factor: number): Nutrients {
  return {
    kcal: round(n.kcal * factor), protein: round(n.protein * factor), carbs: round(n.carbs * factor), fat: round(n.fat * factor),
    ...(n.fibre !== undefined && { fibre: round(n.fibre * factor) }),
  }
}

/** Nutrients in `grams` of a catalogue food. Invalid amounts count as zero. */
export const nutrientsFor = (food: FoodItem, grams: number) => scale(food.per100, Number.isFinite(grams) && grams > 0 ? grams / 100 : 0)

export function servingView(id: string, custom: CustomFood[] = []): ServingView | null {
  const food = foodById(id)
  if (food) {
    const portion = food.portions[0]
    return { id, name: food.name, serving: `${portion.label} (${portion.grams} g)`, custom: false, estimate: food.estimate, provenance: provenanceOf(food), ...nutrientsFor(food, portion.grams) }
  }
  const mine = custom.find((x) => x.id === id)
  if (!mine) return null
  const { kcal, protein, carbs, fat, fibre } = mine
  return { id, name: mine.name, serving: mine.serving, custom: true, estimate: 'yours', provenance: null, kcal, protein, carbs, fat, ...(fibre !== undefined && { fibre }) }
}

export const allViews = (custom: CustomFood[]) => [...FOOD_DB.map((f) => f.id), ...custom.map((c) => c.id)].map((id) => servingView(id, custom)!)

/** Sum of a list of meal items. `missing` lists foods that no longer exist; `fibreComplete` is false if any lacks fibre data. */
export function totals(items: MealItem[], custom: CustomFood[] = []) {
  const out = { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0, fibreComplete: true, missing: [] as string[] }
  for (const item of items) {
    const v = servingView(item.foodId, custom)
    if (!v) { out.missing.push(item.foodId); continue }
    const n = scale(v, Number.isFinite(item.servings) && item.servings > 0 ? item.servings : 0)
    out.kcal += n.kcal; out.protein += n.protein; out.carbs += n.carbs; out.fat += n.fat
    if (n.fibre === undefined) out.fibreComplete = false
    else out.fibre += n.fibre
  }
  return out
}

export const DIET_ALLOWS: Record<Diet, DietClass[]> = {
  any: ['vegan', 'vegetarian', 'egg', 'nonveg'],
  eggetarian: ['vegan', 'vegetarian', 'egg'],
  vegetarian: ['vegan', 'vegetarian'],
  jain: ['vegan', 'vegetarian'],
  vegan: ['vegan'],
}

/**
 * Why a food breaks a HARD rule (diet or allergy), or null if it doesn't.
 * Unknown allergen information counts as unsafe for anyone with an allergy.
 */
export function restrictionReason(id: string, diet: Diet, prefs: Pick<NutritionPrefs, 'allergies' | 'otherAllergy'>, custom: CustomFood[] = []): string | null {
  const food = foodById(id)
  const mine = food ? undefined : custom.find((x) => x.id === id)
  if (!food && !mine) return 'No information about this food.'
  const cls = (food ?? mine)!.diet
  if (!DIET_ALLOWS[diet].includes(cls)) return `Not ${diet === 'any' ? 'allowed' : diet}.`
  if (diet === 'jain' && !food?.jain) return food ? 'Usually contains ingredients avoided in a Jain diet.' : 'Can’t confirm this is Jain-friendly.'
  const other = prefs.otherAllergy.trim().toLowerCase()
  const hasAllergy = prefs.allergies.length > 0 || !!other
  if (mine && mine.allergens === null && hasAllergy) return 'Its allergens are unknown.'
  const clash = ((food ?? mine)!.allergens ?? []).find((a) => prefs.allergies.includes(a))
  if (clash) return `Contains or may contain ${ALLERGEN_LABELS[clash].toLowerCase()}.`
  if (other) {
    const words = [(food ?? mine)!.name, ...Object.keys(food?.recipe ?? {}).map((k) => ingredientById(k)?.name ?? k)].join(' ').toLowerCase()
    const terms = other.split(/[,;]/).map((t) => t.trim().replace(/s$/, '')).filter((t) => t.length > 2)
    const hit = terms.find((t) => words.includes(t))
    if (hit) return `Matches your allergy “${hit}”.`
  }
  return null
}

/** Soft rules for generated plans: dislikes, cooking time and where the user eats. */
export function preferenceReason(food: FoodItem, prefs: NutritionPrefs): string | null {
  if (prefs.dislikes.includes(food.id)) return 'You dislike it.'
  const served = prefs.eating === 'hostel' && food.mess
  if (prefs.eating === 'hostel' && !food.mess && food.cooking === 'full') return 'Not usual in a hostel.'
  if (!served && prefs.cooking === 'none' && food.cooking !== 'none') return 'Needs cooking.'
  if (!served && prefs.cooking === 'minimal' && food.cooking === 'full') return 'Needs full cooking.'
  return null
}

export function searchFoods(query: string, custom: CustomFood[]) {
  const q = query.trim().toLowerCase()
  return allViews(custom).filter((v) => !q || v.name.toLowerCase().includes(q) || foodById(v.id)?.category.includes(q))
}
