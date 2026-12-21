import { describe, expect, it } from 'vitest'
import { BODY_BACK, BODY_FRONT } from '../src/data/bodyMap'
import { exerciseById } from '../src/data/exercises'
import { combineProgram, COMBO_ID, programById, programDay, programKey, parseProgramKey } from '../src/data/programs'

const measureOf = (id: string) => exerciseById(id).measure

describe('anatomical body chart', () => {
  it('has a valid viewBox and only closed path data on each side', () => {
    for (const view of [BODY_FRONT, BODY_BACK]) {
      expect(view.viewBox.split(' ').map(Number).every((n) => Number.isFinite(n))).toBe(true)
      for (const part of view.parts) for (const d of part.d) expect(d).toMatch(/^M[\d.\s-]/)
    }
  })

  it('splits the back into lats and the smaller upper-back muscles, and draws the body around them', () => {
    const groups = BODY_BACK.parts.map((p) => p.group)
    expect(groups).toContain('lats')
    expect(groups).toContain('upper_back')
    expect(BODY_FRONT.parts.some((p) => p.kind === 'body')).toBe(true)
  })
})

describe('combined 30-day plan', () => {
  it('runs every chosen programme in one session, each exercise once, cardio first and face last', () => {
    const combo = combineProgram(['face', 'abs', 'fat-burn'])
    expect(combo.id).toBe(COMBO_ID)
    expect(combo.tagline).toBe('Fat Burn + Abs + Face & Neck')
    const day = programDay(combo, 'beginner', 1, measureOf)
    const ids = day.items.map((i) => i.exerciseId)
    expect(new Set(ids).size).toBe(ids.length)
    const first = programById('fat-burn')!.workouts.beginner[0][0][0]
    const lastFace = programById('face')!.workouts.beginner[0].at(-1)![0]
    expect(ids[0]).toBe(first)
    expect(ids.at(-1)).toBe(lastFace)
    expect(day.items.every((i) => i.sets === 1)).toBe(true)
  })

  it('rests every 4th day with a body programme, every 7th with face alone, and ignores unknown parts', () => {
    expect(programDay(combineProgram(['arms', 'face']), 'beginner', 4, measureOf).rest).toBe(true)
    expect(programDay(combineProgram(['face']), 'beginner', 4, measureOf).rest).toBe(false)
    expect(programDay(combineProgram(['face']), 'beginner', 7, measureOf).rest).toBe(true)
    expect(combineProgram(['nonsense']).tagline).toBe('Fat Burn')
  })

  it('saves progress under its own plan key', () => {
    expect(parseProgramKey(programKey(COMBO_ID, 'advanced', 12))).toEqual({ id: COMBO_ID, level: 'advanced', day: 12 })
  })
})

describe('meal photo matching', () => {
  it('gives the foods of a typical bowl photo numbers from the food table', async () => {
    const { photoLines, matchFood } = await import('../src/nutrition/photo')
    const lines = photoLines([
      { name: 'grilled chicken', grams: 100, confidence: 'high' }, { name: 'avocado', grams: 50, confidence: 'high' },
      { name: 'mixed greens', grams: 40, confidence: 'medium' }, { name: 'cooked quinoa', grams: 80, confidence: 'medium' },
      { name: 'carrots', grams: 30, confidence: 'medium' },
    ])
    expect(lines.map((l) => l.food?.id)).toEqual(['chicken-breast', 'avocado', 'lettuce', 'quinoa', 'carrot'])
    expect(lines.every((l) => (l.nutrients?.kcal ?? 0) > 0)).toBe(true)
    expect(Math.round(lines[1].nutrients!.kcal)).toBe(80) // 50 g avocado at 160 kcal per 100 g
    expect(matchFood('beets')?.id).toBe('beetroot')
    expect(matchFood('chicken')?.id).toBe('chicken-breast')
    expect(matchFood('butter chicken')?.id).toBe('chicken-curry')
    expect(matchFood('a rock')).toBeNull()
  })
})
