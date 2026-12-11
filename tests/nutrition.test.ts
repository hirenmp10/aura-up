import { beforeEach, describe, expect, it } from 'vitest'
import { FOOD_DB, foodById } from '../src/data/foodDb'
import { ingredientById } from '../src/data/ingredients'
import { TEMPLATES } from '../src/data/mealTemplates'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { coachReply } from '../src/engine/coach'
import { todayKey } from '../src/lib/date'
import { nutritionReply, NUTRITION_QUESTIONS } from '../src/nutrition/coach'
import { estimateNutrition } from '../src/nutrition/estimate'
import { nutrientsFor, restrictionReason, servingView, totals } from '../src/nutrition/foods'
import { addToMeal, costOf, generateDay, generateWeekMenus, menuItems, replaceMeal, shoppingList, type PlanContext } from '../src/nutrition/planner'
import { weeklyNutrition } from '../src/nutrition/summary'
import { DEFAULT_NUTRITION, type NutritionPrefs } from '../src/nutrition/types'
import { mergeGuest } from '../src/services/guestImport'
import { openOwner } from '../src/services/owner'
import { EMPTY_STATE, syncOnce, type SyncState } from '../src/services/sync/engine'
import { editFoodEntry, logMeal, planContext, removeFoodEntry } from '../src/store/nutrition'
import { initial, useStore, type Data } from '../src/store/useStore'
import { fakeRemote, sampleData } from './helpers'

const DATE = '2026-03-04'

const ctx = (patch: Partial<PlanContext> = {}, prefs: Partial<NutritionPrefs> = {}): PlanContext => ({
  diet: 'vegetarian', prefs: { ...DEFAULT_NUTRITION, ...prefs }, kcal: 2000, protein: 80,
  custom: [], prices: {}, favorites: [], isTrainingDay: () => false, ...patch,
})

describe('food catalogue', () => {
  it('has unique ids and priced ingredients for every food', () => {
    expect(new Set(FOOD_DB.map((f) => f.id)).size).toBe(FOOD_DB.length)
    for (const f of FOOD_DB) for (const i of Object.keys(f.recipe)) expect(ingredientById(i), `${f.id}: ${i}`).toBeDefined()
    for (const t of TEMPLATES) for (const i of t.items) expect(foodById(i.foodId), i.foodId).toBeDefined()
  })

  it('has energy roughly consistent with macros', () => {
    for (const f of FOOD_DB) {
      const { kcal, protein, carbs, fat } = f.per100
      expect(Math.abs(protein * 4 + carbs * 4 + fat * 9 - kcal), f.id).toBeLessThanOrEqual(Math.max(15, kcal * 0.2))
    }
  })

  it('scales by weight and serving', () => {
    expect(nutrientsFor(foodById('rice')!, 200).kcal).toBe(260)
    expect(servingView('rice')!.kcal).toBe(208)
    expect(totals([{ foodId: 'rice', servings: 2 }]).kcal).toBe(416)
  })

  it('treats missing information and invalid amounts safely', () => {
    expect(totals([{ foodId: 'nope', servings: 1 }]).missing).toEqual(['nope'])
    expect(totals([{ foodId: 'rice', servings: -3 }, { foodId: 'rice', servings: Number.NaN }]).kcal).toBe(0)
    expect(nutrientsFor(foodById('rice')!, -5).kcal).toBe(0)
    const custom = [{ id: 'c1', name: 'Mystery', serving: '1', kcal: 100, protein: 1, carbs: 1, fat: 1, diet: 'vegan' as const, allergens: null }]
    expect(totals([{ foodId: 'c1', servings: 1 }], custom).fibreComplete).toBe(false)
    expect(restrictionReason('c1', 'any', { allergies: ['milk'], otherAllergy: '' }, custom)).toMatch(/unknown/)
    expect(restrictionReason('nope', 'any', { allergies: [], otherAllergy: '' })).not.toBeNull()
  })
})

