/**
 * Turns what a photo model saw into numbers the app can stand behind. The model only names foods and guesses
 * grams; every calorie and macro here comes from the app's own food table (src/data/foodDb.ts), so a photo
 * estimate is exactly as good as the table and the portion guess, and is always shown as an estimate the person
 * checks and corrects before logging. Names the table doesn't know stay unmatched instead of being guessed.
 */
import { KITCHEN } from './kitchen'
import { FOOD_DB, foodById } from '../data/foodDb'
import { INGREDIENTS, STAPLES } from '../data/ingredients'
import { TEMPLATES, type Template } from '../data/mealTemplates'
import { nutrientsFor, restrictionReason, totals } from './foods'
import { ingredientsInText, type PlanContext } from './planner'
import type { FoodItem, Nutrients } from './types'

/** Words a model or a person might use, mapped to a catalogue food. Longer phrases are tried first. */
const FOOD_ALIASES: Record<string, string[]> = {
  rice: ['rice', 'white rice', 'steamed rice', 'plain rice', 'chawal'], 'brown-rice': ['brown rice'],
  roti: ['roti', 'chapati', 'chapatti', 'phulka', 'flatbread'], paratha: ['paratha', 'aloo paratha', 'parantha'],
  dal: ['dal', 'daal', 'dhal', 'lentils', 'lentil curry', 'dal tadka'], sambar: ['sambar', 'sambhar'], rasam: ['rasam'],
  rajma: ['rajma', 'kidney beans', 'kidney bean curry'], chole: ['chole', 'chana masala', 'chickpea curry'], 'chana-boiled': ['boiled chickpeas', 'chickpeas'],
  idli: ['idli', 'idly'], 'plain-dosa': ['dosa', 'plain dosa'], dosa: ['masala dosa'], upma: ['upma'], poha: ['poha'], khichdi: ['khichdi', 'khichri'],
  'curd-rice': ['curd rice', 'yogurt rice'], 'lemon-rice': ['lemon rice'], 'veg-pulao': ['pulao', 'pulav', 'vegetable rice', 'fried rice'],
  biryani: ['biryani', 'chicken biryani'], paneer: ['paneer bhurji'], palak: ['palak paneer', 'saag paneer'], 'paneer-raw': ['paneer', 'cottage cheese'],
  tofu: ['tofu'], soya: ['soya chunks', 'soy chunks', 'soya curry'], egg: ['egg', 'eggs', 'boiled egg', 'boiled eggs'],
  'egg-bhurji': ['omelette', 'omelet', 'scrambled eggs', 'egg bhurji', 'fried egg'], 'chicken-breast': ['chicken breast', 'grilled chicken', 'chicken', 'chicken pieces'],
  chicken: ['tandoori chicken', 'chicken tikka', 'roast chicken'], 'chicken-curry': ['chicken curry', 'butter chicken', 'chicken masala'],
  fish: ['fish', 'fish curry', 'fried fish'], milk: ['milk', 'glass of milk'], curd: ['curd', 'yogurt', 'yoghurt', 'dahi', 'raita'],
  buttermilk: ['buttermilk', 'chaas'], lassi: ['lassi'], chai: ['chai', 'tea', 'masala tea'], sabzi: ['sabzi', 'mixed vegetables', 'vegetable curry', 'vegetables', 'curry'],
  poriyal: ['beans', 'poriyal', 'green beans'], 'aloo-sabzi': ['potato', 'potatoes', 'aloo', 'aloo sabzi', 'potato curry'],
  salad: ['salad', 'cucumber salad', 'kachumber'], tomato: ['tomato', 'tomatoes', 'cherry tomatoes'], cucumber: ['cucumber', 'cucumbers'], 'spinach-raw': ['spinach'], banana: ['banana'], apple: ['apple'], orange: ['orange'],
  guava: ['guava'], papaya: ['papaya'], peanuts: ['peanuts', 'groundnuts'], almonds: ['almonds'], makhana: ['makhana', 'fox nuts'], chana: ['roasted chana'],
  samosa: ['samosa'], vada: ['vada', 'medu vada'], biscuit: ['biscuit', 'biscuits', 'cookie', 'cookies'], bread: ['bread', 'toast', 'slice of bread'],
  oats: ['oats', 'oatmeal', 'porridge'], 'ragi-mudde': ['ragi mudde', 'ragi ball'], 'ragi-porridge': ['ragi porridge', 'ragi malt'],
  sprouts: ['sprouts', 'sprout chaat'], khakhra: ['khakhra'],
  avocado: ['avocado', 'avocados', 'guacamole'], quinoa: ['quinoa'], pasta: ['pasta', 'spaghetti', 'penne', 'macaroni', 'fusilli'],
  noodles: ['noodles', 'egg noodles', 'hakka noodles', 'chow mein', 'ramen'], carrot: ['carrot', 'carrots', 'baby carrots'],
  lettuce: ['lettuce', 'mixed greens', 'salad greens', 'leafy greens', 'greens', 'arugula', 'rocket', 'romaine', 'mixed salad', 'green salad'],
  broccoli: ['broccoli'], 'sweet-potato': ['sweet potato', 'sweet potatoes', 'yam'], mushroom: ['mushroom', 'mushrooms'],
  capsicum: ['bell pepper', 'bell peppers', 'capsicum', 'red pepper', 'green pepper', 'yellow pepper', 'peppers'],
  corn: ['corn', 'sweet corn', 'corn kernels', 'corn on the cob'], peas: ['peas', 'green peas'], cauliflower: ['cauliflower', 'gobi'],
  cabbage: ['cabbage', 'coleslaw'], onion: ['onion', 'onions', 'red onion'], beetroot: ['beetroot', 'beet', 'beets'],
  'black-beans': ['black beans'], hummus: ['hummus', 'houmous'], salmon: ['salmon', 'salmon fillet'], tuna: ['tuna'],
  shrimp: ['shrimp', 'prawn', 'prawns'], beef: ['beef', 'ground beef', 'minced beef', 'beef mince', 'mince'],
  cheese: ['cheese', 'cheddar', 'cheese slice'], feta: ['feta', 'feta cheese'], 'greek-yogurt': ['greek yogurt', 'greek yoghurt', 'hung curd'],
  butter: ['butter'], 'olive-oil': ['olive oil', 'dressing'], grapes: ['grapes', 'grape'], mango: ['mango', 'mangoes'],
  strawberry: ['strawberry', 'strawberries'], blueberry: ['blueberry', 'blueberries', 'berries'], watermelon: ['watermelon'],
  pineapple: ['pineapple'], pomegranate: ['pomegranate', 'pomegranate seeds'], kiwi: ['kiwi', 'kiwi fruit'], pear: ['pear', 'pears'],
  dates: ['dates', 'date', 'khajur'], walnuts: ['walnuts', 'walnut'], cashews: ['cashews', 'cashew', 'kaju'],
  'peanut-butter': ['peanut butter'], fries: ['french fries', 'fries', 'chips'], pizza: ['pizza', 'pizza slice'],
}

