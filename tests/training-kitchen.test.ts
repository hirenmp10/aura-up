import { expect, it, vi } from 'vitest'
import { mapSets, trainingOverlay } from '../src/engine/muscleMap'
import { FOOD_LABELS, foodBoxes } from '../src/vision/food'
import { pantryFrom, photoLines, photoTotal, cookSuggestions } from '../src/nutrition/photo'
import { DEFAULT_NUTRITION } from '../src/nutrition/types'
import { KITCHEN, kitchenSteps } from '../src/nutrition/kitchen'
import { recognisePhoto } from '../src/services/vision'
import { api } from '../src/services/cloudflareGateway'

vi.mock('../src/services/cloudflareGateway', () => ({ api: vi.fn(), CLOUDFLARE: true }))

it('isolates logged plank sets from leg day, unfinished sets and demo data', () => {
  const set = { done: true, reps: 20, weight: 0 }
  const log = { date: '2026-12-22', id: 'workout', name: 'Training', durationMin: 3, exercises: [
    { exerciseId: 'plank', sets: [set, {...set, done: false}] },
    { exerciseId: 'squat', sets: [set] },
  ] }
  const rows = mapSets([log,{...log,demo:true},{...log,date:'2026-12-15'},{...log,date:'2026-12-23'}], log.date)
  expect(rows).toHaveLength(2)
  const overlay = trainingOverlay(rows.filter(r=>r.exercise==='plank'))
  expect(overlay.main.get('abs')).toBe(1)
  expect(overlay.intensity.quads).toBe(0)
  expect(overlay.colors.shoulders).toBeTruthy()
  expect(trainingOverlay(rows).colors.abs).toBeUndefined()
})

it('keeps calorie estimates and ingredients consistent across all local labels', () => {
  const detections = FOOD_LABELS.map(categoryName => ({
    categories: [{ categoryName, score: 0.7, index: 0, displayName: '' }], keypoints: [],
    boundingBox: { originX: 30, originY: 20, width: 90, height: 60, angle: 0 },
  }))
  const boxes = foodBoxes(detections, 300, 200)
  expect(boxes).toHaveLength(6)
  for(const box of boxes) {
    expect(box.x).toBe(0.1)
    expect(photoTotal(photoLines([box])).kcal).toBe(box.kcal)
    expect(pantryFrom([box.name]).have).toContain(box.name)
  }
  detections[0].categories[0].score = 0.12
  expect(foodBoxes(detections, 300, 200)).toHaveLength(5)
})

it('gives steps for pantry dishes and respects dislikes and allergies', () => {
  for(const meal of KITCHEN) expect(kitchenSteps(meal).length).toBeGreaterThan(1)
  const recipes = cookSuggestions(['apple','banana','curd'], {diet:'any', custom:[], prefs:{...DEFAULT_NUTRITION, allergies:['milk'], dislikes:['apple']}})
  expect(recipes.length).toBeGreaterThan(0)
  expect(recipes.flatMap(r=>r.template.items.map(i=>i.foodId))).not.toContain('curd')
  expect(recipes.flatMap(r=>r.template.items.map(i=>i.foodId))).not.toContain('apple')
})

it('does not transmit a photo without current consent', async () => {
  vi.mocked(api).mockResolvedValue({ok:true,status:200,body:{consent:{current:2,latest:{version:1,granted:true}}}})
  expect(await recognisePhoto('meal','test')).toMatchObject({ok:false,code:'no_consent'})
  expect(api).toHaveBeenCalledTimes(1)
  expect(vi.mocked(api).mock.calls[0][0]).toBe('/api/me')
})
