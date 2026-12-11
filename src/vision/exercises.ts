/**
 * What the camera trainer can track. Each entry turns joint positions into a
 * `progress` number: 0 is the starting position, 1 or more is the full movement.
 * The thresholds are practical defaults that have NOT been validated on real people.
 */
import { angle, distance, lean, type Joint, type Limb } from './geometry'

export interface Reading {
  progress: number
  /** why the body isn't in a position this exercise can be measured from */
  posture?: string
  /** form observations, only produced from the visible joints */
  issues: string[]
}

export interface Bodies {
  /** the side the camera sees best */
  main: Limb
  left: Limb
  right: Limb
}

export interface ExerciseSpec {
  id: string
  name: string
  /** exercises in the app's library that this tracks; the first is the default */
  libraryIds: string[]
  kind: 'reps' | 'hold'
  view: 'side' | 'front'
  /** joints that must be visible */
  joints: Joint[]
  /** 'one': either side is enough. 'both': both sides must be visible. */
  sides: 'one' | 'both'
  minVisibility: number
  /** faster than this is treated as noise */
  minRepMs: number
  setup: string
  start: string
  completion: string
  /** names for: start, moving out, full position, coming back */
  phases: [string, string, string, string]
  partialHint: string
  watches: string[]
  measure: (b: Bodies) => Reading
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))
/** 0 at `from`, 1 at `to` */
const ramp = (value: number, from: number, to: number) => (value - from) / (to - from)
const torsoLean = (l: Limb) => lean(l.shoulder, l.hip)
const kneeAngle = (l: Limb) => angle(l.hip, l.knee, l.ankle)
const elbowAngle = (l: Limb) => angle(l.shoulder, l.elbow, l.wrist)
/** angle of the upper arm away from the torso */
const armRaise = (l: Limb) => angle(l.hip, l.shoulder, l.elbow)
const when = (condition: boolean, text: string) => (condition ? [text] : [])

const squat: ExerciseSpec = {
  id: 'squat', name: 'Squat', libraryIds: ['bw-squat', 'squat', 'goblet'], kind: 'reps', view: 'side',
  joints: ['shoulder', 'hip', 'knee', 'ankle'], sides: 'one', minVisibility: 0.6, minRepMs: 600,
  setup: 'Stand side-on, 2–3 m away, with your whole body from shoulders to feet in view.',
  start: 'Stand tall with legs straight.',
  completion: 'Knees bend to about 100°, then you stand fully again.',
  phases: ['Standing', 'Lowering', 'Bottom', 'Rising'],
  partialHint: 'Go a little deeper, only as far as is comfortable.',
  watches: ['Chest dipping far forward'],
  measure: ({ main: l }) => {
    const progress = ramp(kneeAngle(l), 165, 100)
    if (torsoLean(l) > 75 || l.ankle.y <= l.hip.y) return { progress, posture: 'Stand upright, side-on to the camera.', issues: [] }
    return { progress, issues: when(progress > 0.6 && torsoLean(l) > 55, 'Keep your chest a little more upright.') }
  },
}

const pushup: ExerciseSpec = {
  id: 'pushup', name: 'Push-up', libraryIds: ['pushup', 'knee-pushup', 'incline-pushup'], kind: 'reps', view: 'side',
  joints: ['shoulder', 'elbow', 'wrist', 'hip', 'knee'], sides: 'one', minVisibility: 0.55, minRepMs: 600,
  setup: 'Put the camera low, side-on, 2–3 m away, with head to knees in view.',
  start: 'Arms straight, body in a line.',
  completion: 'Elbows bend to about 95°, then straighten again.',
  phases: ['Top', 'Lowering', 'Bottom', 'Pressing'],
  partialHint: 'Lower further if you comfortably can.',
  watches: ['Hips sagging or lifting out of line'],
  measure: ({ main: l }) => {
    const progress = ramp(elbowAngle(l), 160, 95)
    if (torsoLean(l) < 45 || l.wrist.y <= l.shoulder.y) return { progress, posture: 'Get into your push-up position, side-on to the camera.', issues: [] }
    return { progress, issues: when(angle(l.shoulder, l.hip, l.knee) < 150, 'Keep your hips in line with your shoulders and knees.') }
  },
}

