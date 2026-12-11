/**
 * Deterministic meal planner. Diet and allergies are hard rules. Dislikes, cooking time,
 * hostel eating and budget are applied too; anything that can't be met is reported.
 */
import { foodById } from '../data/foodDb'
import { ingredientById, STAPLES } from '../data/ingredients'
import { TEMPLATES, type MealKind, type Template } from '../data/mealTemplates'
import { addDays } from '../lib/date'
import type { Diet } from '../types'
import { preferenceReason, restrictionReason, servingView, totals } from './foods'
import type { CustomFood, DayMenu, MealItem, NutritionPrefs, PlannedMeal, Slot } from './types'

export interface PlanContext {
  diet: Diet
  prefs: NutritionPrefs
  /** daily energy and protein to aim for */
  kcal: number
  protein: number
  custom: CustomFood[]
  /** user overrides, INR per kg by ingredient id */
  prices: Record<string, number>
  favorites: string[]
  isTrainingDay: (date: string) => boolean
}

// ---------- cost ----------

export const priceOf = (ingredient: string, prices: Record<string, number>) => {
  const mine = prices[ingredient]
  return Number.isFinite(mine) && mine >= 0 ? mine : (ingredientById(ingredient)?.price ?? 0)
}

/** Estimated INR for some food. `unpriced` is true if a custom food has no price. */
export function costOf(items: MealItem[], ctx: Pick<PlanContext, 'custom' | 'prices'>) {
  let inr = 0
  let unpriced = false
  for (const item of items) {
    const food = foodById(item.foodId)
    if (food) {
      const grams = food.portions[0].grams * item.servings
      for (const [ing, per100] of Object.entries(food.recipe)) inr += ((grams * per100) / 100 / 1000) * priceOf(ing, ctx.prices)
    } else {
      const price = ctx.custom.find((c) => c.id === item.foodId)?.price
      if (price === undefined) unpriced = true
      else inr += price * item.servings
    }
  }
  return { inr: Math.round(inr), unpriced }
}

export const dailyBudget = (p: NutritionPrefs) => {
  const options = [p.budgetDaily, p.budgetWeekly / 7].filter((x) => Number.isFinite(x) && x > 0)
  return options.length ? Math.round(Math.min(...options)) : 0
}

export const menuItems = (menu: DayMenu) => menu.meals.flatMap((m) => m.items)

// ---------- slots ----------

const KIND: Record<Slot, MealKind> = {
  Breakfast: 'breakfast', Lunch: 'main', Dinner: 'main', Snack: 'snack', 'Evening snack': 'snack', 'Pre-workout': 'pre', 'Post-workout': 'post',
}

/** Meals for a day with each one's share of the day's energy. */
export function slotsFor(prefs: NutritionPrefs, training: boolean): [Slot, number][] {
  const base: [Slot, number][] =
    prefs.mealsPerDay === 3 ? [['Breakfast', 0.3], ['Lunch', 0.4], ['Dinner', 0.3]]
    : prefs.mealsPerDay === 5 ? [['Breakfast', 0.22], ['Snack', 0.1], ['Lunch', 0.3], ['Evening snack', 0.1], ['Dinner', 0.28]]
    : [['Breakfast', 0.25], ['Lunch', 0.35], ['Snack', 0.12], ['Dinner', 0.28]]
  const extra: [Slot, number][] = []
  if (training && prefs.preWorkout) extra.push(['Pre-workout', 0.06])
  if (training && prefs.postWorkout) extra.push(['Post-workout', 0.1])
  const rest = 1 - extra.reduce((a, [, s]) => a + s, 0)
  return [...base.map(([s, v]) => [s, v * rest] as [Slot, number]), ...extra]
}

// ---------- choosing meals ----------

const isHardOk = (items: MealItem[], ctx: PlanContext) => items.every((i) => !restrictionReason(i.foodId, ctx.diet, ctx.prefs, ctx.custom))
const isSoftOk = (items: MealItem[], ctx: PlanContext) => items.every((i) => { const f = foodById(i.foodId); return !f || !preferenceReason(f, ctx.prefs) })

export const templatesFor = (slot: Slot, ctx: PlanContext) =>
  TEMPLATES.filter((t) => t.kinds.includes(KIND[slot]) && isHardOk(t.items, ctx) && isSoftOk(t.items, ctx))

