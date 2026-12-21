import { tubes } from './tubes'
import { CALISTHENICS } from './calisthenics'
import { PROGRAM_EXERCISES } from './programs'
import type { Area, Pattern } from '../engine/types'
import type { CustomExercise, Equipment, Exercise, Experience, Muscle } from '../types'

const ex = (
  id: string, name: string, muscle: Muscle, equipment: Equipment, level: Experience,
  cues: string[], measure: Exercise['measure'] = 'reps',
) => ({ id, name, muscle, equipment, level, cues, measure })

const BASE = [
  ex('bench', 'Barbell Bench Press', 'Chest', 'gym', 'intermediate', ['Set shoulder blades back and down', 'Lower the bar to mid-chest with control', 'Press up while keeping feet planted']),
  ex('pushup', 'Push-Up', 'Chest', 'bodyweight', 'beginner', ['Hands just wider than shoulders', 'Keep a straight line from head to heels', 'Chest to a fist above the floor']),
  ex('incline-db', 'Incline Dumbbell Press', 'Chest', 'dumbbells', 'intermediate', ['Bench at about 30 degrees', 'Elbows slightly tucked', 'Press up and slightly in']),
  ex('db-fly', 'Dumbbell Fly', 'Chest', 'dumbbells', 'intermediate', ['Soft bend in the elbows', 'Open wide until you feel a stretch', 'Squeeze the chest to return']),
  ex('deadlift', 'Deadlift', 'Back', 'gym', 'advanced', ['Bar over mid-foot', 'Brace and keep a neutral spine', 'Push the floor away, then lock hips']),
  ex('lat-pull', 'Lat Pulldown', 'Back', 'gym', 'beginner', ['Chest tall, slight lean back', 'Drive elbows to your ribs', 'Control the way up']),
  ex('db-row', 'One-Arm Dumbbell Row', 'Back', 'dumbbells', 'beginner', ['Flat back, one hand on a bench', 'Pull toward the hip', 'Avoid rotating the torso']),
  ex('pullup', 'Pull-Up', 'Back', 'bodyweight', 'advanced', ['Start from a dead hang', 'Pull chest toward the bar', 'Lower all the way down']),
  ex('superman', 'Superman Hold', 'Back', 'bodyweight', 'beginner', ['Lie face down, arms extended', 'Lift chest and thighs gently', 'Breathe and hold'], 'sec'),
  ex('squat', 'Barbell Back Squat', 'Legs', 'gym', 'intermediate', ['Brace before you descend', 'Knees track over toes', 'Drive up through mid-foot']),
  ex('goblet', 'Goblet Squat', 'Legs', 'dumbbells', 'beginner', ['Hold the weight at your chest', 'Sit between your hips', 'Keep heels down']),
  ex('rdl', 'Romanian Deadlift', 'Legs', 'dumbbells', 'intermediate', ['Soft knees, hips travel back', 'Weights stay close to legs', 'Squeeze glutes to stand']),
  ex('lunge', 'Walking Lunge', 'Legs', 'bodyweight', 'beginner', ['Long, controlled step', 'Back knee toward the floor', 'Stay tall through the torso']),
  ex('leg-press', 'Leg Press', 'Legs', 'gym', 'beginner', ['Feet shoulder width on the platform', 'Lower until hips stay on the pad', 'Do not lock knees hard']),
  ex('bw-squat', 'Bodyweight Squat', 'Legs', 'bodyweight', 'beginner', ['Feet shoulder width', 'Reach hips back and down', 'Stand fully at the top']),
  ex('ohp', 'Overhead Press', 'Shoulders', 'gym', 'intermediate', ['Squeeze glutes and brace', 'Press in a straight line', 'Finish with head through']),
  ex('db-press', 'Seated Dumbbell Press', 'Shoulders', 'dumbbells', 'beginner', ['Back supported', 'Elbows slightly forward', 'Press without arching']),
  ex('lateral', 'Lateral Raise', 'Shoulders', 'dumbbells', 'beginner', ['Lead with the elbows', 'Stop at shoulder height', 'Lower slowly']),
  ex('pike', 'Pike Push-Up', 'Shoulders', 'bodyweight', 'intermediate', ['Hips high in an inverted V', 'Lower head between hands', 'Press back up']),
  ex('curl', 'Dumbbell Curl', 'Arms', 'dumbbells', 'beginner', ['Elbows pinned to sides', 'No swinging', 'Full range both ways']),
  ex('pushdown', 'Cable Triceps Pushdown', 'Arms', 'gym', 'beginner', ['Elbows stay still', 'Extend fully', 'Control the return']),
  ex('dips', 'Bench Dip', 'Arms', 'bodyweight', 'beginner', ['Hands on bench behind you', 'Bend elbows to about 90 degrees', 'Press up smoothly']),
  ex('plank', 'Plank', 'Core', 'bodyweight', 'beginner', ['Elbows under shoulders', 'Squeeze glutes', 'Do not let hips sag'], 'sec'),
  ex('deadbug', 'Dead Bug', 'Core', 'bodyweight', 'beginner', ['Lower back pressed down', 'Extend opposite arm and leg', 'Move slowly']),
  ex('leg-raise', 'Hanging Leg Raise', 'Core', 'gym', 'advanced', ['Start from a still hang', 'Curl pelvis up', 'Avoid swinging']),
  ex('twist', 'Russian Twist', 'Core', 'bodyweight', 'beginner', ['Lean back with a tall chest', 'Rotate from the ribs', 'Count each side']),
  ex('run', 'Run / Jog', 'Cardio', 'bodyweight', 'beginner', ['Start easy for the first minutes', 'Relaxed shoulders', 'Keep a pace you can sustain'], 'min'),
  ex('cycle', 'Stationary Cycle', 'Cardio', 'gym', 'beginner', ['Saddle at hip height', 'Smooth pedal circles', 'Adjust resistance gradually'], 'min'),
  ex('burpee', 'Burpee', 'Cardio', 'bodyweight', 'intermediate', ['Hands down, jump back', 'Return feet under hips', 'Stand and hop']),
  ex('climber', 'Mountain Climber', 'Cardio', 'bodyweight', 'beginner', ['Strong plank position', 'Drive knees alternately', 'Keep hips level'], 'sec'),
  ex('march', 'Brisk March', 'Cardio', 'bodyweight', 'beginner', ['Stand tall', 'Swing arms naturally', 'Pick a pace where you can still talk'], 'min'),
  ex('glute-bridge', 'Glute Bridge', 'Legs', 'bodyweight', 'beginner', ['Lie on your back, knees bent', 'Press through heels to lift hips', 'Pause, then lower slowly']),
  ex('wall-pushup', 'Wall Push-Up', 'Chest', 'bodyweight', 'beginner', ['Hands on a wall at chest height', 'Keep body straight', 'Bend elbows, then press away']),
  ex('band-row', 'Resistance Band Row', 'Back', 'bodyweight', 'beginner', ['Anchor the band securely', 'Pull elbows past your ribs', 'Return with control']),
  ex('bird-dog', 'Bird Dog', 'Core', 'bodyweight', 'beginner', ['Start on hands and knees', 'Reach opposite arm and leg', 'Keep hips level']),
  ex('reverse-lunge', 'Reverse Lunge', 'Legs', 'bodyweight', 'beginner', ['Step one foot back', 'Lower until both knees bend comfortably', 'Push through the front foot to return']),
  ex('split-squat', 'Split Squat', 'Legs', 'bodyweight', 'beginner', ['Stand in a staggered stance', 'Lower straight down', 'Finish all reps, then swap legs']),
  ex('wall-sit', 'Wall Sit', 'Legs', 'bodyweight', 'beginner', ['Back flat against a wall', 'Slide down to a comfortable depth', 'Keep knees over ankles'], 'sec'),
  ex('good-morning', 'Bodyweight Good Morning', 'Legs', 'bodyweight', 'beginner', ['Hands behind your head, knees soft', 'Hinge hips back with a flat back', 'Stand by squeezing the glutes']),
  ex('single-bridge', 'Single-Leg Glute Bridge', 'Legs', 'bodyweight', 'intermediate', ['One foot planted, other leg raised', 'Lift hips level', 'Lower slowly']),
  ex('incline-pushup', 'Incline Push-Up', 'Chest', 'bodyweight', 'beginner', ['Hands on a stable exercise bench', 'Body in a straight line', 'Lower chest to the edge, then press']),
  ex('knee-pushup', 'Knee Push-Up', 'Chest', 'bodyweight', 'beginner', ['Knees on a soft surface', 'Straight line from head to knees', 'Lower with control']),
  ex('diamond-pushup', 'Close-Grip Push-Up', 'Arms', 'bodyweight', 'intermediate', ['Hands close under your chest', 'Elbows stay near your ribs', 'Drop to knees if form breaks']),
  ex('wall-triceps', 'Wall Triceps Press', 'Arms', 'bodyweight', 'beginner', ['Forearms-width hands on a wall', 'Bend only at the elbows', 'Press back to straight arms']),
  ex('prone-y', 'Prone Y Raise', 'Shoulders', 'bodyweight', 'beginner', ['Lie face down, arms in a Y', 'Lift arms a few centimetres', 'Pause, then lower']),
  ex('snow-angel', 'Prone Snow Angel', 'Back', 'bodyweight', 'beginner', ['Lie face down, arms off the floor', 'Sweep arms from hips to overhead', 'Keep forehead low']),
  ex('prone-w', 'Prone W Pull', 'Back', 'bodyweight', 'beginner', ['Lie face down, elbows bent in a W', 'Squeeze shoulder blades together', 'Hold briefly, then relax']),
  ex('side-plank', 'Side Plank', 'Core', 'bodyweight', 'beginner', ['Elbow under shoulder', 'Lift hips in line', 'Bend knees to make it easier'], 'sec'),
  ex('shoulder-tap', 'Plank Shoulder Tap', 'Core', 'bodyweight', 'intermediate', ['Start in a high plank', 'Tap the opposite shoulder', 'Keep hips still']),
  ex('shadow-box', 'Shadow Boxing', 'Cardio', 'bodyweight', 'beginner', ['Soft knees, hands up', 'Punch lightly without locking elbows', 'Keep moving'], 'min'),
  ex('step-jack', 'Step Jack', 'Cardio', 'bodyweight', 'beginner', ['Step one foot out as arms rise', 'Return, then alternate', 'No jumping'], 'min'),
  ex('jumping-jack', 'Jumping Jack', 'Cardio', 'bodyweight', 'beginner', ['Start with feet together', 'Jump feet apart as arms go overhead', 'Land softly']),
  ex('situp', 'Sit-Up', 'Core', 'bodyweight', 'intermediate', ['Lie back with knees bent', 'Curl up without pulling your neck', 'Lower with control']),
  ex('cat-cow', 'Cat-Cow', 'Mobility', 'bodyweight', 'beginner', ['On hands and knees', 'Slowly round, then arch your back', 'Move with your breath'], 'sec'),
  ex('hip-flexor', 'Half-Kneeling Hip Stretch', 'Mobility', 'bodyweight', 'beginner', ['Kneel on one knee, pad it if needed', 'Tuck your pelvis', 'Shift forward gently; swap sides'], 'sec'),
  ex('hamstring', 'Seated Hamstring Stretch', 'Mobility', 'bodyweight', 'beginner', ['Sit with one leg extended', 'Hinge forward with a long back', 'Stop at a mild stretch'], 'sec'),
  ex('t-rotation', 'Side-Lying Rotation', 'Mobility', 'bodyweight', 'beginner', ['Lie on your side, knees bent', 'Open the top arm across', 'Follow your hand with your eyes'], 'sec'),
  ex('childs-pose', "Child's Pose", 'Mobility', 'bodyweight', 'beginner', ['Sit hips toward heels', 'Reach arms forward', 'Breathe slowly'], 'sec'),
  ex('doorway', 'Doorway Chest Stretch', 'Mobility', 'bodyweight', 'beginner', ['Forearm on the door frame', 'Step through gently', 'Hold without bouncing'], 'sec'),
]

