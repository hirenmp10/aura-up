// Original 2D side-view mannequin for exercise demonstration PROTOTYPES. Pure functions, no rendering.
// Units are metres, x forward (the way the mannequin faces), y up, floor at y = 0.
// Nothing here is a reviewed demonstration: every clip made from it goes through the qualified technique review
// in scripts/media.mjs before it could ever be shown in the app.

/** Segment lengths for a 1.75 m adult, rounded from common anthropometric proportions (prototype values). */
export const BODY = { heel: 0.06, toe: 0.17, ankleHeight: 0.07, shin: 0.43, thigh: 0.45, torso: 0.52, neck: 0.1, head: 0.11, upperArm: 0.3, forearm: 0.28 }

const rad = (deg) => (deg * Math.PI) / 180
const add = (p, len, angleFromVertical) => ({ x: p.x + len * Math.sin(rad(angleFromVertical)), y: p.y + len * Math.cos(rad(angleFromVertical)) })
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * Two-link inverse kinematics: the middle joint for a limb from `root` to `end`. `bend` (+1 or -1) picks the side
 * the joint points to. Returns null when the end is out of reach, so an impossible pose is caught, never drawn.
 */
export function middleJoint(root, end, a, b, bend) {
  const d = dist(root, end)
  if (d > a + b + 1e-9 || d < Math.abs(a - b) - 1e-9) return null
  const along = (a * a - b * b + d * d) / (2 * d)
  const h = Math.sqrt(Math.max(0, a * a - along * along))
  const ux = (end.x - root.x) / d, uy = (end.y - root.y) / d
  const mx = root.x + along * ux, my = root.y + along * uy
  return { x: mx - bend * h * uy, y: my + bend * h * ux }
}

/** Interior angle at `b` (degrees) between b→a and b→c: 180 is straight. */
export function jointAngle(a, b, c) {
  const v1 = { x: a.x - b.x, y: a.y - b.y }, v2 = { x: c.x - b.x, y: c.y - b.y }
  const cos = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y))
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI
}

/** Standing poses: the foot is flat and fixed; angles are segment leans from vertical (+ forward). */
export function standingPose({ shin, thigh, torso, upperArm, forearm, head = 0 }, B = BODY) {
  const ankle = { x: 0, y: B.ankleHeight }
  const knee = add(ankle, B.shin, shin)
  const hip = add(knee, B.thigh, -thigh)
  const shoulder = add(hip, B.torso, torso)
  const elbow = add(shoulder, B.upperArm, 180 - upperArm)
  const hand = add(elbow, B.forearm, 180 - forearm)
  const neck = add(shoulder, B.neck, torso + head)
  const crown = add(neck, B.head, torso + head)
  return { kind: 'standing', heel: { x: -B.heel, y: 0 }, toe: { x: B.toe, y: 0 }, ankle, knee, hip, shoulder, elbow, hand, neck, crown }
}

/** Push-up family: toes and hands fixed on the floor, the body a straight line at `body` degrees above the floor. */
export function pushupPose({ body, hip = 0, head = 0, handX }, B = BODY) {
  const toe = { x: 0, y: 0 }
  const up = (deg) => 90 - deg // a line at `deg` above the floor, as a lean from vertical
  const ankle = add(toe, B.toe + B.ankleHeight * 0.3, up(body))
  const knee = add(ankle, B.shin, up(body))
  const hipJ = add(knee, B.thigh, up(body))
  const shoulder = add(hipJ, B.torso, up(body + hip))
  const hand = { x: handX, y: 0.02 }
  // The elbow points back towards the feet.
  const elbow = middleJoint(shoulder, hand, B.upperArm, B.forearm, -1)
  const neck = add(shoulder, B.neck, up(body + hip + head))
  const crown = add(neck, B.head, up(body + hip + head))
  return { kind: 'prone', toe, ankle, knee, hip: hipJ, shoulder, elbow, hand, neck, crown }
}

/** Forearm plank: toes and forearms on the floor; `body` is the hip line above the floor. */
export function plankPose({ body, hip = 0 }, B = BODY) {
  const p = pushupPose({ body, hip, handX: 0 }, B)
  const elbow = { x: p.shoulder.x, y: 0.04 }
  const hand = { x: elbow.x + B.forearm, y: 0.04 }
  return { ...p, elbow, hand }
}

/** Glute bridge: lying on the back, shoulders and feet fixed; the hips rise to `lift` metres. */
export function bridgePose({ lift }, B = BODY) {
  const shoulder = { x: 0, y: 0.09 }
  // Feet placed so the knees are near 90° at the top of the bridge.
  const ankle = { x: 1.05, y: B.ankleHeight }
  const hipX = Math.sqrt(Math.max(0, B.torso ** 2 - (lift + 0.09 - shoulder.y) ** 2))
  const hip = { x: hipX, y: lift + 0.09 }
  // The knee points up.
  const knee = middleJoint(hip, ankle, B.thigh, B.shin, 1)
  const neck = { x: -B.neck, y: 0.1 }
  const crown = { x: -B.neck - B.head, y: 0.11 }
  const elbow = { x: B.upperArm, y: 0.04 }
  const hand = { x: B.upperArm + B.forearm, y: 0.03 }
  return { kind: 'supine', heel: { x: ankle.x - B.heel, y: 0 }, toe: { x: ankle.x + B.toe, y: 0 }, ankle, knee, hip, shoulder, elbow, hand, neck, crown }
}

/** Approximate centre of mass along x for a standing pose (segment-mass fractions, prototype values). */
export function centreOfMassX(p) {
  const mid = (a, b) => (a.x + b.x) / 2
  const parts = [
    [0.03, mid(p.heel, p.toe)], [0.09, mid(p.ankle, p.knee)], [0.2, mid(p.knee, p.hip)],
    [0.5, mid(p.hip, p.shoulder)], [0.08, mid(p.neck, p.crown)], [0.06, mid(p.shoulder, p.elbow)], [0.04, mid(p.elbow, p.hand)],
  ]
  return parts.reduce((s, [m, x]) => s + m * x, 0) / parts.reduce((s, [m]) => s + m, 0)
}

const ease = (t) => 0.5 - Math.cos(Math.PI * t) / 2
const lerp = (a, b, t) => a + (b - a) * t

/** The pose parameters at time t (seconds) for a clip of keyframes [{ at, ...params }], looping. */
export function paramsAt(keyframes, t) {
  const total = keyframes.at(-1).at
  const time = ((t % total) + total) % total
  const i = keyframes.findIndex((k, n) => n < keyframes.length - 1 && time >= k.at && time <= keyframes[n + 1].at)
  const a = keyframes[Math.max(0, i)], b = keyframes[Math.max(0, i) + 1] ?? a
  const f = b.at === a.at ? 0 : ease((time - a.at) / (b.at - a.at))
  const out = {}
  for (const key of Object.keys(a)) if (key !== 'at' && key !== 'label') out[key] = typeof a[key] === 'number' ? lerp(a[key], b[key], f) : a[key]
  return { ...out, label: f < 0.5 ? a.label : b.label }
}
