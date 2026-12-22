import { describe, expect, it } from 'vitest'
import { FOOD_DB } from '../src/data/foodDb'
import { allViews } from '../src/nutrition/foods'
import { mismatches, provenanceLabel, provenanceOf, REFERENCES, shownKcal, SOURCES, type Reference } from '../src/nutrition/provenance'
import * as provenance from '../src/nutrition/provenance'

const bread = FOOD_DB.find((f) => f.estimate === 'typical')!
const curry = FOOD_DB.find((f) => f.estimate === 'recipe')!

describe('nutrition provenance', () => {
  it('gives every catalogue food a status, confidence, preparation and serving basis', () => {
    for (const food of FOOD_DB) {
      const p = provenanceOf(food)
      expect(p.serving, food.id).toBe('per 100 g')
      expect(p.preparation.length, food.id).toBeGreaterThan(5)
      expect(['low', 'medium', 'high']).toContain(p.confidence)
    }
  })

  it('matches only the two transcribed source records', () => {
    expect(REFERENCES.map(r => r.foodId)).toEqual(['banana','rice-dry'])
    for (const f of FOOD_DB) expect(provenanceOf(f).status).toBe(['banana','rice-dry'].includes(f.id) ? 'source_matched' : 'unverified')
    expect(provenanceOf(curry).confidence).toBe('low')
    expect(provenanceOf(bread).confidence).toBe('medium')
  })

  it('every reference entry cites a known source and matches the app within tolerance', () => {
    for (const r of REFERENCES) {
      const food = FOOD_DB.find((f) => f.id === r.foodId)
      expect(food, r.foodId).toBeDefined()
      expect(Object.keys(SOURCES)).toContain(r.source)
      expect(r.reference && r.enteredBy && r.enteredOn).toBeTruthy()
      expect(mismatches(food!.per100, r.per100), r.foodId).toEqual([])
    }
  })

  it('never shows an unverified value as exact', () => {
    expect(shownKcal(287, { status: 'unverified' })).toBe('~290')
    expect(shownKcal(42, { status: 'unverified' })).toBe('~40')
    expect(shownKcal(287, { status: 'reviewed' })).toBe('287')
    expect(shownKcal(287, null)).toBe('287') // the user's own entry
    for (const v of allViews([])) if(v.provenance?.status === "unverified") expect(shownKcal(v.kcal, v.provenance)).toMatch(/^~/)
    expect(provenanceLabel(provenanceOf(curry))).toBe('Unverified estimate, depends on recipe')
  })

  it('upgrades a food only for a matching, cited entry, and needs a second person to call it reviewed', () => {
    const entry: Reference = { foodId: bread.id, source: 'ifct2017', reference: 'TEST01', preparation: 'Raw', per100: { ...bread.per100 }, enteredBy: 'A', enteredOn: '2026-12-21' }
    const check = (entries: Reference[]) => {
      const original = REFERENCES.splice(0, REFERENCES.length, ...entries)
      try { return provenance.provenanceOf(bread) } finally { REFERENCES.splice(0, REFERENCES.length, ...original) }
    }
    expect(check([entry])).toMatchObject({ status: 'source_matched', source: 'ifct2017', reference: 'TEST01', confidence: 'medium' })
    expect(check([{ ...entry, reviewedBy: 'B', reviewedOn: '2026-12-22' }])).toMatchObject({ status: 'reviewed', confidence: 'high' })
    expect(check([{ ...entry, reviewedBy: 'A', reviewedOn: '2026-12-22' }]).status).toBe('source_matched')
    expect(check([{ ...entry, per100: { ...bread.per100, kcal: bread.per100.kcal * 1.3 + 20 } }]).status).toBe('unverified')
    expect(check([{ ...entry, reference: '' }]).status).toBe('unverified')
    expect(check([{ ...entry, source: 'blog' as never }]).status).toBe('unverified')
  })

  it('compares each nutrient with its own tolerance', () => {
    expect(mismatches({ kcal: 100, protein: 10, carbs: 20, fat: 5 }, { kcal: 108, protein: 10.9, carbs: 21.5, fat: 5.9 })).toEqual([])
    expect(mismatches({ kcal: 100, protein: 10, carbs: 20, fat: 5 }, { kcal: 120, protein: 12, carbs: 20, fat: 5 })).toEqual(['kcal', 'protein'])
    expect(mismatches({ kcal: 100, protein: 10, carbs: 20, fat: 5 }, { kcal: 100, protein: 10, carbs: 20, fat: 5, fibre: 3 })).toEqual(['fibre'])
  })
})