interface Meta {
  pattern: Pattern
  /** every item must be available (keys from EQUIPMENT_OPTIONS) */
  needs: string[]
  /** body areas this loads enough to avoid when they are a problem */
  stresses: Area[]
  secondary: string[]
  mistake: string
  impact?: boolean
}

const m = (pattern: Pattern, needs: string[], stresses: Area[], secondary: string[], mistake: string, impact = false): Meta =>
  ({ pattern, needs, stresses, secondary, mistake, impact })

const META: Record<string, Meta> = {
  bench: m('push_h', ['barbell', 'bench'], ['shoulder', 'elbow', 'wrist'], ['Shoulders', 'Arms'], 'Bouncing the bar off the chest'),
  pushup: m('push_h', [], ['shoulder', 'wrist', 'elbow'], ['Arms', 'Core'], 'Letting the hips sag'),
  'incline-db': m('push_h', ['dumbbells', 'bench'], ['shoulder', 'elbow'], ['Shoulders', 'Arms'], 'Flaring elbows straight out'),
  'db-fly': m('push_h', ['dumbbells', 'bench'], ['shoulder', 'elbow'], ['Shoulders'], 'Lowering far past a comfortable stretch'),
  deadlift: m('hinge', ['barbell'], ['lower_back', 'hip', 'knee'], ['Legs', 'Core'], 'Rounding the lower back'),
  'lat-pull': m('pull_v', ['cables'], ['shoulder', 'elbow'], ['Arms'], 'Pulling with momentum'),
  'db-row': m('pull_h', ['dumbbells', 'bench'], ['lower_back', 'elbow'], ['Arms', 'Core'], 'Twisting to lift more'),
  pullup: m('pull_v', ['pullup_bar'], ['shoulder', 'elbow', 'wrist'], ['Arms', 'Core'], 'Half range of motion'),
  superman: m('pull_h', [], ['lower_back', 'neck'], ['Legs'], 'Craning the neck up'),
  squat: m('squat', ['barbell'], ['knee', 'lower_back', 'hip'], ['Core'], 'Knees caving inwards'),
  goblet: m('squat', ['dumbbells'], ['knee', 'hip'], ['Core'], 'Heels lifting'),
  rdl: m('hinge', ['dumbbells'], ['lower_back', 'hip'], ['Back', 'Core'], 'Squatting instead of hinging'),
  lunge: m('lunge', [], ['knee', 'ankle', 'hip'], ['Core'], 'Short steps that crowd the front knee'),
  'leg-press': m('squat', ['machines'], ['knee'], [], 'Locking the knees hard'),
  'bw-squat': m('squat', [], ['knee'], ['Core'], 'Collapsing the chest'),
  ohp: m('push_v', ['barbell'], ['shoulder', 'lower_back', 'wrist', 'neck'], ['Arms', 'Core'], 'Arching the lower back'),
  'db-press': m('push_v', ['dumbbells', 'bench'], ['shoulder', 'neck'], ['Arms'], 'Arching off the bench'),
  lateral: m('shoulder_iso', ['dumbbells'], ['shoulder'], [], 'Swinging the weights'),
  pike: m('push_v', [], ['shoulder', 'wrist', 'neck'], ['Arms', 'Core'], 'Letting elbows flare wide'),
  curl: m('elbow_flex', ['dumbbells'], ['elbow', 'wrist'], [], 'Rocking the torso'),
  pushdown: m('elbow_ext', ['cables'], ['elbow'], [], 'Elbows drifting forward'),
  dips: m('elbow_ext', ['bench'], ['shoulder', 'elbow', 'wrist'], ['Chest'], 'Dropping too deep'),
  plank: m('core', [], ['shoulder'], ['Shoulders'], 'Holding your breath'),
  deadbug: m('core', [], [], [], 'Lower back lifting off the floor'),
  'leg-raise': m('core', ['pullup_bar'], ['shoulder', 'lower_back', 'hip'], ['Arms'], 'Swinging for height'),
  twist: m('core', [], ['lower_back'], [], 'Twisting only the arms'),
  run: m('conditioning', [], ['knee', 'ankle', 'hip'], ['Legs'], 'Starting too fast', true),
  cycle: m('conditioning', ['cardio'], [], ['Legs'], 'Saddle set too low'),
  burpee: m('conditioning', [], ['knee', 'ankle', 'wrist', 'shoulder', 'lower_back'], ['Legs', 'Chest'], 'Landing with stiff knees', true),
  climber: m('conditioning', [], ['wrist', 'shoulder'], ['Core'], 'Bouncing the hips', true),
  march: m('conditioning', [], [], ['Legs'], 'Slouching'),
  'glute-bridge': m('hinge', [], ['hip'], ['Core'], 'Arching the lower back at the top'),
  'wall-pushup': m('push_h', [], ['shoulder','elbow','wrist'], ['Arms'], 'Bending at the hips'),
  'band-row': m('pull_h', ['bands'], ['elbow'], ['Arms'], 'Shrugging the shoulders'),
  'bird-dog': m('core', [], [], ['Back'], 'Rotating the hips'),
  'reverse-lunge': m('lunge', [], ['knee', 'hip'], ['Core'], 'Leaning far forward'),
  'split-squat': m('lunge', [], ['knee', 'hip'], ['Core'], 'Front heel lifting'),
  'wall-sit': m('squat', [], ['knee'], ['Core'], 'Resting hands on the thighs'),
  'good-morning': m('hinge', [], ['lower_back'], ['Back'], 'Rounding the back'),
  'single-bridge': m('hinge', [], ['hip'], ['Core'], 'Letting one hip drop'),
  'incline-pushup': m('push_h', ['bench'], ['shoulder', 'wrist'], ['Arms', 'Core'], 'Using an unstable surface'),
  'knee-pushup': m('push_h', [], ['shoulder', 'wrist'], ['Arms'], 'Bending at the hips'),
  'diamond-pushup': m('elbow_ext', [], ['shoulder', 'wrist', 'elbow'], ['Chest'], 'Elbows flaring out'),
  'wall-triceps': m('elbow_ext', [], ['elbow'], ['Chest'], 'Letting elbows drift wide'),
  'prone-y': m('shoulder_iso', [], ['shoulder', 'neck'], ['Back'], 'Lifting with the lower back'),
  'snow-angel': m('pull_v', [], ['shoulder'], ['Shoulders'], 'Rushing the sweep'),
  'prone-w': m('pull_h', [], ['shoulder'], ['Shoulders'], 'Shrugging toward the ears'),
  'side-plank': m('core', [], ['shoulder'], [], 'Hips sagging'),
  'shoulder-tap': m('core', [], ['shoulder', 'wrist'], ['Shoulders'], 'Rocking the hips'),
  'shadow-box': m('conditioning', [], ['elbow'], ['Arms', 'Core'], 'Snapping the elbows straight'),
  'step-jack': m('conditioning', [], [], ['Legs', 'Shoulders'], 'Stomping'),
  'jumping-jack': m('conditioning', [], ['knee', 'ankle'], ['Legs', 'Shoulders'], 'Landing hard on straight legs', true),
  situp: m('core', [], ['lower_back', 'neck', 'hip'], [], 'Pulling on the neck'),
  'cat-cow': m('mobility', [], ['wrist'], ['Back'], 'Rushing the movement'),
  'hip-flexor': m('mobility', [], ['knee'], ['Legs'], 'Arching the lower back'),
  hamstring: m('mobility', [], [], ['Legs'], 'Rounding to reach further'),
  't-rotation': m('mobility', [], [], ['Back'], 'Forcing the range'),
  'childs-pose': m('mobility', [], ['knee'], ['Back'], 'Forcing hips down'),
  doorway: m('mobility', [], ['shoulder'], ['Chest'], 'Pushing into pain'),
}

