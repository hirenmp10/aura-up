import type { Muscle, MuscleGroup } from '../types'
import { customExercise, exerciseById, isCustomId } from './exercises'

export const MUSCLE_GROUPS: Record<MuscleGroup, string> = {
  chest: 'Chest', shoulders: 'Shoulders', biceps: 'Biceps', triceps: 'Triceps', forearms: 'Forearms',
  upper_back: 'Upper back', lats: 'Lats', lower_back: 'Lower back', abs: 'Abdominals', obliques: 'Obliques',
  glutes: 'Glutes', quads: 'Quadriceps', hamstrings: 'Hamstrings', calves: 'Calves',
}
export const GROUP_IDS = Object.keys(MUSCLE_GROUPS) as MuscleGroup[]

/** Which library category a group belongs to, for custom exercises. */
export const GROUP_CATEGORY: Record<MuscleGroup, Muscle> = {
  chest: 'Chest', shoulders: 'Shoulders', biceps: 'Arms', triceps: 'Arms', forearms: 'Arms', upper_back: 'Back', lats: 'Back',
  lower_back: 'Back', abs: 'Core', obliques: 'Core', glutes: 'Legs', quads: 'Legs', hamstrings: 'Legs', calves: 'Legs',
}

type G = MuscleGroup
/** [main muscles, assisting muscles]. A general guide, not a measurement of activation. */
const MAP: Record<string, [G[], G[]]> = {
  bench: [['chest'], ['triceps', 'shoulders']],
  pushup: [['chest'], ['triceps', 'shoulders', 'abs']],
  'incline-db': [['chest'], ['shoulders', 'triceps']],
  'db-fly': [['chest'], ['shoulders']],
  deadlift: [['glutes', 'hamstrings', 'lower_back'], ['upper_back', 'quads', 'forearms']],
  'lat-pull': [['lats'], ['biceps', 'upper_back']],
  'db-row': [['lats', 'upper_back'], ['biceps', 'forearms']],
  pullup: [['lats'], ['biceps', 'upper_back', 'forearms']],
  superman: [['lower_back'], ['glutes']],
  squat: [['quads', 'glutes'], ['hamstrings', 'lower_back', 'abs']],
  goblet: [['quads', 'glutes'], ['abs']],
  rdl: [['hamstrings', 'glutes'], ['lower_back', 'forearms']],
  lunge: [['quads', 'glutes'], ['hamstrings', 'calves']],
  'leg-press': [['quads'], ['glutes']],
  'bw-squat': [['quads', 'glutes'], []],
  ohp: [['shoulders'], ['triceps', 'upper_back', 'abs']],
  'db-press': [['shoulders'], ['triceps']],
  lateral: [['shoulders'], []],
  pike: [['shoulders'], ['triceps']],
  curl: [['biceps'], ['forearms']],
  pushdown: [['triceps'], []],
  dips: [['triceps'], ['chest', 'shoulders']],
  plank: [['abs'], ['obliques', 'shoulders']],
  deadbug: [['abs'], []],
  'leg-raise': [['abs'], ['forearms', 'obliques']],
  twist: [['obliques'], ['abs']],
  run: [[], ['quads', 'hamstrings', 'calves', 'glutes']],
  cycle: [[], ['quads', 'glutes', 'calves']],
  burpee: [[], ['quads', 'chest', 'shoulders', 'abs']],
  climber: [['abs'], ['shoulders', 'quads']],
  march: [[], ['quads', 'calves']],
  'glute-bridge': [['glutes'], ['hamstrings']],
  'wall-pushup': [['chest'], ['triceps']],
  'band-row': [['upper_back'], ['lats', 'biceps']],
  'bird-dog': [['lower_back'], ['abs', 'glutes']],
  'reverse-lunge': [['quads', 'glutes'], ['hamstrings']],
  'split-squat': [['quads', 'glutes'], ['hamstrings']],
  'wall-sit': [['quads'], ['glutes']],
  'good-morning': [['hamstrings'], ['glutes', 'lower_back']],
  'single-bridge': [['glutes'], ['hamstrings', 'obliques']],
  'incline-pushup': [['chest'], ['triceps', 'shoulders']],
  'knee-pushup': [['chest'], ['triceps', 'shoulders']],
  'diamond-pushup': [['triceps'], ['chest']],
  'wall-triceps': [['triceps'], ['chest']],
  'prone-y': [['upper_back'], ['shoulders']],
  'snow-angel': [['upper_back'], ['shoulders', 'lats']],
  'prone-w': [['upper_back'], ['shoulders']],
  'side-plank': [['obliques'], ['abs', 'shoulders']],
  'shoulder-tap': [['abs'], ['shoulders', 'obliques']],
  'shadow-box': [[], ['shoulders', 'triceps', 'obliques']],
  'step-jack': [[], ['calves', 'shoulders']],
  'jumping-jack': [[], ['calves', 'shoulders', 'quads']],
  situp: [['abs'], []],
  // Calisthenics progressions
  'dead-hang': [['forearms', 'lats'], ['shoulders']],
  'scap-pull': [['lats', 'upper_back'], []],
  'inverted-row': [['upper_back', 'lats'], ['biceps', 'abs']],
  'band-pullup': [['lats'], ['biceps', 'upper_back']],
  'negative-pullup': [['lats'], ['biceps', 'upper_back']],
  'hanging-knee': [['abs'], ['forearms', 'obliques']],
  'decline-pushup': [['chest', 'shoulders'], ['triceps']],
  'archer-pushup': [['chest'], ['triceps', 'shoulders', 'abs']],
  'pike-elevated': [['shoulders'], ['triceps', 'upper_back']],
  'bar-dip': [['triceps', 'chest'], ['shoulders']],
  bulgarian: [['quads', 'glutes'], ['hamstrings']],
  'box-pistol': [['quads', 'glutes'], ['hamstrings', 'calves']],
  'hollow-hold': [['abs'], ['obliques']],
  'tuck-lsit': [['abs'], ['triceps', 'shoulders']],
  'ring-support': [['triceps'], ['chest', 'shoulders', 'abs']],
  // 30-day programme exercises. Face and neck drills train no group on the map.
  'high-knees': [[], ['quads', 'calves', 'abs']],
  'butt-kicks': [[], ['hamstrings', 'calves']],
  'squat-jump': [['quads', 'glutes'], ['calves']],
  skater: [[], ['glutes', 'quads', 'calves']],
  'plank-jack': [[], ['abs', 'shoulders', 'calves']],
  inchworm: [['abs'], ['shoulders', 'hamstrings']],
  crunch: [['abs'], []],
  bicycle: [['abs', 'obliques'], []],
  'heel-touch': [['obliques'], ['abs']],
  'flutter-kick': [['abs'], []],
  'reverse-crunch': [['abs'], []],
  'lying-leg-raise': [['abs'], ['obliques']],
  'v-up': [['abs'], ['obliques']],
  'arm-circles': [['shoulders'], []],
  'plank-updown': [['triceps'], ['shoulders', 'abs', 'chest']],
  'towel-curl': [['biceps'], ['forearms']],
  'floor-dip': [['triceps'], ['shoulders']],
}

