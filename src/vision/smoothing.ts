import type { Landmark } from './geometry'

/**
 * Time-based exponential smoothing of positions. Visibility is not smoothed, so
 * occlusion is noticed immediately. A gap in time starts afresh.
 */
export function createSmoother(timeConstantMs = 60, maxGapMs = 400) {
  let previous: Landmark[] | null = null
  let lastT = 0
  return {
    next(landmarks: Landmark[], t: number): Landmark[] {
      const dt = t - lastT
      lastT = t
      if (!previous || dt <= 0 || dt > maxGapMs) return (previous = landmarks)
      const a = 1 - Math.exp(-dt / timeConstantMs)
      previous = landmarks.map((p, i) => {
        const q = previous![i] ?? p
        return { x: q.x + (p.x - q.x) * a, y: q.y + (p.y - q.y) * a, visibility: p.visibility }
      })
      return previous
    },
    reset() { previous = null },
  }
}