const BREATHING: Record<Pattern, string> = {
  squat: 'Inhale and brace on the way down, exhale as you stand.',
  hinge: 'Brace before moving, exhale as you drive the hips forward.',
  lunge: 'Inhale as you step down, exhale as you rise.',
  push_h: 'Inhale as you lower, exhale as you press.',
  push_v: 'Brace, exhale as you press overhead.',
  pull_h: 'Exhale as you pull, inhale as you return.',
  pull_v: 'Exhale as you pull, inhale as you return.',
  elbow_flex: 'Exhale as you lift, inhale as you lower.',
  elbow_ext: 'Exhale as you straighten the arms.',
  shoulder_iso: 'Exhale as you raise, inhale as you lower.',
  core: 'Breathe steadily; do not hold your breath.',
  conditioning: 'Keep a rhythm you can maintain.',
  mobility: 'Slow breaths; relax further on each exhale.',
}

export type LibraryExercise = Exercise & Meta & {
  /** present only on the user's own exercises */
  custom?: { assessed: boolean; archived: boolean }
}

/** Easiest option per pattern, used as the beginner alternative. */
const EASIER: Partial<Record<Pattern, string[]>> = {
  squat: ['bw-squat'], hinge: ['glute-bridge'], push_h: ['wall-pushup', 'incline-pushup'], pull_h: ['prone-w', 'band-row'],
  core: ['deadbug', 'bird-dog'], conditioning: ['march'], lunge: ['bw-squat'], elbow_ext: ['wall-triceps'],
}