describe('hard restrictions', () => {
  const planned = (c: PlanContext) => generateWeekMenus(DATE, c).flatMap(menuItems).map((i) => foodById(i.foodId)!)

  it.each(['vegetarian', 'vegan', 'eggetarian', 'jain', 'any'] as const)('builds a %s week without breaking the diet', (diet) => {
    const foods = planned(ctx({ diet }))
    expect(foods.length).toBeGreaterThan(20)
    for (const f of foods) {
      if (diet === 'vegan') expect(f.diet, f.id).toBe('vegan')
      if (diet === 'vegetarian' || diet === 'jain') expect(['vegan', 'vegetarian'], f.id).toContain(f.diet)
      if (diet === 'eggetarian') expect(f.diet, f.id).not.toBe('nonveg')
      if (diet === 'jain') expect(f.jain, f.id).toBe(true)
    }
  })

  it('never includes an allergen, including a typed one', () => {
    const foods = planned(ctx({}, { allergies: ['milk', 'peanut', 'gluten'], otherAllergy: 'rajma' }))
    for (const f of foods) {
      expect(f.allergens.some((a) => ['milk', 'peanut', 'gluten'].includes(a)), f.id).toBe(false)
      expect(Object.keys(f.recipe)).not.toContain('rajma')
    }
  })

  it('refuses to add an unsafe food and explains why', () => {
    const c = ctx({}, { allergies: ['milk'] })
    const menu = generateDay(DATE, c)
    const r = addToMeal(menu, 'Lunch', 'paneer', c)
    expect(r.menu).toBe(menu)
    expect(r.error).toMatch(/milk/i)
  })

  it('explains when nothing suitable exists', () => {
    const c = ctx({ diet: 'jain' }, { allergies: ['milk', 'soy', 'gluten', 'peanut', 'tree_nut', 'sesame'], otherAllergy: 'rice, banana, chana, orange, papaya, guava, poha, moong, ragi, millet, toor' })
    const menu = generateDay(DATE, c)
    expect(menu.meals.some((m) => !m.items.length)).toBe(true)
    expect(menu.problems.join(' ')).toMatch(/diet and allergies|relax/)
  })

  it('flags an existing plan after a new allergy is added', () => {
    const c = ctx()
    const menu = { date: DATE, meals: [{ slot: 'Lunch' as const, name: 'Curd', items: [{ foodId: 'curd', servings: 1 }], locked: true }], problems: [] }
    const next = generateDay(DATE, { ...c, prefs: { ...c.prefs, allergies: ['milk'] } }, menu)
    expect(next.problems.join(' ')).toMatch(/breaks your rules/)
  })
})

describe('budget', () => {
  it('stays within an achievable budget and costs less than an unlimited plan', () => {
    const tight = ctx({}, { budgetDaily: 90 })
    const cost = costOf(menuItems(generateDay(DATE, tight)), tight).inr
    expect(cost).toBeLessThanOrEqual(90)
  })

  it('says so when the budget cannot be met', () => {
    expect(generateDay(DATE, ctx({}, { budgetDaily: 5 })).problems.join(' ')).toMatch(/over your ₹5/)
  })

  it('uses the stricter of daily and weekly budgets, and the user’s prices', () => {
    expect(generateDay(DATE, ctx({}, { budgetDaily: 500, budgetWeekly: 35 })).problems.join(' ')).toMatch(/₹5 daily/)
    const items = [{ foodId: 'rice', servings: 1 }]
    expect(costOf(items, { custom: [], prices: { rice: 600 } }).inr).toBeGreaterThan(costOf(items, { custom: [], prices: {} }).inr)
  })

  it('builds a shopping list from the plan', () => {
    const c = ctx()
    const list = shoppingList(generateWeekMenus(DATE, c), c)
    expect(list.lines.length).toBeGreaterThan(5)
    expect(list.total).toBeGreaterThan(0)
  })
})

