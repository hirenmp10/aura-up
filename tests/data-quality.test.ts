/** Internal consistency of the built-in data. Passing does NOT mean the nutrient values are verified. */
import { describe, expect, it } from 'vitest'
import { EXERCISES } from '../src/data/exercises'
import { FOOD_DB, foodById } from '../src/data/foodDb'
import { INGREDIENTS, ingredientById } from '../src/data/ingredients'
import { TEMPLATES } from '../src/data/mealTemplates'
import type { Allergen, DietClass } from '../src/nutrition/types'

const duplicates = (values: string[]) => values.filter((v, i) => values.indexOf(v) !== i)
const CONTAINS: Record<string, Allergen> = {
  milk: 'milk', curd: 'milk', paneer: 'milk', egg: 'egg', fish: 'fish', peanut: 'peanut', almond: 'tree_nut',
  soya: 'soy', tofu: 'soy', soymilk: 'soy', atta: 'gluten', rava: 'gluten', bread: 'gluten', oats: 'gluten',
  khakhra: 'gluten', biscuit: 'gluten', samosa: 'gluten',
}
const ANIMAL: Record<string, DietClass[]> = {
  milk: ['vegetarian', 'egg', 'nonveg'], curd: ['vegetarian', 'egg', 'nonveg'], paneer: ['vegetarian', 'egg', 'nonveg'],
  egg: ['egg', 'nonveg'], chicken: ['nonveg'], fish: ['nonveg'],
}

describe('food data', () => {
  it('has no duplicate foods, names or ingredients', () => {
    expect(duplicates(FOOD_DB.map((f) => f.id))).toEqual([])
    expect(duplicates(FOOD_DB.map((f) => f.name.toLowerCase()))).toEqual([])
    expect(duplicates(INGREDIENTS.map((i) => i.id))).toEqual([])
    expect(duplicates(TEMPLATES.map((t) => t.id))).toEqual([])
  })

  it('has physically possible values per 100 g', () => {
    for (const f of FOOD_DB) {
      const { kcal, protein, carbs, fat, fibre = 0 } = f.per100
      for (const v of [kcal, protein, carbs, fat, fibre]) expect(Number.isFinite(v) && v >= 0, f.id).toBe(true)
      expect(kcal, f.id).toBeLessThanOrEqual(900)
      expect(protein + carbs + fat, f.id).toBeLessThanOrEqual(100)
    }
  })

  it('has calories that agree with its protein, carbohydrate and fat', () => {
    const off = FOOD_DB.flatMap((f) => {
      const { kcal, protein, carbs, fat, fibre = 0 } = f.per100
      // Fibre yields less than other carbohydrate, so accept the range between counting it at 4 and at 0 kcal.
      const high = 4 * protein + 4 * carbs + 9 * fat
      const low = high - 4 * fibre
      const slack = Math.max(12, kcal * 0.12)
      return kcal < low - slack || kcal > high + slack ? [`${f.id}: listed ${kcal}, macros give ${Math.round(low)}–${Math.round(high)}`] : []
    })
    expect(off).toEqual([])
  })

  it('has named portions with a weight, and one consistent weight per piece', () => {
    for (const f of FOOD_DB) {
      expect(duplicates(f.portions.map((p) => p.label).filter((l) => l !== '100 g')), f.id).toEqual([])
      const each: number[] = []
      for (const p of f.portions) {
        expect(p.label.trim().length > 0 && p.grams > 0, f.id).toBe(true)
        const grams = p.label.match(/^(\d+) g$/)
        if (grams) expect(p.grams, `${f.id} ${p.label}`).toBe(Number(grams[1]))
        const pieces = p.label.match(/^(\d+) (?!g$|ml$|tbsp|\/)/)
        if (pieces) each.push(p.grams / Number(pieces[1]))
      }
      for (const w of each) expect(w, f.id).toBeCloseTo(each[0], 5)
    }
  })

  it('declares every allergen its ingredients imply', () => {
    const missing = FOOD_DB.flatMap((f) =>
      Object.keys(f.recipe).filter((i) => CONTAINS[i] && !f.allergens.includes(CONTAINS[i])).map((i) => `${f.id}: ${i} → ${CONTAINS[i]}`))
    expect(missing).toEqual([])
  })

  it('never calls an animal product vegan or vegetarian', () => {
    const wrong = FOOD_DB.flatMap((f) => Object.keys(f.recipe).filter((i) => ANIMAL[i] && !ANIMAL[i].includes(f.diet)).map((i) => `${f.id}: ${f.diet} with ${i}`))
    expect(wrong).toEqual([])
  })

  it('references only foods and ingredients that exist', () => {
    for (const f of FOOD_DB) for (const i of Object.keys(f.recipe)) expect(ingredientById(i), `${f.id} ${i}`).toBeDefined()
    for (const t of TEMPLATES) for (const i of t.items) expect(foodById(i.foodId), `${t.id} ${i.foodId}`).toBeDefined()
  })

  it('marks every value as an estimate', () => {
    for (const f of FOOD_DB) expect(['typical', 'recipe']).toContain(f.estimate)
  })
})

describe('exercise data', () => {
  it('has unique, complete entries', () => {
    expect(duplicates(EXERCISES.map((e) => e.id))).toEqual([])
    expect(duplicates(EXERCISES.map((e) => e.name.toLowerCase()))).toEqual([])
    for (const e of EXERCISES) {
      expect(e.cues.length, e.id).toBeGreaterThan(0)
      expect(['reps', 'sec', 'min'], e.id).toContain(e.measure)
      expect(e.pattern, e.id).toBeTruthy()
    }
  })
})