export const EXERCISES: LibraryExercise[] = BASE.map((e) => {
  const meta = META[e.id]
  return {
    ...e,
    ...meta,
    primaryMuscles: [e.muscle],
    secondaryMuscles: meta.secondary,
    commonMistakes: [meta.mistake],
    breathing: BREATHING[meta.pattern],
    alternativeIds: BASE.filter((x) => x.id !== e.id && META[x.id].pattern === meta.pattern).map((x) => x.id).slice(0, 4),
  }
})

// Keep the seeded media catalogue separate from local, written-only variants (tubes, calisthenics progressions).
export const TRAINING_LIBRARY = [...EXERCISES, ...CALISTHENICS, ...PROGRAM_EXERCISES, ...tubes]

export const beginnerAlternative = (id: string) => {
  const e = exerciseById(id)
  return e && EASIER[e.pattern]?.find((x) => x !== id)
}

export const MUSCLES: Muscle[] = ['Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core', 'Cardio', 'Mobility']
export const isCustomId = (id: string) => id.startsWith('custom-')

/** Synced or older records may be incomplete, so every answer is checked. */
const assessed = (l: CustomExercise['limits']) =>
  !!l && Array.isArray(l.stresses) && Array.isArray(l.needs) && ['beginner', 'intermediate', 'advanced'].includes(l.level) && typeof l.impact === 'boolean'

