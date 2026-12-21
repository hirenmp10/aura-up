/**
 * Reads "I had 2 idli and sambar for breakfast" into catalogue foods. Rule based; the user confirms.
 * It never guesses: anything it can't match to a catalogue food is handed back as `unknown`.
 */
import { FOOD_DB } from '../data/foodDb'
import type { Meal } from '../types'
import type { FoodItem, MealItem } from './types'

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5, '½': 0.5, '¼': 0.25, '¾': 0.75 }
const FILLER = new Set(['bowl', 'bowls', 'cup', 'cups', 'glass', 'glasses', 'plate', 'plates', 'piece', 'pieces', 'of', 'some', 'serving', 'servings', 'the', 'my', 'with', 'katori', 'katoris', 'katoro', 'small', 'big', 'large', 'medium', 'full', 'homemade', 'home', 'made'])
/**
 * Everyday Indian and Hinglish names for foods that ARE in the catalogue. Only exact
 * equivalents belong here; a different dish (e.g. "omelette") must stay unrecognised.
 */
const ALIASES: Record<string, string> = {
  chapati: 'roti', chapathi: 'roti', chappati: 'roti', phulka: 'roti', fulka: 'roti', rotis: 'roti',
  dahi: 'curd', yogurt: 'curd', yoghurt: 'curd', thayir: 'curd', mosaru: 'curd',
  chaas: 'buttermilk', chhaas: 'buttermilk', chaach: 'buttermilk', majjige: 'buttermilk', mor: 'buttermilk', moru: 'buttermilk',
  tea: 'chai', chay: 'chai',
  anda: 'egg', ande: 'egg', mutta: 'egg', motte: 'egg',
  chawal: 'rice', chaval: 'rice', annam: 'rice', saadam: 'rice', sadam: 'rice', anna: 'rice',
  daal: 'dal', dhal: 'dal', paruppu: 'dal', pappu: 'dal', bele: 'dal',
  chhole: 'chole', chholey: 'chole', choley: 'chole', channa: 'chole',
  rajmah: 'rajma', dosai: 'dosa', dose: 'dosa', iddli: 'idli', idly: 'idli', idlis: 'idli',
  makhane: 'makhana', kela: 'banana', seb: 'apple', amrood: 'guava', papita: 'papaya', moongphali: 'peanut', badam: 'almond',
  dudh: 'milk', doodh: 'milk', paal: 'milk', haalu: 'milk',
}
const singular = (w: string) => w.replace(/(?<=[a-z]{3})s$/, '')
const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter(Boolean).map(singular)
const alias = (w: string) => ALIASES[w] ?? ALIASES[`${w}s`] ?? w

/**
 * The catalogue food whose name contains all of the words. Ties go, in order, to: a plain dish over a
 * restriction variant ("…, no onion") unless the user said "no"; the fewest extra words in the dish name
 * (before any comma, ignoring brackets); a name starting with the first word; the shortest name.
 */
function match(query: string[]) {
  if (!query.length) return null
  const saidNo = query.includes('no') || query.includes('without')
  const q = query.filter((w) => w !== 'no' && w !== 'without')
  if (!q.length) return null
  return FOOD_DB.map((f) => {
    const name = words(f.name)
    const head = words(f.name.split(',')[0].replace(/\(.*?\)/g, ''))
    return { f, name, variant: /,\s*no\b/i.test(f.name) && !saidNo, extra: head.filter((w) => !q.includes(w)).length }
  })
    .filter(({ name }) => q.every((w) => name.includes(w)))
    .sort((a, b) => Number(a.variant) - Number(b.variant) || a.extra - b.extra || Number(b.name[0] === q[0]) - Number(a.name[0] === q[0]) || a.name.length - b.name.length)[0]?.f ?? null
}