/** Words that describe how a food is served rather than which food it is. */
const DESCRIBERS = new Set(['cooked', 'grilled', 'roasted', 'steamed', 'boiled', 'fresh', 'sliced', 'chopped', 'diced', 'raw', 'baked',
  'plain', 'sauteed', 'pan', 'seared', 'shredded', 'whole', 'half', 'piece', 'pieces', 'slice', 'slices', 'of', 'some', 'a', 'small', 'large', 'medium', 'side', 'bowl', 'cup'])

const PHRASES = Object.entries(FOOD_ALIASES).flatMap(([id, words]) => words.map((w) => [w, id] as const)).sort((a, b) => b[0].length - a[0].length)
const norm = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim()

/** The catalogue food a name most likely means, or null when the table has nothing close. */
export function matchFood(name: string): FoodItem | null {
  const s = norm(name)
  if (!s) return null
  const plain = s.split(' ').filter((w) => !DESCRIBERS.has(w)).join(' ')
  // Also try each word without a plural ending, so "beets" or "mushroom slices" still find the food.
  const singular = plain.split(' ').map((w) => w.replace(/(oes|ies|s)$/, (m) => (m === 'ies' ? 'y' : m === 'oes' ? 'o' : ''))).join(' ')
  for (const text of [s, plain, singular]) {
    if (!text) continue
    for (const [phrase, id] of PHRASES) if (new RegExp(`(^| )${phrase}( |$)`).test(text)) return foodById(id) ?? null
    const hit = FOOD_DB.find((f) => norm(f.name) === text) ?? FOOD_DB.find((f) => norm(f.name).split(' ').includes(text))
    if (hit) return hit
  }
  return null
}

export interface PhotoLine {
  /** what the model called it */
  seen: string
  food: FoodItem | null
  grams: number
  confidence: 'low' | 'medium' | 'high'
  nutrients: Nutrients | null
}