/** Scales a template toward the energy target, in quarter servings, within sensible limits. */
export function portioned(t: Template, kcal: number): MealItem[] {
  const base = totals(t.items).kcal
  const factor = Math.min(1.75, Math.max(0.5, base ? kcal / base : 1))
  return t.items.map((i) => ({ foodId: i.foodId, servings: Math.max(0.25, Math.round(i.servings * factor * 4) / 4) }))
}

interface Candidate { meal: PlannedMeal; score: number; cost: number }

function candidates(slot: Slot, share: number, ctx: PlanContext, used: Map<string, number>): Candidate[] {
  const kcal = ctx.kcal * share
  const proteinTarget = ctx.protein * share
  const budget = dailyBudget(ctx.prefs) * share
  return templatesFor(slot, ctx)
    .map((t) => {
      const items = portioned(t, kcal)
      const n = totals(items)
      const cost = costOf(items, ctx).inr
      const score =
        Math.abs(n.kcal - kcal) / kcal +
        (Math.max(0, proteinTarget - n.protein) / Math.max(1, proteinTarget)) * 0.8 +
        (budget ? (Math.max(0, cost - budget) / budget) * 1.5 : 0) +
        (used.get(t.id) ?? 0) * 0.6 -
        (items.some((i) => ctx.favorites.includes(i.foodId)) ? 0.25 : 0)
      return { meal: { slot, name: t.name, items, locked: false }, score, cost }
    })
    .sort((a, b) => a.score - b.score || a.meal.name.localeCompare(b.meal.name))
}

/** Explains why nothing fits a slot. */
function whyEmpty(slot: Slot, ctx: PlanContext) {
  const all = TEMPLATES.filter((t) => t.kinds.includes(KIND[slot]))
  const safe = all.filter((t) => isHardOk(t.items, ctx))
  return safe.length
    ? `No ${slot.toLowerCase()} fits your cooking, hostel or dislike settings (${safe.length} would be safe if you relax them).`
    : `No ${slot.toLowerCase()} in the library fits your diet and allergies. Add a custom food and put it in this meal yourself.`
}

const keyOf = (items: MealItem[]) => items.map((i) => i.foodId).join('+')

function budgetProblem(menu: DayMenu, ctx: PlanContext) {
  const budget = dailyBudget(ctx.prefs)
  const cost = costOf(menuItems(menu), ctx).inr
  return budget && cost > budget ? `Estimated cost ₹${cost} is over your ₹${budget} daily budget. This is the closest I could get within your other rules.` : null
}

/** Re-derives the day's problems after any change. */
export function checkMenu(menu: DayMenu, ctx: PlanContext): DayMenu {
  const problems: string[] = []
  for (const meal of menu.meals) {
    if (!meal.items.length) problems.push(whyEmpty(meal.slot, ctx))
    for (const item of meal.items) {
      const reason = restrictionReason(item.foodId, ctx.diet, ctx.prefs, ctx.custom)
      if (reason) problems.push(`${meal.slot}: ${servingView(item.foodId, ctx.custom)?.name ?? 'A food'} breaks your rules. ${reason}`)
    }
  }
  const over = budgetProblem(menu, ctx)
  if (over) problems.push(over)
  const kcal = totals(menuItems(menu), ctx.custom).kcal
  if (menu.meals.some((m) => m.items.length) && kcal < ctx.kcal * 0.8) {
    problems.push(`This plan has about ${Math.round(kcal)} kcal, well under your ${ctx.kcal}. Add a portion or another food.`)
  }
  return { ...menu, problems }
}