const curl: ExerciseSpec = {
  id: 'curl', name: 'Bicep curl', libraryIds: ['curl'], kind: 'reps', view: 'side',
  joints: ['shoulder', 'elbow', 'wrist', 'hip'], sides: 'one', minVisibility: 0.6, minRepMs: 600,
  setup: 'Stand side-on with your working arm nearest the camera, head to hips in view.',
  start: 'Arm straight down by your side.',
  completion: 'Elbow bends to about 60°, then straightens again.',
  phases: ['Arm down', 'Curling', 'Top', 'Lowering'],
  partialHint: 'Curl all the way up and lower all the way down.',
  watches: ['Elbow swinging away from your side', 'Leaning back'],
  measure: ({ main: l }) => {
    const progress = ramp(elbowAngle(l), 155, 60)
    // upper arm measured from straight down
    const swing = 180 - lean(l.elbow, l.shoulder)
    if (torsoLean(l) > 40 || swing > 70) return { progress, posture: 'Stand upright with your upper arm by your side.', issues: [] }
    return { progress, issues: [...when(swing > 35, 'Keep your elbow close to your side.'), ...when(torsoLean(l) > 20, 'Try not to swing your body.')] }
  },
}

const lunge: ExerciseSpec = {
  id: 'lunge', name: 'Lunge', libraryIds: ['reverse-lunge', 'lunge', 'split-squat'], kind: 'reps', view: 'side',
  joints: ['shoulder', 'hip', 'knee', 'ankle'], sides: 'both', minVisibility: 0.45, minRepMs: 700,
  setup: 'Stand side-on, 2–3 m away, with both feet in view. Lunge along the width of the picture.',
  start: 'Stand with both legs straight.',
  completion: 'Both knees bend (front to about 100°), then both straighten.',
  phases: ['Standing', 'Lowering', 'Bottom', 'Rising'],
  partialHint: 'Lower until both knees bend comfortably.',
  watches: ['Torso leaning far forward'],
  measure: ({ main, left, right }) => {
    const [front, back] = [kneeAngle(left), kneeAngle(right)].sort((a, b) => a - b)
    const progress = Math.min(ramp(front, 165, 105), ramp(back, 165, 125))
    if (torsoLean(main) > 60) return { progress, posture: 'Stand upright, side-on to the camera.', issues: [] }
    return { progress, issues: when(progress > 0.5 && torsoLean(main) > 30, 'Stay tall through your torso.') }
  },
}

const press: ExerciseSpec = {
  id: 'press', name: 'Shoulder press', libraryIds: ['db-press', 'ohp'], kind: 'reps', view: 'front',
  joints: ['shoulder', 'elbow', 'wrist', 'hip'], sides: 'both', minVisibility: 0.6, minRepMs: 600,
  setup: 'Face the camera with your hips and both hands in view, including when your arms are overhead.',
  start: 'Hands at shoulder height, elbows bent.',
  completion: 'Both arms nearly straight overhead, then back to the shoulders.',
  phases: ['At shoulders', 'Pressing', 'Overhead', 'Lowering'],
  partialHint: 'Press until your arms are nearly straight.',
  watches: ['One arm lagging behind the other'],
  measure: ({ left, right }) => {
    const a = elbowAngle(left)
    const b = elbowAngle(right)
    const progress = ramp(Math.min(a, b), 95, 155)
    if (left.wrist.y > left.elbow.y || right.wrist.y > right.elbow.y) return { progress, posture: 'Bring your hands up to shoulder height.', issues: [] }
    return { progress, issues: when(Math.abs(a - b) > 30, 'Try to move both arms together.') }
  },
}

const lateral: ExerciseSpec = {
  id: 'lateral', name: 'Lateral raise', libraryIds: ['lateral'], kind: 'reps', view: 'front',
  joints: ['shoulder', 'elbow', 'wrist', 'hip'], sides: 'both', minVisibility: 0.6, minRepMs: 600,
  setup: 'Face the camera with room for both arms out to the sides.',
  start: 'Arms by your sides.',
  completion: 'Both arms reach about shoulder height, then come down.',
  phases: ['Arms down', 'Raising', 'Shoulder height', 'Lowering'],
  partialHint: 'Raise to shoulder height if comfortable.',
  watches: ['Raising well above shoulder height', 'Elbows bending a lot'],
  measure: ({ left, right }) => {
    const raise = Math.min(armRaise(left), armRaise(right))
    const progress = ramp(raise, 20, 75)
    if (torsoLean(left) > 35) return { progress, posture: 'Stand upright, facing the camera.', issues: [] }
    return {
      progress,
      issues: [
        ...when(Math.max(armRaise(left), armRaise(right)) > 115, 'Stop around shoulder height.'),
        ...when(Math.min(elbowAngle(left), elbowAngle(right)) < 120, 'Keep only a soft bend in your elbows.'),
      ],
    }
  },
}