const toLibrary = (c: CustomExercise): LibraryExercise => {
  const l = assessed(c.limits) ? c.limits : undefined
  return {
    id: c.id, name: c.name, muscle: c.muscle, equipment: c.equipment, level: l?.level ?? 'beginner', measure: c.measure, cues: [],
    primaryMuscles: [c.muscle], secondaryMuscles: [], commonMistakes: [], alternativeIds: [],
    needs: l?.needs ?? [], stresses: (l?.stresses ?? []) as Area[], impact: l?.impact,
    custom: { assessed: !!l, archived: !!c.archived },
    // Custom exercises have no movement pattern. The plan generator never picks them,
    // and substitution matches them by muscle only.
    pattern: 'core', secondary: [], mistake: '',
  }
}

let custom = new Map<string, CustomExercise>()
/** The store keeps this in step with the current owner's own exercises. */
export const registerCustomExercises = (list: CustomExercise[]) => { custom = new Map(list.map((c) => [c.id, c])) }
export const customExercise = (id: string) => custom.get(id)
export const customLibrary = () => [...custom.values()].map(toLibrary)

export const exerciseById = (id: string): LibraryExercise => {
  const found = TRAINING_LIBRARY.find((e) => e.id === id)
  if (found || !isCustomId(id)) return found!
  return toLibrary(custom.get(id) ?? { id, name: 'Removed exercise', muscle: 'Core', muscles: [], equipment: 'bodyweight', measure: 'reps', archived: true })
}