/** Builds a day. Locked and already-eaten meals in `previous` are kept. */
export function generateDay(date: string, ctx: PlanContext, previous?: DayMenu, used = new Map<string, number>(), variant = 0): DayMenu {
  const slots = slotsFor(ctx.prefs, ctx.isTrainingDay(date))
  const keep = (m: PlannedMeal) => m.locked || !!m.loggedIds?.length
  const options = slots.map(([slot, share]) => ({ slot, list: [] as Candidate[], share }))
  const meals: PlannedMeal[] = options.map((o) => {
    const kept = previous?.meals.find((m) => m.slot === o.slot && keep(m))
    if (kept) return kept
    o.list = candidates(o.slot, o.share, ctx, used)
    // `variant` picks among the best few so "regenerate" gives something different.
    const pick = o.list[variant % Math.min(4, o.list.length || 1)]
    if (!pick) return { slot: o.slot, name: 'No suitable meal', items: [], locked: false }
    used.set(keyOf(pick.meal.items), (used.get(keyOf(pick.meal.items)) ?? 0) + 1)
    return pick.meal
  })
  // Locked meals from slots no longer planned are still honoured.
  for (const m of previous?.meals ?? []) if (keep(m) && !meals.some((x) => x.slot === m.slot)) meals.push(m)

  // Over budget: repeatedly swap in the cheaper option that saves the most.
  const budget = dailyBudget(ctx.prefs)
  while (budget && costOf(meals.flatMap((m) => m.items), ctx).inr > budget) {
    let best: { index: number; meal: PlannedMeal; saving: number } | null = null
    options.forEach((o, index) => {
      if (!o.list.length) return
      const current = costOf(meals[index].items, ctx).inr
      for (const c of o.list) {
        const saving = current - c.cost
        if (saving > 0 && c.score < 2.5 && (!best || saving > best.saving)) best = { index, meal: c.meal, saving }
      }
    })
    if (!best) break
    const chosen: { index: number; meal: PlannedMeal } = best
    meals[chosen.index] = chosen.meal
  }
  return checkMenu({ date, meals, problems: [] }, ctx)
}

export function generateWeekMenus(start: string, ctx: PlanContext, existing: DayMenu[] = [], variant = 0): DayMenu[] {
  const used = new Map<string, number>()
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i)
    // Fade earlier repeats so variety is preferred without exhausting the list.
    for (const [k, v] of used) used.set(k, v * 0.6)
    return generateDay(date, ctx, existing.find((m) => m.date === date), used, variant)
  })
}

/** Next different option for one meal. Returns the menu unchanged if there is none. */
export function replaceMeal(menu: DayMenu, slot: Slot, ctx: PlanContext, filter: (items: MealItem[]) => boolean = () => true): DayMenu {
  const meal = menu.meals.find((m) => m.slot === slot)
  if (!meal || meal.locked || meal.loggedIds?.length) return menu
  const share = slotsFor(ctx.prefs, ctx.isTrainingDay(menu.date)).find(([s]) => s === slot)?.[1] ?? 0.25
  const list = candidates(slot, share, ctx, new Map()).filter((c) => filter(c.meal.items))
  const at = list.findIndex((c) => c.meal.name === meal.name)
  const next = list.find((c, i) => i > at && c.meal.name !== meal.name) ?? list.find((c) => c.meal.name !== meal.name)
  return next ? checkMenu({ ...menu, meals: menu.meals.map((m) => (m.slot === slot ? next.meal : m)) }, ctx) : menu
}

/** Cheapest alternative that keeps at least 75% of the protein and energy. */
export function cheaperOption(meal: PlannedMeal, ctx: PlanContext): { meal: PlannedMeal; saving: number } | null {
  const now = costOf(meal.items, ctx).inr
  const n = totals(meal.items, ctx.custom)
  const best = templatesFor(meal.slot, ctx)
    .map((t) => ({ t, items: portioned(t, n.kcal) }))
    .filter(({ items }) => { const x = totals(items); return x.protein >= n.protein * 0.75 && x.kcal >= n.kcal * 0.75 })
    .map(({ t, items }) => ({ meal: { slot: meal.slot, name: t.name, items, locked: false }, saving: now - costOf(items, ctx).inr }))
    .sort((a, b) => b.saving - a.saving)[0]
  return best && best.saving >= 5 ? best : null
}

/** Changes a meal's portions. Servings stay between a quarter and ten. */
export function scaleMeal(menu: DayMenu, slot: Slot, foodId: string, servings: number, ctx: PlanContext): DayMenu {
  const s = Math.min(10, Math.max(0.25, Number.isFinite(servings) ? servings : 1))
  return checkMenu({ ...menu, meals: menu.meals.map((m) => (m.slot === slot ? { ...m, items: m.items.map((i) => (i.foodId === foodId ? { ...i, servings: s } : i)) } : m)) }, ctx)
}

