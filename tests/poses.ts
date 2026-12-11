/**
 * SYNTHETIC stick-figure landmarks for tests only. They check the counting logic,
 * not how accurately a real person is detected.
 */
import { INDEX, type Joint, type Landmark, type PoseFrame, type Side } from '../src/vision/geometry'
import type { Tracker } from '../src/vision/tracker'

type XY = [number, number]
type Body = Record<Joint, XY>

const rad = (d: number) => (d * Math.PI) / 180
/** point at `length` from `p`, `deg` clockwise from straight up */
const at = (p: XY, deg: number, length: number): XY => [p[0] + Math.sin(rad(deg)) * length, p[1] - Math.cos(rad(deg)) * length]

function pose(left: Body, right: Body, visible: (side: Side, joint: Joint) => number): Landmark[] {
  const list: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 }))
  for (const [side, body] of [['left', left], ['right', right]] as const) {
    for (const joint of Object.keys(body) as Joint[]) {
      list[INDEX[side][joint]] = { x: body[joint][0], y: body[joint][1], visibility: visible(side, joint) }
    }
  }
  return list
}

/** Side-on: both sides nearly overlap, the far one a little less visible. */
const sideOn = (b: Body) => pose(b, Object.fromEntries(Object.entries(b).map(([k, [x, y]]) => [k, [x + 0.02, y]])) as Body, (s) => (s === 'left' ? 0.95 : 0.8))

export function squatPose(knee: number) {
  const ankle: XY = [0.5, 0.9]
  const kneeAt: XY = [0.5, 0.7]
  // thigh swings back from vertical as the knee closes
  const hip = at(kneeAt, -(180 - knee), 0.2)
  const shoulder = at(hip, (180 - knee) * 0.3, 0.25)
  return sideOn({ shoulder, elbow: at(shoulder, 180, 0.12), wrist: at(shoulder, 180, 0.24), hip, knee: kneeAt, ankle })
}

export function curlPose(elbowAngle: number) {
  const shoulder: XY = [0.5, 0.3]
  const elbow: XY = [0.5, 0.45]
  return sideOn({ shoulder, elbow, wrist: at(elbow, elbowAngle, 0.14), hip: [0.5, 0.58], knee: [0.5, 0.75], ankle: [0.5, 0.92] })
}

/** `sag` drops the hips below the shoulder–knee line */
export function pushupPose(elbowAngle: number, sag = 0) {
  const wrist: XY = [0.3, 0.8]
  // isosceles arm: upper arm and forearm 0.13 long
  const reach = 2 * 0.13 * Math.sin(rad(elbowAngle / 2))
  const shoulder: XY = [0.3, 0.8 - reach]
  const elbow: XY = [0.3 + 0.13 * Math.cos(rad(elbowAngle / 2)), 0.8 - reach / 2]
  const ankle: XY = [0.85, 0.8]
  const lerp = (f: number): XY => [shoulder[0] + (ankle[0] - shoulder[0]) * f, shoulder[1] + (ankle[1] - shoulder[1]) * f]
  const hip = lerp(0.45)
  return sideOn({ shoulder, elbow, wrist, hip: [hip[0], hip[1] + sag], knee: lerp(0.72), ankle })
}

export function plankPose(sag = 0) {
  return sideOn({ shoulder: [0.3, 0.65], elbow: [0.3, 0.8], wrist: [0.18, 0.8], hip: [0.55, 0.7 + sag], knee: [0.7, 0.73], ankle: [0.85, 0.76] })
}

/** Front-on standing figure. `raise` is the arm angle from hanging, `spread` moves the feet apart. */
export function frontPose({ raise = 10, elbow = 170, spread = 0.05 }: { raise?: number; elbow?: number; spread?: number } = {}) {
  const side = (dir: 1 | -1): Body => {
    const shoulder: XY = [0.5 + dir * 0.09, 0.3]
    const upper = dir * (180 - raise)
    const elbowAt = at(shoulder, upper, 0.13)
    return {
      shoulder, elbow: elbowAt, wrist: at(elbowAt, upper - dir * (180 - elbow), 0.13),
      hip: [0.5 + dir * 0.06, 0.55], knee: [0.5 + dir * (0.06 + spread / 2), 0.72], ankle: [0.5 + dir * (0.05 + spread), 0.9],
    }
  }
  return pose(side(1), side(-1), () => 0.95)
}

/** Mirrors the picture: x flips and the left/right labels swap, as with a front camera. */
export function mirrored(landmarks: Landmark[]) {
  const out = landmarks.map((p) => ({ ...p, x: 1 - p.x }))
  for (const joint of Object.keys(INDEX.left) as Joint[]) {
    const [l, r] = [INDEX.left[joint], INDEX.right[joint]]
    ;[out[l], out[r]] = [out[r], out[l]]
  }
  return out
}

/** Feeds frames at 25 fps and remembers the clock. */
export function player(tracker: Tracker, aspect = 1) {
  let t = 0
  const frame = (landmarks: PoseFrame['landmarks']) => tracker.update({ t: (t += 40), landmarks, aspect })
  return {
    hold(landmarks: PoseFrame['landmarks'], ms: number) {
      let state = tracker.state
      for (let i = 0; i < ms / 40; i++) state = frame(landmarks)
      return state
    },
    /** moves smoothly between two values of a pose parameter */
    move(make: (v: number) => Landmark[], from: number, to: number, ms = 600) {
      const n = Math.ceil(ms / 40)
      let state = tracker.state
      for (let i = 1; i <= n; i++) state = frame(make(from + ((to - from) * i) / n))
      return state
    },
    skip(ms: number) { t += ms },
  }
}
