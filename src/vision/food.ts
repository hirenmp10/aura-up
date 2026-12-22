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