/** Tube movements, by movement (the rating suffix is dropped). */
const TUBE: Record<string, [G[], G[]]> = {
  squat: [['quads', 'glutes'], ['hamstrings', 'abs']], hinge: [['hamstrings', 'glutes'], ['lower_back']],
  row: [['lats', 'upper_back'], ['biceps']], 'standing-row': [['lats', 'upper_back'], ['biceps']],
  curl: [['biceps'], ['forearms']], hammer: [['biceps', 'forearms'], []], extension: [['triceps'], []],
  lateral: [['shoulders'], ['upper_back']], press: [['chest'], ['triceps', 'shoulders']], brace: [['obliques', 'abs'], ['shoulders']],
  kickback: [['glutes'], ['hamstrings']], overhead: [['shoulders'], ['triceps', 'abs']], 'split-squat': [['quads', 'glutes'], ['hamstrings']],
  'pull-apart': [['upper_back'], ['shoulders']], 'face-pull': [['upper_back', 'shoulders'], []], woodchop: [['obliques'], ['abs', 'shoulders', 'glutes']],
}

/** Stretches and mobility drills count towards no muscle. */
export function musclesFor(exerciseId: string): { primary: MuscleGroup[]; secondary: MuscleGroup[] } {
  if (isCustomId(exerciseId)) return { primary: customExercise(exerciseId)?.muscles ?? [], secondary: [] }
  const tube = /^tube-(.+)-\d+$/.exec(exerciseId)?.[1]
  const [primary, secondary] = MAP[exerciseId] ?? (tube ? TUBE[tube] : undefined) ?? [[], []]
  return { primary, secondary }
}

export const primaryLabel = (exerciseId: string) =>
  musclesFor(exerciseId).primary.map((g) => MUSCLE_GROUPS[g]).join(', ') || exerciseById(exerciseId)?.muscle
