// Keyframes for the prototype demonstrations, written from each exercise's own written guide in the app
// (src/data/exercisePoses.json and the exercise cues). Times are seconds; angles in degrees.
// Every clip is a PROTOTYPE until a qualified reviewer passes it with `npm run media -- review/approve`.
import { BODY, bridgePose, centreOfMassX, jointAngle, paramsAt, plankPose, pushupPose, standingPose } from './kinematics.mjs'

const STAND = { shin: 0, thigh: 0, torso: 0, upperArm: 0, forearm: 0, head: 0 }
// Thighs about parallel, heels down, chest up enough to keep the back braced; arms reach forward to balance.
const SQUAT_BOTTOM = { shin: 33, thigh: 84, torso: 38, upperArm: 88, forearm: 88, head: -20 }

const pushTopBody = 22.1
const shoulderReach = BODY.toe + BODY.ankleHeight * 0.3 + BODY.shin + BODY.thigh + BODY.torso
const handX = shoulderReach * Math.cos((pushTopBody * Math.PI) / 180) // hands under the shoulders at the top

/** The lift at which shoulders, hips and knees line up best (the top of a bridge), found by search. */
function bridgeTop() {
  let best = { lift: 0, angle: 0 }
  for (let lift = 0.05; lift <= 0.4; lift += 0.005) {
    const p = bridgePose({ lift })
    if (!p.knee) continue
    const angle = jointAngle(p.shoulder, p.hip, p.knee)
    if (angle > best.angle) best = { lift: +lift.toFixed(3), angle }
  }
  return best.lift
}

export const EXERCISES = {
  'bw-squat': {
    name: 'Bodyweight Squat', view: 'side', pose: standingPose,
    keyframes: [
      { at: 0, ...STAND, label: 'Stand tall, feet flat' },
      { at: 0.5, ...STAND, label: 'Stand tall, feet flat' },
      { at: 2.2, ...SQUAT_BOTTOM, label: 'Sit down between the hips' },
      { at: 2.6, ...SQUAT_BOTTOM, label: 'Thighs about level, heels down' },
      { at: 3.9, ...STAND, label: 'Drive up through the whole foot' },
      { at: 4.4, ...STAND, label: 'Stand tall, feet flat' },
    ],
  },
  pushup: {
    name: 'Push-Up', view: 'side', pose: pushupPose,
    keyframes: [
      { at: 0, body: pushTopBody, hip: 0, head: 0, handX, label: 'Straight line from head to heels' },
      { at: 0.5, body: pushTopBody, hip: 0, head: 0, handX, label: 'Hands under shoulders' },
      { at: 2.1, body: 6.2, hip: 0, head: 0, handX, label: 'Lower the chest, body stays straight' },
      { at: 2.4, body: 6.2, hip: 0, head: 0, handX, label: 'Chest just above the floor' },
      { at: 3.6, body: pushTopBody, hip: 0, head: 0, handX, label: 'Press the floor away' },
      { at: 4.1, body: pushTopBody, hip: 0, head: 0, handX, label: 'Straight line from head to heels' },
    ],
  },
  'glute-bridge': {
    name: 'Glute Bridge', view: 'side', pose: bridgePose,
    keyframes: [
      { at: 0, lift: 0, label: 'Lie on your back, feet flat' },
      { at: 0.5, lift: 0, label: 'Feet hip-width, knees bent' },
      { at: 1.9, lift: bridgeTop(), label: 'Squeeze the glutes, lift the hips' },
      { at: 2.9, lift: bridgeTop(), label: 'Shoulders, hips and knees in line' },
      { at: 4.2, lift: 0, label: 'Lower slowly' },
      { at: 4.7, lift: 0, label: 'Lie on your back, feet flat' },
    ],
  },
  plank: {
    name: 'Plank', view: 'side', pose: plankPose,
    keyframes: [
      { at: 0, body: 9, hip: 0, label: 'Elbows under shoulders' },
      { at: 2, body: 9, hip: 0, label: 'Brace: straight line, hips level' },
      { at: 4, body: 9, hip: 0, label: 'Breathe steadily and hold' },
    ],
  },
}