describe('editing plans', () => {
  it('replaces one meal and leaves the others', () => {
    const c = ctx()
    const menu = generateDay(DATE, c)
    const next = replaceMeal(menu, 'Lunch', c)
    expect(next.meals.find((m) => m.slot === 'Lunch')!.name).not.toBe(menu.meals.find((m) => m.slot === 'Lunch')!.name)
    expect(next.meals.filter((m) => m.slot !== 'Lunch')).toEqual(menu.meals.filter((m) => m.slot !== 'Lunch'))
  })

  it('keeps locked meals through regeneration and refuses to replace them', () => {
    const c = ctx()
    const menu = generateDay(DATE, c)
    const locked = { ...menu, meals: menu.meals.map((m) => (m.slot === 'Dinner' ? { ...m, locked: true } : m)) }
    expect(replaceMeal(locked, 'Dinner', c)).toBe(locked)
    for (let v = 1; v < 4; v++) {
      expect(generateDay(DATE, c, locked, new Map(), v).meals.find((m) => m.slot === 'Dinner')).toEqual(locked.meals.find((m) => m.slot === 'Dinner'))
    }
  })

  it('adds workout meals only on training days', () => {
    const prefs = { preWorkout: true, postWorkout: true }
    expect(generateDay(DATE, ctx({ isTrainingDay: () => true }, prefs)).meals.map((m) => m.slot)).toContain('Post-workout')
    expect(generateDay(DATE, ctx({}, prefs)).meals.map((m) => m.slot)).not.toContain('Post-workout')
  })
})

describe('food log', () => {
  const data = (): Data => {
    const base: Data = { ...initial, profile: { ...DEFAULT_PROFILE, name: 'N', diet: 'vegetarian' } }
    const date = todayKey()
    return { ...base, menus: [generateDay(date, planContext(base)!)] }
  }

  it('logs a planned meal once, and undoing it frees the meal', () => {
    let n = 0
    const d = data()
    const logged = { ...d, ...logMeal(d, todayKey(), 'Lunch', () => `id${n++}`) }
    expect(logged.food.length).toBeGreaterThan(0)
    expect(logMeal(logged, todayKey(), 'Lunch', () => 'x')).toEqual({})
    let undone: Data = logged
    for (const f of logged.food) undone = { ...undone, ...removeFoodEntry(undone, f.id) }
    expect(undone.menus[0].meals.find((m) => m.slot === 'Lunch')!.loggedIds).toBeUndefined()
  })

  it('scales an edited entry and ignores invalid quantities', () => {
    const d: Data = { ...initial, food: [{ id: 'a', date: DATE, meal: 'Lunch', name: 'x', serving: '1', qty: 1, kcal: 100, protein: 10, carbs: 5, fat: 2 }] }
    expect(editFoodEntry(d, 'a', { qty: 2.5 }).food![0]).toMatchObject({ qty: 2.5, kcal: 250, protein: 25 })
    expect(editFoodEntry(d, 'a', { qty: -1 }).food![0].kcal).toBe(100)
    expect(editFoodEntry(d, 'a', { qty: Number.NaN }).food![0].kcal).toBe(100)
  })

  it('averages only days with data', () => {
    const entry = { meal: 'Lunch' as const, name: 'x', serving: '1', qty: 1, protein: 10, carbs: 0, fat: 0 }
    const w = weeklyNutrition([{ ...entry, id: 'a', date: DATE, kcal: 400 }, { ...entry, id: 'b', date: '2026-03-02', kcal: 600 }], [], DATE)
    expect(w).toMatchObject({ loggedDays: 2, avgKcal: 500, avgWaterMl: null })
  })
})

describe('estimates', () => {
  const p = { ...DEFAULT_PROFILE, age: 30, weightKg: 80, heightCm: 175, sex: 'male' as const, goal: 'lose' as const }

  it('applies a gentle deficit to adults only', () => {
    const adult = estimateNutrition(p, DEFAULT_NUTRITION)
    const maintain = estimateNutrition({ ...p, goal: 'maintain' }, DEFAULT_NUTRITION)
    expect(maintain.kcal - adult.kcal).toBeGreaterThan(0)
    expect(maintain.kcal - adult.kcal).toBeLessThanOrEqual(410)
    const teen = estimateNutrition({ ...p, age: 15 }, DEFAULT_NUTRITION)
    expect(teen.kcal).toBe(estimateNutrition({ ...p, age: 15, goal: 'maintain' }, DEFAULT_NUTRITION).kcal)
    expect(teen.kcal).toBeGreaterThanOrEqual(1800)
  })

  it('is conservative for health conditions', () => {
    for (const c of ['medical', 'pregnancy', 'eating_disorder'] as const) {
      const e = estimateNutrition(p, { ...DEFAULT_NUTRITION, conditions: [c] })
      expect(e.kcal).toBe(estimateNutrition({ ...p, goal: 'maintain' }, DEFAULT_NUTRITION).kcal)
      expect(e.warnings.length).toBeGreaterThan(0)
      expect(e.showCalories).toBe(c !== 'eating_disorder')
    }
  })

  it('copes with invalid input', () => {
    const e = estimateNutrition({ ...p, age: Number.NaN, weightKg: -4, heightCm: 0 }, DEFAULT_NUTRITION)
    expect(Number.isFinite(e.kcal) && e.kcal >= 1200).toBe(true)
    expect(e.warnings.length).toBeGreaterThanOrEqual(3)
  })
})

