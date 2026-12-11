/** Pose landmark types and joint geometry. Coordinates are 0–1 image space, y pointing down. */
export interface Landmark { x: number; y: number; z?: number; visibility?: number }

export interface PoseFrame {
  /** milliseconds, increasing */
  t: number
  /** 33 MediaPipe landmarks, or null when no person was found */
  landmarks: Landmark[] | null
  /** video width / height, so angles are right in portrait and landscape */
  aspect: number
}

export type Joint = 'shoulder' | 'elbow' | 'wrist' | 'hip' | 'knee' | 'ankle'
export type Side = 'left' | 'right'

/** MediaPipe Pose landmark indices. */
export const INDEX: Record<Side, Record<Joint, number>> = {
  left: { shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27 },
  right: { shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28 },
}

export interface Point { x: number; y: number }
export type Limb = Record<Joint, Point>

/** One side's joints with x scaled by the aspect ratio, so both axes use the same unit. */
export function limb(landmarks: Landmark[], side: Side, aspect: number): Limb {
  return Object.fromEntries(
    Object.entries(INDEX[side]).map(([joint, i]) => [joint, { x: (landmarks[i]?.x ?? 0) * aspect, y: landmarks[i]?.y ?? 0 }]),
  ) as Limb
}

/** Angle at b between a and c, 0–180 degrees. */
export function angle(a: Point, b: Point, c: Point) {
  const d = Math.abs((Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x)) * (180 / Math.PI))
  return d > 180 ? 360 - d : d
}

/** How far the line from `base` to `top` leans from straight up: 0 upright, 90 horizontal, 180 hanging down. */
export const lean = (top: Point, base: Point) => Math.atan2(Math.abs(top.x - base.x), base.y - top.y) * (180 / Math.PI)

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
