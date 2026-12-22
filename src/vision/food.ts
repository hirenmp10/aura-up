import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'
import type { Detection } from '@mediapipe/tasks-vision'
import { foodById } from '../data/foodDb'
import { blockTelemetry } from './privacy'

// Only labels with both an ingredient and an editable catalogue serving.
export const FOOD_LABELS = ['banana', 'apple', 'orange', 'broccoli', 'carrot', 'pizza']
export function foodBoxes(detections: Detection[], width: number, height: number) {
  if (!width || !height) return []
  return detections.flatMap(d => {
    const category = d.categories[0]
    const b = d.boundingBox
    if (!b || !category || category.score < 0.5 || !FOOD_LABELS.includes(category.categoryName)) return []
    const food = foodById(category.categoryName)!
    const { label, grams } = food.portions[0]
    return [{
      name: food.id, label, grams, confidence: 'low' as const,
      kcal: Math.round(food.per100.kcal * grams / 100),
      x: b.originX / width, y: b.originY / height, w: b.width / width, h: b.height / height,
    }]
  })
}
export type FoodBoxes = ReturnType<typeof foodBoxes>
export async function createFoodScanner() {
  blockTelemetry()
  const { ObjectDetector } = await import('@mediapipe/tasks-vision')
  const detector = await ObjectDetector.createFromOptions({ wasmLoaderPath, wasmBinaryPath }, {
    baseOptions: { modelAssetPath: import.meta.env.BASE_URL + 'models/efficientdet_lite0.tflite' },
    runningMode: 'IMAGE', categoryAllowlist: FOOD_LABELS, scoreThreshold: 0.5, maxResults: 6,
  })
  return {
    scan: (frame: HTMLCanvasElement) => foodBoxes(detector.detect(frame).detections, frame.width, frame.height),
    close: () => detector.close(),
  }
}

// Count only the current frame. Two overlapping boxes for one item don't add a serving.
export function groupFrame(boxes: FoodBoxes) {
  const unique: FoodBoxes = []
  for (const b of boxes) {
    if (unique.some(a => {
      if (a.name !== b.name) return false
      const area = Math.max(0, Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)) *
        Math.max(0, Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y))
      return area / (a.w*a.h+b.w*b.h-area) > 0.55
    })) continue
    unique.push(b)
  }
  return [...new Set(unique.map(b=>b.name))].map(name => {
    const items = unique.filter(b=>b.name===name)
    return {name, count:items.length, grams:items.reduce((sum,b)=>sum+b.grams,0), confidence:'low' as const}
  })
}