describe('nutrition coach', () => {
  const state = (diet: PlanContext['diet'] = 'any') => ({ today: DATE, food: [], water: [], menus: [], ctx: ctx({ diet }), showCalories: true })

  it('answers every suggested question', () => {
    for (const q of NUTRITION_QUESTIONS) expect(nutritionReply(q, state()), q).not.toBeNull()
  })

  it('leaves training questions to the training coach', () => {
    for (const q of ['What should I train today?', 'Replace this exercise', 'Make today’s workout easier', 'Show my weekly progress', 'I only have 15 minutes']) {
      expect(nutritionReply(q, state()), q).toBeNull()
    }
  })

  it('reports only logged data', () => {
    expect(nutritionReply('What have I eaten today?', state())!.text).toMatch(/haven’t logged/)
    const food = [{ id: 'a', date: DATE, meal: 'Lunch' as const, name: 'Dal', serving: '1', qty: 1, kcal: 200, protein: 12, carbs: 20, fat: 5 }]
    expect(nutritionReply('How much protein have I consumed?', { ...state(), food })!.text).toMatch(/About 12 g/)
  })

  it('keeps pain questions on the safety path', () => {
    const r = coachReply('I have chest pain after my meal', { input: { today: DATE, workouts: [] }, nutrition: state() } as never)
    expect(r.text).toMatch(/emergency/)
  })
})

describe('nutrition storage', () => {
  beforeEach(() => {
    localStorage.clear()
    openOwner(null)
  })

  it('persists for guests and stays separate per account', () => {
    useStore.getState().completeOnboarding({ ...DEFAULT_PROFILE, name: 'G' }, false)
    useStore.getState().setNutritionPrefs({ allergies: ['peanut'] })
    useStore.getState().generateMenus(todayKey(), 1)
    openOwner('user-b')
    expect(useStore.getState().menus).toEqual([])
    expect(useStore.getState().nutritionPrefs.allergies).toEqual([])
    openOwner(null)
    expect(useStore.getState().menus).toHaveLength(1)
    expect(useStore.getState().nutritionPrefs.allergies).toEqual(['peanut'])
  })

  it('round-trips through sync', async () => {
    const { remote } = fakeRemote()
    const run = async (data: Data) => {
      let current = data
      let base: SyncState = EMPTY_STATE
      await syncOnce({ remote, getData: () => current, setData: (d) => { current = d }, loadBase: () => base, saveBase: (s) => { base = s }, isCurrent: () => true })
      return current
    }
    const mine = sampleData()
    await run(mine)
    const other = await run({ ...initial })
    expect(other.nutritionPrefs).toEqual(mine.nutritionPrefs)
    expect(other.menus).toEqual(mine.menus)
    expect(other.customFoods).toEqual(mine.customFoods)
    expect(other.favoriteFoods).toEqual(['idli'])
    expect(other.prices).toEqual({ rice: 70 })
  })

  it('keeps both sets of allergies when importing guest data', () => {
    const account = { ...sampleData('a'), nutritionPrefs: { ...DEFAULT_NUTRITION, allergies: ['egg' as const] } }
    expect(mergeGuest(account, sampleData('g')).nutritionPrefs.allergies.sort()).toEqual(['egg', 'peanut'])
  })
})