/** Geometric checks on every frame (30 fps). They catch an impossible or obviously wrong pose; they are not a review. */
export function checkExercise(id, fps = 30) {
  const ex = EXERCISES[id]
  const total = ex.keyframes.at(-1).at
  const problems = []
  const extremes = {}
  const note = (k, v) => { extremes[k] = { min: Math.min(extremes[k]?.min ?? Infinity, v), max: Math.max(extremes[k]?.max ?? -Infinity, v) } }
  for (let f = 0; f <= total * fps; f++) {
    const t = f / fps
    const p = ex.pose(paramsAt(ex.keyframes, t))
    for (const [joint, at] of Object.entries(p)) {
      if (joint === 'kind') continue
      if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.y)) { problems.push(`${t.toFixed(2)} s: ${joint} cannot be placed`); continue }
      if (at.y < -0.005) problems.push(`${t.toFixed(2)} s: ${joint} goes below the floor`)
    }
    if (problems.length) break
    if (p.kind === 'standing') {
      const com = centreOfMassX(p)
      note('centre of mass over the foot (m from ankle)', com)
      if (com < p.heel.x || com > p.toe.x) problems.push(`${t.toFixed(2)} s: balance point is outside the feet`)
      note('knee angle', jointAngle(p.ankle, p.knee, p.hip))
      note('hip angle', jointAngle(p.knee, p.hip, p.shoulder))
    }
    if (p.kind === 'prone') {
      const line = jointAngle(p.ankle, p.hip, p.shoulder)
      note('body line at the hips', line)
      if (line < 170) problems.push(`${t.toFixed(2)} s: hips sag or pike (${line.toFixed(0)}°)`)
      const elbow = jointAngle(p.shoulder, p.elbow, p.hand)
      note('elbow angle', elbow)
      if (id === 'pushup' && p.shoulder.y > 0.595 && elbow < 160) problems.push(`${t.toFixed(2)} s: arms not straight at the top (${elbow.toFixed(0)}°)`)
      note('shoulder height (m)', p.shoulder.y)
      if (p.shoulder.y < 0.1) problems.push(`${t.toFixed(2)} s: chest on the floor`)
    }
    if (p.kind === 'supine') {
      note('shoulder-hip-knee line', jointAngle(p.shoulder, p.hip, p.knee))
      note('knee angle', jointAngle(p.hip, p.knee, p.ankle))
      const line = jointAngle(p.shoulder, p.hip, p.knee)
      if (line > 175 && Math.abs(jointAngle(p.hip, p.knee, p.ankle) - 90) > 15) problems.push(`${t.toFixed(2)} s: knees far from 90° at the top`)
    }
  }
  const round = (n) => Math.round(n * 100) / 100
  return { id, problems, extremes: Object.fromEntries(Object.entries(extremes).map(([k, v]) => [k, { min: round(v.min), max: round(v.max) }])) }
}

/**
 * What each caption claims, as a measurement of the drawn pose. A caption with no rule here makes
 * `checkCaptions` fail, so new captions cannot be added without saying what they mean.
 */
const degFromLevel = (a, b) => (Math.atan2(Math.abs(b.y - a.y), Math.abs(b.x - a.x)) * 180) / Math.PI
const straight = (p) => jointAngle(p.ankle, p.hip, p.shoulder) >= 172 && jointAngle(p.hip, p.shoulder, p.crown) >= 165
export const CAPTION_RULES = [
  [/^Stand tall/, 'knees and hips straight', (p) => jointAngle(p.ankle, p.knee, p.hip) >= 175 && jointAngle(p.knee, p.hip, p.shoulder) >= 175],
  [/Thighs about level/, 'thighs within 15° of level', (p) => degFromLevel(p.hip, p.knee) <= 15],
  [/^Sit down between the hips/, 'hips below standing height, knees bent', (p) => jointAngle(p.hip, p.knee, p.ankle) < 120],
  [/^Drive up/, 'standing again at the end of the drive', (p) => jointAngle(p.ankle, p.knee, p.hip) >= 175],
  [/Straight line from head to heels|body stays straight/, 'ankle-hip-shoulder ≥ 172°, head in line ≥ 165°', straight],
  [/Hands under shoulders/, 'hands within 5 cm of under the shoulders', (p) => Math.abs(p.hand.x - p.shoulder.x) <= 0.05],
  [/Chest just above the floor/, 'shoulders 10–25 cm above the floor', (p) => p.shoulder.y >= 0.1 && p.shoulder.y <= 0.25],
  [/Press the floor away/, 'arms straight again', (p) => jointAngle(p.shoulder, p.elbow, p.hand) >= 160],
  [/Lie on your back|Lower slowly/, 'hips on the floor', (p) => p.hip.y <= 0.12],
  [/knees bent/, 'knees bent between 60° and 110°', (p) => { const k = jointAngle(p.hip, p.knee, p.ankle); return k >= 60 && k <= 110 }],
  [/lift the hips|Shoulders, hips and knees in line/, 'shoulder-hip-knee ≥ 170°, knees about 90°', (p) => jointAngle(p.shoulder, p.hip, p.knee) >= 170 && Math.abs(jointAngle(p.hip, p.knee, p.ankle) - 90) <= 15],
  [/Elbows under shoulders/, 'elbows within 5 cm of under the shoulders', (p) => Math.abs(p.elbow.x - p.shoulder.x) <= 0.05],
  [/hips level|Breathe steadily and hold/, 'straight line held', straight],
]

/** Checks every captioned keyframe against what its caption says. Returns the captions that don't match the drawing. */
export function checkCaptions(id, exercises = EXERCISES) {
  const ex = exercises[id]
  const problems = []
  for (const k of ex.keyframes) {
    const rules = CAPTION_RULES.filter(([r]) => r.test(k.label))
    if (!rules.length) { problems.push(`${k.at} s: “${k.label}” has no caption rule`); continue }
    const p = ex.pose(k)
    for (const [, meaning, holds] of rules) if (!holds(p)) problems.push(`${k.at} s: “${k.label}” but not ${meaning}`)
  }
  return problems
}