/** Adds a food to a planned meal, refusing anything that breaks a hard rule. */
export function addToMeal(menu: DayMenu, slot: Slot, foodId: string, ctx: PlanContext): { menu: DayMenu; error: string | null } {
  const reason = restrictionReason(foodId, ctx.diet, ctx.prefs, ctx.custom)
  if (reason) return { menu, error: reason }
  const meals = menu.meals.map((m) => {
    if (m.slot !== slot || m.items.some((i) => i.foodId === foodId)) return m
    return { ...m, name: m.items.length ? m.name : (servingView(foodId, ctx.custom)?.name ?? m.name), items: [...m.items, { foodId, servings: 1 }] }
  })
  return { menu: checkMenu({ ...menu, meals }, ctx), error: null }
}

export function removeFromMeal(menu: DayMenu, slot: Slot, foodId: string, ctx: PlanContext) {
  return checkMenu({ ...menu, meals: menu.meals.map((m) => (m.slot === slot ? { ...m, items: m.items.filter((i) => i.foodId !== foodId) } : m)) }, ctx)
}

// ---------- shopping ----------

export interface ShoppingLine { id: string; name: string; grams: number; inr: number }

/** Ingredients needed for the given days, skipping meals already eaten. */
export function shoppingList(menus: DayMenu[], ctx: Pick<PlanContext, 'custom' | 'prices'>) {
  const grams = new Map<string, number>()
  const other = new Set<string>()
  for (const item of menus.flatMap((m) => m.meals.filter((x) => !x.loggedIds?.length).flatMap((x) => x.items))) {
    const food = foodById(item.foodId)
    if (!food) { other.add(ctx.custom.find((c) => c.id === item.foodId)?.name ?? 'Custom food'); continue }
    const eaten = food.portions[0].grams * item.servings
    for (const [ing, per100] of Object.entries(food.recipe)) grams.set(ing, (grams.get(ing) ?? 0) + (eaten * per100) / 100)
  }
  const lines: ShoppingLine[] = [...grams]
    .map(([id, g]) => ({ id, name: ingredientById(id)?.name ?? id, grams: Math.ceil(g / 10) * 10, inr: Math.round((g / 1000) * priceOf(id, ctx.prices)) }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return { lines, other: [...other], total: lines.reduce((a, l) => a + l.inr, 0) }
}

// ---------- cooking from what you have ----------

const ALIASES: Record<string, string[]> = {
  rice: ['rice'], atta: ['atta', 'wheat', 'flour'], ragi: ['ragi'], millet: ['millet'], oats: ['oat'], poha: ['poha'], rava: ['rava', 'sooji', 'semolina'],
  bread: ['bread'], urad: ['urad', 'batter'], toor: ['toor', 'tur', 'dal'], moong: ['moong', 'dal', 'sprout'], rajma: ['rajma', 'kidney'],
  chickpea: ['chickpea', 'chole', 'kabuli'], 'roasted-chana': ['chana'], soya: ['soya chunk', 'soy chunk', 'soya'], peanut: ['peanut', 'groundnut'],
  paneer: ['paneer'], tofu: ['tofu'], milk: ['milk'], curd: ['curd', 'dahi', 'yogurt', 'yoghurt'], egg: ['egg'], chicken: ['chicken'], fish: ['fish'],
  banana: ['banana'], apple: ['apple'], orange: ['orange'], guava: ['guava'], papaya: ['papaya'], vegetables: ['vegetable', 'veg', 'beans', 'carrot', 'cabbage'],
  greens: ['spinach', 'palak', 'greens'], potato: ['potato', 'aloo'], 'onion-tomato': ['onion', 'tomato'], tomato: ['tomato'], cucumber: ['cucumber'],
}

export function ingredientsInText(text: string) {
  const s = text.toLowerCase()
  return Object.entries(ALIASES).filter(([, words]) => words.some((w) => new RegExp(`\\b${w}(?:e?s)?\\b`).test(s))).map(([id]) => id)
}

/** Meals whose ingredients are all available (kitchen staples assumed) and that obey the hard rules. */
export function cookableWith(available: string[], ctx: PlanContext) {
  const have = new Set([...available, ...STAPLES])
  return TEMPLATES.filter((t) => isHardOk(t.items, ctx) && t.items.every((i) => Object.keys(foodById(i.foodId)!.recipe).every((x) => have.has(x))))
}