/** "2 idli" means two idli, not two servings of "3 idli". */
function toServings(food: FoodItem, amount: number | undefined) {
  if (amount === undefined) return 1
  const count = Number(food.portions[0].label.match(/^(\d+)\s+(?!g\b|ml\b)/)?.[1] ?? 1)
  return clamp(amount / count)
}
const clamp = (n: number) => Math.min(10, Math.max(0.25, Math.round(n * 100) / 100))
const LIQUID = new Set(['drink', 'dairy'])

/** "150 g", "150g", "250 ml", "1/2", "1.5" at the start of a part. */
function readAmount(tokens: string[]): { amount?: number; unit?: 'g' | 'ml'; used: number } {
  const [a = '', b = ''] = tokens
  const fused = a.match(/^(\d+(?:\.\d+)?)(g|gm|gms|grams?|ml)$/)
  if (fused) return { amount: Number(fused[1]), unit: fused[2] === 'ml' ? 'ml' : 'g', used: 1 }
  const frac = a.match(/^(\d+)\/(\d+)$/)
  const n = frac ? Number(frac[1]) / Number(frac[2]) : /^\d+(\.\d+)?$/.test(a) ? Number(a) : NUMBERS[a]
  if (n === undefined || !Number.isFinite(n)) return { used: 0 }
  if (/^(g|gm|gms|grams?)$/.test(b)) return { amount: n, unit: 'g', used: 2 }
  if (b === 'ml') return { amount: n, unit: 'ml', used: 2 }
  return { amount: n, used: 1 }
}

export const isFoodLog = (text: string) => /^\s*(i (just )?(ate|had|drank|have eaten)|log\b|add to (my )?(food )?log)/i.test(text)

export interface ParsedFoodLog {
  meal: Meal
  items: MealItem[]
  unknown: string[]
  /** Assumptions made while reading, to show alongside the confirmation. */
  notes: string[]
}

export function parseFoodLog(text: string): ParsedFoodLog {
  const meal: Meal = /breakfast/i.test(text) ? 'Breakfast' : /dinner/i.test(text) ? 'Dinner' : /snack/i.test(text) ? 'Snack' : /lunch/i.test(text) ? 'Lunch' : 'Snack'
  const body = text
    .replace(/^\s*(i (just )?(ate|had|drank|have eaten)|log|add to (my )?(food )?log)\s*/i, '')
    .replace(/\b(for|at|in) (breakfast|lunch|dinner|(a |my )?snack|the (morning|evening))\b/gi, '')
    .replace(/\b(today|this morning|this evening|tonight|just now)\b/gi, '')
  const items: MealItem[] = []
  const unknown: string[] = []
  const notes: string[] = []
  for (const part of body.split(/,|\band\b|\bwith\b(?!\s+no\b)|\+|&/i).map((p) => p.trim()).filter(Boolean)) {
    const tokens = part.toLowerCase().replace(/[.!?]+$/, '').split(/\s+/)
    const { amount, unit, used } = readAmount(tokens)
    const rest = words(tokens.slice(used).join(' ')).filter((w) => !FILLER.has(w) && !FILLER.has(`${w}s`) && !(w in NUMBERS)).map(alias)
    const food = match(rest)
    if (!food) { if (rest.length) unknown.push(part); continue }
    if (unit && amount !== undefined) {
      if (unit === 'ml' && !LIQUID.has(food.category)) { unknown.push(part); notes.push(`“${part}”: millilitres only work for drinks and milk. Give grams or a count instead.`); continue }
      if (amount <= 0 || amount > 2000) { unknown.push(part); continue }
      const base = food.portions[0]
      items.push({ foodId: food.id, servings: clamp(amount / base.grams) })
      notes.push(unit === 'ml'
        ? `${amount} ml of ${food.name.toLowerCase()} counted as about ${amount} g (${base.label} is ${base.grams} g).`
        : `${amount} g of ${food.name.toLowerCase()} is ${clamp(amount / base.grams)} × ${base.label} (${base.grams} g).`)
    } else {
      items.push({ foodId: food.id, servings: toServings(food, amount) })
    }
  }
  return { meal, items: items.slice(0, 10), unknown, notes }
}