const jacks: ExerciseSpec = {
  id: 'jacks', name: 'Jumping jack', libraryIds: ['jumping-jack'], kind: 'reps', view: 'front',
  joints: ['shoulder', 'wrist', 'hip', 'ankle'], sides: 'both', minVisibility: 0.5, minRepMs: 400,
  setup: 'Face the camera far enough away that raised hands and spread feet stay in view.',
  start: 'Feet together, arms by your sides.',
  completion: 'Feet apart with hands up, then back together.',
  phases: ['Closed', 'Opening', 'Open', 'Closing'],
  partialHint: 'Take your hands overhead and your feet wider.',
  watches: [],
  measure: ({ left, right }) => {
    const arms = (angle(left.hip, left.shoulder, left.wrist) + angle(right.hip, right.shoulder, right.wrist)) / 2
    const feet = distance(left.ankle, right.ankle) / Math.max(0.01, distance(left.shoulder, right.shoulder))
    // both halves must be complete to reach 1
    return { progress: (clamp01(ramp(arms, 30, 130)) + clamp01(ramp(feet, 0.9, 1.5))) / 2, issues: [] }
  },
}

const situp: ExerciseSpec = {
  id: 'situp', name: 'Sit-up', libraryIds: ['situp'], kind: 'reps', view: 'side',
  joints: ['shoulder', 'hip', 'knee'], sides: 'one', minVisibility: 0.5, minRepMs: 800,
  setup: 'Put the camera low, side-on, with head to knees in view.',
  start: 'Lie back with knees bent.',
  completion: 'Torso rises to about 60°, then returns to the floor.',
  phases: ['Lying', 'Rising', 'Up', 'Lowering'],
  partialHint: 'Come up further if you comfortably can.',
  watches: [],
  measure: ({ main: l }) => {
    const raised = 90 - torsoLean(l)
    const progress = ramp(raised, 15, 60)
    // knees far below the hips means the person is standing
    if (l.knee.y - l.hip.y > distance(l.shoulder, l.hip) * 0.5) return { progress, posture: 'Lie down side-on with your knees bent.', issues: [] }
    return { progress, issues: [] }
  },
}

const plank: ExerciseSpec = {
  id: 'plank', name: 'Plank hold', libraryIds: ['plank'], kind: 'hold', view: 'side',
  joints: ['shoulder', 'elbow', 'hip', 'ankle'], sides: 'one', minVisibility: 0.55, minRepMs: 0,
  setup: 'Put the camera low, side-on, with your whole body in view.',
  start: 'Forearms or hands on the floor, body in a straight line.',
  completion: 'Time counts only while your body stays in a line.',
  phases: ['Not in position', 'Not in position', 'Holding', 'Holding'],
  partialHint: '',
  watches: ['Hips sagging or lifting'],
  measure: ({ main: l }) => {
    // loose enough that a sagging plank still gets the hip hint rather than this one
    if (torsoLean(l) < 50 || l.elbow.y <= l.shoulder.y) return { progress: 0, posture: 'Get into your plank position, side-on.', issues: [] }
    const straight = angle(l.shoulder, l.hip, l.ankle) >= 158
    return { progress: straight ? 1 : 0, issues: when(!straight, 'Bring your hips in line with your shoulders and feet.') }
  },
}

/** Calf raises are deliberately absent: heel movement is too small to track reliably. */
export const SPECS: ExerciseSpec[] = [squat, pushup, curl, lunge, press, lateral, jacks, situp, plank]

export const specById = (id: string) => SPECS.find((s) => s.id === id)
export const specForExercise = (libraryId: string) => SPECS.find((s) => s.libraryIds.includes(libraryId))
