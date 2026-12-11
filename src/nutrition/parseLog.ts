/** Reads "I had 2 idli and sambar for breakfast" into catalogue foods. Rule based; the user confirms. */
import { FOOD_DB } from '../data/foodDb'
import type { Meal } from '../types'
import type { FoodItem, MealItem } from './types'

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5 }
const FILLER = new Set(['bowl', 'bowls', 'cup', 'cups', 'glass', 'glasses', 'plate', 'plates', 'piece', 'pieces', 'of', 'some', 'serving', 'servings', 'the', 'my', 'with'])
const singular = (w: string) => w.replace(/(?<=[a-z]{3})s$/, '')
const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter(Boolean).map(singular)

/** The catalogue food whose name best matches all of the words, preferring the shortest name. */
function match(query: string[]) {
  if (!query.length) return null
  return FOOD_DB.map((f) => ({ f, name: words(f.name) }))
    .filter(({ name }) => query.every((q) => name.includes(q)))
    .sort((a, b) => Number(b.name[0] === query[0]) - Number(a.name[0] === query[0]) || a.name.length - b.name.length)[0]?.f ?? null
}

/** "2 idli" means two idli, not two servings of "3 idli". Weights and volumes aren't counts. */
function toServings(food: FoodItem, amount: number | undefined) {
  if (amount === undefined) return 1
  const count = Number(food.portions[0].label.match(/^(\d+)\s+(?!g\b|ml\b)/)?.[1] ?? 1)
  return Math.min(10, Math.max(0.25, Math.round((amount / count) * 100) / 100))
}

export const isFoodLog = (text: string) => /^\s*(i (just )?(ate|had|drank|have eaten)|log\b|add to (my )?(food )?log)/i.test(text)

export function parseFoodLog(text: string): { meal: Meal; items: MealItem[]; unknown: string[] } {
  const meal: Meal = /breakfast/i.test(text) ? 'Breakfast' : /dinner/i.test(text) ? 'Dinner' : /snack/i.test(text) ? 'Snack' : /lunch/i.test(text) ? 'Lunch' : 'Snack'
  const body = text
    .replace(/^\s*(i (just )?(ate|had|drank|have eaten)|log|add to (my )?(food )?log)\s*/i, '')
    .replace(/\b(for|at) (breakfast|lunch|dinner|(a )?snack)\b/gi, '')
    .replace(/\b(today|this morning|tonight)\b/gi, '')
  const items: MealItem[] = []
  const unknown: string[] = []
  for (const part of body.split(/,|\band\b|\bwith\b|\+/i).map((p) => p.trim()).filter(Boolean)) {
    const tokens = part.toLowerCase().replace(/[.!?]+$/, '').split(/\s+/)
    const first = tokens[0]
    const amount = /^\d+(\.\d+)?$/.test(first) ? Number(first) : NUMBERS[first]
    const rest = words((amount === undefined ? tokens : tokens.slice(1)).join(' ')).filter((w) => !FILLER.has(w) && !FILLER.has(`${w}s`) && !(w in NUMBERS))
    const food = match(rest)
    if (food) items.push({ foodId: food.id, servings: toServings(food, amount) })
    else if (rest.length) unknown.push(part)
  }
  return { meal, items: items.slice(0, 10), unknown }
}