const clampGrams = (g: number) => (Number.isFinite(g) ? Math.min(2000, Math.max(1, Math.round(g))) : 100)

export function photoLines(items: { name: string; grams?: number; confidence: PhotoLine['confidence'] }[]): PhotoLine[] {
  return items.map((it) => {
    const food = matchFood(it.name)
    const grams = clampGrams(it.grams ?? food?.portions[0].grams ?? 100)
    return { seen: it.name, food, grams, confidence: it.confidence, nutrients: food ? nutrientsFor(food, grams) : null }
  })
}

/** Changes one line's food or grams and works its numbers out again from the table. */
export function editLine(line: PhotoLine, patch: { foodId?: string; grams?: number }): PhotoLine {
  const food = patch.foodId !== undefined ? foodById(patch.foodId) ?? null : line.food
  const grams = patch.grams !== undefined ? clampGrams(patch.grams) : line.grams
  return { ...line, food, grams, nutrients: food ? nutrientsFor(food, grams) : null }
}

export function photoTotal(lines: PhotoLine[]): Nutrients {
  const out = { kcal: 0, protein: 0, carbs: 0, fat: 0 }
  for (const l of lines) if (l.nutrients) for (const k of ['kcal', 'protein', 'carbs', 'fat'] as const) out[k] += l.nutrients[k]
  return { kcal: Math.round(out.kcal), protein: Math.round(out.protein * 10) / 10, carbs: Math.round(out.carbs * 10) / 10, fat: Math.round(out.fat * 10) / 10 }
}

// ---------- cooking with what you have ----------

/** Ingredient ids named in text or by a photo model ("eggs, onion, 2 tomatoes"). Unknown words are returned too. */
export function pantryFrom(names: string[]): { have: string[]; unknown: string[] } {
  const have = new Set<string>()
  const unknown: string[] = []
  for (const raw of names) {
    const name = norm(raw)
    if (!name) continue
    const found = ingredientsInText(name)
    const direct = INGREDIENTS.filter((i) => norm(i.name) === name || i.id === name).map((i) => i.id)
    const alias = PHRASES.find(([word])=>word===name)?.[1]
    const ids = direct.length ? direct : alias && INGREDIENTS.some(i=>i.id===alias) ? [alias] : found.filter(id => id !== 'onion-tomato')
    if (/\bonions?\b/.test(name)) ids.push('onion')
    if (ids.length) ids.forEach((id) => have.add(id))
    else unknown.push(raw.trim().slice(0, 40))
  }
  if (have.has('onion') && have.has('tomato')) have.add('onion-tomato')
  return { have: [...have], unknown }
}

export const splitList = (text: string) => text.split(/[,\n;]|\band\b/).map((s) => s.trim()).filter(Boolean).slice(0, 40)

export interface Recipe {
  template: Template
  /** ingredients the recipe uses that the person has (staples not counted) */
  using: string[]
  /** ingredients still needed */
  missing: string[]
  nutrients: Nutrients
}

/**
 * Meals from the app's recipe list ranked by how much of them the person already has: everything first, then
 * those missing one or two ingredients. Diet and allergies are hard rules, as in the planner. Nutrition comes
 * from the food table for the template's standard serving.
 */
export function cookSuggestions(have: string[], ctx: Pick<PlanContext, 'diet' | 'prefs' | 'custom'>, limit = 8): Recipe[] {
  const mine = new Set(have)
  const staples = new Set(STAPLES)
  const out: Recipe[] = []
  for (const template of [...TEMPLATES, ...KITCHEN]) {
    if (template.items.some(i => ctx.prefs.dislikes.includes(i.foodId))) continue
    if (template.items.some((i) => restrictionReason(i.foodId, ctx.diet, ctx.prefs, ctx.custom))) continue
    const needs = [...new Set(template.items.flatMap((i) => Object.keys(foodById(i.foodId)?.recipe ?? {})))].filter((x) => !staples.has(x))
    if (!needs.length) continue
    const using = needs.filter((x) => mine.has(x))
    const missing = needs.filter((x) => !mine.has(x))
    if (!using.length || missing.length > 2) continue
    const t = totals(template.items, ctx.custom)
    out.push({ template, using, missing, nutrients: { kcal: Math.round(t.kcal), protein: Math.round(t.protein * 10) / 10, carbs: Math.round(t.carbs * 10) / 10, fat: Math.round(t.fat * 10) / 10 } })
  }
  return out.sort((a, b) => a.missing.length - b.missing.length || b.using.length - a.using.length).slice(0, limit)
}
