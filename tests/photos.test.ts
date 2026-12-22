import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { POOLS, PHOTOS, backdropFor, pick } from '../src/data/images'

describe('photos', () => {
  it('bundles every photo, small enough for phones, each listed in the notices with its source', () => {
    const notices = readFileSync(new URL('../THIRD_PARTY_NOTICES.md', import.meta.url), 'utf8')
    for (const [name, path] of Object.entries(PHOTOS)) {
      const file = new URL(`../public${path}`, import.meta.url)
      expect(existsSync(file), name).toBe(true)
      expect(readFileSync(file).length, name).toBeLessThan(160_000)
      expect(notices, name).toContain(path)
    }
    expect(Object.keys(PHOTOS).length).toBeGreaterThanOrEqual(25)
    const used = new Set(Object.values(POOLS).flat())
    for (const p of used) expect(PHOTOS[p]).toBeTruthy()
    // every bundled photo is shown somewhere, and nothing unused is shipped
    expect(Object.keys(PHOTOS).filter((n) => !used.has(n as keyof typeof PHOTOS))).toEqual([])
  })

  it('ships no photo file that the app does not list', () => {
    const files = readdirSync(new URL('../public/photos', import.meta.url)).filter((f) => f.endsWith('.jpg'))
    expect(files.map((f) => `/photos/${f}`).sort()).toEqual(Object.values(PHOTOS).sort())
  })

  it('shows the same photo all day and a different one on other days', () => {
    const d = new Date(2026, 11, 21, 9)
    expect(pick('food', d)).toBe(pick('food', new Date(2026, 11, 21, 22)))
    const rotation = new Set(Array.from({ length: POOLS.food.length }, (_, i) => pick('food', new Date(2026, 11, 21 + i, 12))))
    expect(rotation.size).toBe(POOLS.food.length)
  })

  it('gives each tab its own background and Training one that follows the time of day', () => {
    const d = (h: number) => new Date(2026, 11, 21, h)
    expect(POOLS.food).toContain(backdropFor('/nutrition', d(12)))
    expect(POOLS.coach).toContain(backdropFor('/coach', d(12)))
    expect(POOLS.morning).toContain(backdropFor('/', d(7)))
    expect(POOLS.evening).toContain(backdropFor('/', d(20)))
    expect(POOLS.abs).toContain(backdropFor('/focus/abs/beginner', d(12)))
  })
})

it('keeps the workout grid, challenge, programme cards and backdrop distinct', () => {
  for (let day = 1; day <= 365; day++) for (const hour of [8, 14, 21]) {
    const date = new Date(2027, 0, day, hour)
    const names = ['today','abs','chest','arms','legs','shoulders-back','full-body','challenge','fat-burn','face','combo'].map(k => pick(k, date))
    names.push(backdropFor('/workouts', date))
    expect(new Set(names).size).toBe(names.length)
  }
})

import { FLOWS, MEDITATIONS } from '../src/data/calm'
it('uses distinct calm and meal imagery within each tab',()=>{
  const rows = [...FLOWS,...MEDITATIONS].map(m=>m.photo)
  expect(new Set(rows).size).toBe(rows.length)
  for (const p of POOLS.calm) expect(rows).not.toContain(p)
  for (const pool of ['calm','food']) expect(pick(pool)).not.toEqual(pick(pool,new Date(),1))
})
