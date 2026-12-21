/**
 * 30-day home programmes: fat burn, abs, arms, and face and neck. Same shape of training many home-workout apps
 * use (30 days, three levels, timed and rep exercises, short rests, regular rest days, gradual progression), but
 * the routines, names and wording are Aura-Up's own. No other app's content or branding is used.
 *
 * The exercises here are written-only, like the calisthenics progressions: no media is seeded.
 */
import type { Area, Pattern } from '../engine/types'
import type { Experience, Muscle, Session } from '../types'
import type { LibraryExercise } from './exercises'

type Row = [id: string, name: string, muscle: Muscle, level: Experience, pattern: Pattern, stresses: Area[],
  measure: LibraryExercise['measure'], cues: string[], mistake: string, secondary: string[], impact?: boolean]

const ROWS: Row[] = [
  // Cardio and full body
  ['high-knees', 'High Knees', 'Cardio', 'beginner', 'conditioning', ['knee', 'ankle'], 'sec',
    ['Run on the spot, knees to hip height', 'Pump the arms', 'Land on the balls of the feet'], 'Leaning back to lift the knees', ['Legs', 'Core'], true],
  ['butt-kicks', 'Heel Flicks', 'Cardio', 'beginner', 'conditioning', ['knee', 'ankle'], 'sec',
    ['Jog on the spot', 'Flick heels towards the glutes', 'Stay tall'], 'Bending forward at the hips', ['Legs'], true],
  ['squat-jump', 'Squat Jump', 'Legs', 'intermediate', 'squat', ['knee', 'ankle', 'hip'], 'reps',
    ['Squat to a comfortable depth', 'Jump up, arms driving', 'Land softly and sink straight into the next squat'], 'Landing with straight knees', ['Core'], true],
  ['skater', 'Skater Hop', 'Cardio', 'intermediate', 'conditioning', ['knee', 'ankle', 'hip'], 'reps',
    ['Hop sideways from one foot to the other', 'Land softly, knee over toes', 'Count each landing'], 'Knee caving in on landing', ['Legs'], true],
  ['plank-jack', 'Plank Jack', 'Cardio', 'intermediate', 'conditioning', ['wrist', 'shoulder'], 'sec',
    ['Hold a high plank', 'Jump feet wide, then together', 'Keep hips level'], 'Hips bouncing up and down', ['Core', 'Shoulders'], true],
  ['inchworm', 'Inchworm', 'Core', 'beginner', 'core', ['wrist', 'shoulder', 'lower_back'], 'reps',
    ['Stand, hinge and place hands on the floor', 'Walk hands out to a plank', 'Walk them back and stand'], 'Letting the hips sag in the plank', ['Shoulders', 'Legs']],
  // Abs
  ['crunch', 'Crunch', 'Core', 'beginner', 'core', ['neck'], 'reps',
    ['Lie back, knees bent, fingertips by the ears', 'Curl the ribs towards the hips', 'Lower slowly'], 'Pulling on the neck', []],
  ['bicycle', 'Bicycle Crunch', 'Core', 'beginner', 'core', ['neck', 'lower_back'], 'reps',
    ['Lower back pressed down', 'Bring elbow towards the opposite knee', 'Extend the other leg; count each side'], 'Rushing and flapping the elbows', []],
  ['heel-touch', 'Heel Touch', 'Core', 'beginner', 'core', ['neck'], 'reps',
    ['Lie back, knees bent, shoulders slightly lifted', 'Reach to one heel, then the other', 'Keep the lower back down'], 'Dropping the head between reps', []],
  ['flutter-kick', 'Flutter Kicks', 'Core', 'intermediate', 'core', ['lower_back', 'hip'], 'sec',
    ['Hands under the hips, lower back down', 'Small, quick kicks just off the floor', 'Raise the legs higher if the back lifts'], 'Lower back arching', []],
  ['reverse-crunch', 'Reverse Crunch', 'Core', 'beginner', 'core', ['lower_back'], 'reps',
    ['Lie back, knees bent at 90 degrees', 'Curl the hips off the floor', 'Lower with control'], 'Swinging the legs', []],
  ['lying-leg-raise', 'Lying Leg Raise', 'Core', 'intermediate', 'core', ['lower_back', 'hip'], 'reps',
    ['Hands under the hips', 'Raise straight legs to vertical', 'Lower only as far as the back stays down'], 'Lower back lifting off the floor', []],
  ['v-up', 'V-Up', 'Core', 'advanced', 'core', ['lower_back', 'hip', 'neck'], 'reps',
    ['Lie long, arms overhead', 'Lift arms and legs to meet over the hips', 'Lower with control'], 'Crashing down between reps', []],
  ['cobra', 'Cobra Stretch', 'Mobility', 'beginner', 'mobility', ['lower_back'], 'sec',
    ['Lie face down, hands under the shoulders', 'Press up gently, hips on the floor', 'Stop at a comfortable stretch'], 'Forcing the back into a deep arch', ['Core']],
  // Arms
  ['arm-circles', 'Arm Circles', 'Shoulders', 'beginner', 'shoulder_iso', ['shoulder'], 'sec',
    ['Arms out at shoulder height', 'Small circles forward, then back', 'Keep shoulders down'], 'Shrugging', ['Arms']],
  ['plank-updown', 'Plank Up-Down', 'Arms', 'intermediate', 'elbow_ext', ['wrist', 'elbow', 'shoulder'], 'reps',
    ['Start on the forearms', 'Press up to the hands one arm at a time', 'Lower back down; alternate the lead arm'], 'Rocking the hips side to side', ['Core', 'Shoulders']],
  ['towel-curl', 'Isometric Towel Curl', 'Arms', 'beginner', 'elbow_flex', ['elbow'], 'sec',
    ['Loop a towel under one foot, ends in both hands', 'Curl up against the foot and hold the pull', 'Breathe; swap legs between sets'], 'Holding the breath', []],
  ['floor-dip', 'Floor Triceps Dip', 'Arms', 'beginner', 'elbow_ext', ['shoulder', 'wrist', 'elbow'], 'reps',
    ['Sit, hands behind you, fingers forward', 'Lift the hips and bend the elbows', 'Press back up'], 'Shrugging the shoulders to the ears', ['Shoulders']],
  ['triceps-stretch', 'Overhead Triceps Stretch', 'Mobility', 'beginner', 'mobility', ['shoulder'], 'sec',
    ['Reach one hand down your back', 'Ease the elbow with the other hand', 'Swap halfway'], 'Pulling hard on the elbow', ['Arms']],
  // Face and neck
  ['chin-tuck', 'Chin Tuck', 'Mobility', 'beginner', 'mobility', ['neck'], 'reps',
    ['Sit tall, eyes level', 'Glide the head straight back to make a double chin', 'Hold 2 s and release'], 'Tipping the head down', []],
  ['jaw-jut', 'Jaw Jut', 'Mobility', 'beginner', 'mobility', [], 'reps',
    ['Look slightly up', 'Ease the lower jaw forward to a light stretch under the chin', 'Hold 2 s and relax'], 'Pushing into clicking or pain', []],
  ['neck-tilt', 'Side Neck Stretch', 'Mobility', 'beginner', 'mobility', ['neck'], 'sec',
    ['Shoulders down', 'Tilt one ear towards the shoulder', 'Swap halfway'], 'Pulling the head with the hand', []],
  ['neck-roll', 'Half Neck Circles', 'Mobility', 'beginner', 'mobility', ['neck'], 'reps',
    ['Chin to chest', 'Roll slowly from one shoulder to the other', 'Front half only, never behind'], 'Rolling the head backwards', []],
  ['vowel-face', 'Vowel Faces', 'Mobility', 'beginner', 'mobility', [], 'reps',
    ['Open wide for an "O"', 'Then stretch wide for an "E"', 'Slow and exaggerated'], 'Clenching the jaw', []],
  ['fish-face', 'Fish Face', 'Mobility', 'beginner', 'mobility', [], 'sec',
    ['Suck the cheeks in', 'Try a small smile while holding', 'Relax'], 'Holding the breath', []],
  ['cheek-puff', 'Cheek Air Shift', 'Mobility', 'beginner', 'mobility', [], 'sec',
    ['Fill the mouth with air', 'Move it from cheek to cheek', 'Keep the lips sealed'], 'Rushing', []],
  ['tongue-press', 'Tongue-to-Palate Hold', 'Mobility', 'beginner', 'mobility', [], 'sec',
    ['Rest the whole tongue on the roof of the mouth', 'Teeth lightly apart, lips closed', 'Breathe through the nose'], 'Pressing hard enough to ache', []],
]

export const PROGRAM_EXERCISES: LibraryExercise[] = ROWS.map(([id, name, muscle, level, pattern, stresses, measure, cues, mistake, secondary, impact]) => ({
  id, name, muscle, level, pattern, needs: [], stresses, measure, cues, mistake, secondary, equipment: 'bodyweight',
  ...(impact && { impact }),
  primaryMuscles: [muscle], secondaryMuscles: secondary, commonMistakes: [mistake],
  breathing: pattern === 'mobility' ? 'Slow breaths through the nose.' : 'Breathe steadily; do not hold your breath.',
  alternativeIds: ROWS.filter((r) => r[0] !== id && r[4] === pattern).map((r) => r[0]).slice(0, 4),
}))

export type ProgramLevel = 'beginner' | 'intermediate' | 'advanced'
export const PROGRAM_LEVELS: ProgramLevel[] = ['beginner', 'intermediate', 'advanced']

/** [exercise, amount on day 1] — reps, or seconds for timed exercises. */
type Block = [string, number][]

export interface Program {
  id: string
  name: string
  tagline: string
  /** honest note on what it can and can't do */
  note: string
  /** rest seconds between sets and exercises */
  restSec: number
  /** sets of each exercise by level */
  rounds: Record<ProgramLevel, number>
  /** a rest day every this many days */
  restEvery: number
  /** two alternating workouts per level */
  workouts: Record<ProgramLevel, [Block, Block]>
}

export const PROGRAMS: Program[] = [
  {
    id: 'fat-burn', name: 'Fat Burn 30', tagline: 'Short, sweaty full-body circuits for weight loss',
    note: 'Training burns energy and keeps muscle while you lose weight; the scale moves mostly with eating. Pair it with your calorie target.',
    restSec: 20, rounds: { beginner: 2, intermediate: 3, advanced: 3 }, restEvery: 4,
    workouts: {
      beginner: [
        [['jumping-jack', 20], ['bw-squat', 10], ['knee-pushup', 6], ['high-knees', 20], ['glute-bridge', 10], ['plank', 20]],
        [['step-jack', 1], ['reverse-lunge', 8], ['inchworm', 4], ['butt-kicks', 20], ['wall-sit', 20], ['climber', 20]],
      ],
      intermediate: [
        [['jumping-jack', 30], ['squat-jump', 10], ['pushup', 10], ['high-knees', 30], ['skater', 16], ['climber', 30]],
        [['burpee', 8], ['lunge', 12], ['inchworm', 6], ['plank-jack', 30], ['glute-bridge', 15], ['plank', 40]],
      ],
      advanced: [
        [['burpee', 12], ['squat-jump', 16], ['pushup', 15], ['high-knees', 40], ['skater', 24], ['climber', 40]],
        [['jumping-jack', 50], ['lunge', 20], ['diamond-pushup', 10], ['plank-jack', 40], ['single-bridge', 12], ['plank', 60]],
      ],
    },
  },
  {
    id: 'abs', name: 'Abs 30', tagline: 'A stronger core in 30 days, from crunches to V-ups',
    note: 'These build the muscles under the belly. Visible abs also need lower body fat, which comes from eating and overall activity, not from ab work alone.',
    restSec: 20, rounds: { beginner: 2, intermediate: 3, advanced: 3 }, restEvery: 4,
    workouts: {
      beginner: [
        [['crunch', 10], ['heel-touch', 16], ['reverse-crunch', 8], ['plank', 20], ['cobra', 20]],
        [['deadbug', 10], ['bicycle', 12], ['climber', 20], ['side-plank', 15], ['cobra', 20]],
      ],
      intermediate: [
        [['crunch', 16], ['bicycle', 20], ['lying-leg-raise', 10], ['flutter-kick', 30], ['plank', 40], ['cobra', 20]],
        [['situp', 12], ['heel-touch', 24], ['reverse-crunch', 14], ['twist', 20], ['side-plank', 30], ['cobra', 20]],
      ],
      advanced: [
        [['v-up', 12], ['bicycle', 30], ['lying-leg-raise', 15], ['flutter-kick', 45], ['plank', 60], ['cobra', 20]],
        [['situp', 20], ['twist', 30], ['reverse-crunch', 20], ['climber', 45], ['side-plank', 45], ['hollow-hold', 30]],
      ],
    },
  },
  {
    id: 'arms', name: 'Arms 30', tagline: 'Biceps, triceps and shoulders with no equipment',
    note: 'Bodyweight work is limited for biceps; the towel curl gives them resistance. Add dumbbells later to keep progressing.',
    restSec: 30, rounds: { beginner: 2, intermediate: 3, advanced: 3 }, restEvery: 4,
    workouts: {
      beginner: [
        [['arm-circles', 30], ['wall-pushup', 10], ['floor-dip', 8], ['towel-curl', 15], ['prone-y', 8], ['triceps-stretch', 20]],
        [['arm-circles', 30], ['knee-pushup', 8], ['wall-triceps', 10], ['towel-curl', 15], ['shoulder-tap', 12], ['triceps-stretch', 20]],
      ],
      intermediate: [
        [['arm-circles', 30], ['pushup', 12], ['dips', 12], ['towel-curl', 25], ['pike', 8], ['triceps-stretch', 20]],
        [['arm-circles', 30], ['diamond-pushup', 8], ['plank-updown', 10], ['towel-curl', 25], ['prone-y', 12], ['triceps-stretch', 20]],
      ],
      advanced: [
        [['arm-circles', 30], ['diamond-pushup', 14], ['dips', 18], ['towel-curl', 35], ['pike', 12], ['triceps-stretch', 20]],
        [['arm-circles', 30], ['pushup', 20], ['plank-updown', 16], ['towel-curl', 35], ['shoulder-tap', 24], ['triceps-stretch', 20]],
      ],
    },
  },
  {
    id: 'face', name: 'Face & Neck 30', tagline: 'Daily jaw, face and neck routine, five to ten minutes',
    note: 'Good for neck posture and relaxing a tight jaw. There is little evidence face exercises slim the face or burn fat in one spot; that follows overall body fat. Stop if your jaw clicks or hurts.',
    restSec: 10, rounds: { beginner: 1, intermediate: 2, advanced: 2 }, restEvery: 7,
    workouts: {
      beginner: [
        [['chin-tuck', 8], ['jaw-jut', 8], ['vowel-face', 8], ['fish-face', 10], ['tongue-press', 20], ['neck-tilt', 20]],
        [['chin-tuck', 8], ['neck-roll', 4], ['cheek-puff', 15], ['vowel-face', 8], ['tongue-press', 20], ['neck-tilt', 20]],
      ],
      intermediate: [
        [['chin-tuck', 12], ['jaw-jut', 12], ['vowel-face', 12], ['fish-face', 15], ['tongue-press', 30], ['neck-tilt', 30]],
        [['chin-tuck', 12], ['neck-roll', 6], ['cheek-puff', 20], ['vowel-face', 12], ['tongue-press', 30], ['neck-tilt', 30]],
      ],
      advanced: [
        [['chin-tuck', 15], ['jaw-jut', 15], ['vowel-face', 15], ['fish-face', 20], ['tongue-press', 45], ['neck-tilt', 30]],
        [['chin-tuck', 15], ['neck-roll', 8], ['cheek-puff', 30], ['vowel-face', 15], ['tongue-press', 45], ['neck-tilt', 30]],
      ],
    },
  },
]

export const DAYS = 30
export const programById = (id: string) => PROGRAMS.find((p) => p.id === id)

export interface ProgramDay { day: number; rest: boolean; items: { exerciseId: string; sets: number; amount: number }[] }

const ROUND_TO: Record<LibraryExercise['measure'], number> = { reps: 1, sec: 5, min: 1 }

/**
 * Day `day` (1–30) at a level. Amounts grow about 3% a training day, so day 30 asks for a bit under twice day 1;
 * one extra set from day 16 at intermediate and advanced. Rest days fall every `restEvery` days.
 */
export function programDay(p: Program, level: ProgramLevel, day: number, measureOf: (id: string) => LibraryExercise['measure']): ProgramDay {
  const d = Math.min(DAYS, Math.max(1, Math.round(day)))
  if (d % p.restEvery === 0) return { day: d, rest: true, items: [] }
  const trainingDay = d - Math.floor(d / p.restEvery)
  const block = p.workouts[level][(trainingDay - 1) % 2]
  const factor = 1 + 0.03 * (trainingDay - 1)
  const sets = p.rounds[level] + (level !== 'beginner' && d > 15 ? 1 : 0)
  return {
    day: d, rest: false,
    items: block.map(([exerciseId, base]) => {
      const measure = measureOf(exerciseId)
      const step = ROUND_TO[measure]
      // Minutes stay as set; only reps and seconds grow.
      const amount = measure === 'min' ? base : Math.max(step, Math.round((base * factor) / step) * step)
      return { exerciseId, sets, amount }
    }),
  }
}

/** The plan key a programme day's workout is saved with; progress is read back from saved workouts. */
export const programKey = (id: string, level: ProgramLevel, day: number) => `program:${id}:${level}:${day}`

export function parseProgramKey(key: string | undefined) {
  const m = /^program:([a-z-]+):(beginner|intermediate|advanced):(\d{1,2})$/.exec(key ?? '')
  return m ? { id: m[1], level: m[2] as ProgramLevel, day: Number(m[3]) } : null
}

/** Days finished at a level, from the user's saved workouts. */
export function completedDays(workouts: { planId?: string; demo?: boolean }[], id: string, level: ProgramLevel): Set<number> {
  const out = new Set<number>()
  for (const w of workouts) {
    const k = !w.demo && parseProgramKey(w.planId)
    if (k && k.id === id && k.level === level) out.add(k.day)
  }
  return out
}

/** The first day not yet done, skipping rest days that come before it. */
export function nextDay(p: Program, done: Set<number>): number {
  for (let d = 1; d <= DAYS; d++) if (d % p.restEvery !== 0 && !done.has(d)) return d
  return DAYS
}

/** A workout session for a programme day, ready to run in timed mode. */
/** `fitted` replaces the day's items and rest with the personalised ones. */
export function programSession(p: Program, level: ProgramLevel, day: ProgramDay, id: string, now: number, fitted?: { items: ProgramDay['items']; restSec: number }): Session {
  return {
    id, name: `${p.name} · Day ${day.day}`, planId: programKey(p.id, level, day.day), startedAt: now,
    exercises: (fitted?.items ?? day.items).map((it) => ({
      exerciseId: it.exerciseId, restSec: fitted?.restSec ?? p.restSec,
      sets: Array.from({ length: it.sets }, () => ({ weight: 0, reps: it.amount, done: false })),
    })),
  }
}

/** The programmes a combined plan can mix, in the order they run in a session: cardio first, face and neck last. */
export const COMBO_ID = 'combo'
export const COMBO_ORDER = ['fat-burn', 'arms', 'abs', 'face'] as const

/**
 * One 30-day plan made from several programmes: each day runs that day's workout from every chosen programme,
 * one after another, with each exercise once. Fewer rounds than the single programmes so a day stays about
 * 15–30 minutes. Rest days follow the body programmes (every 4th day); face and neck alone rests every 7th.
 */
export function combineProgram(partIds: readonly string[]): Program {
  const parts = COMBO_ORDER.filter((id) => partIds.includes(id)).map((id) => programById(id)!)
  const chosen = parts.length ? parts : [programById('fat-burn')!]
  const merge = (level: ProgramLevel, i: 0 | 1): Block => {
    const seen = new Set<string>()
    return chosen.flatMap((p) => p.workouts[level][i]).filter(([id]) => !seen.has(id) && !!seen.add(id))
  }
  const level = (l: ProgramLevel): [Block, Block] => [merge(l, 0), merge(l, 1)]
  return {
    id: COMBO_ID,
    name: 'My Combined 30',
    tagline: chosen.map((p) => p.name.replace(/ 30$/, '')).join(' + '),
    note: 'Your chosen programmes in one daily session. Fat loss follows overall eating and activity; spot exercises build and tone the muscle under the fat. Ease off if anything hurts.',
    restSec: 15,
    rounds: { beginner: 1, intermediate: 1, advanced: 2 },
    restEvery: chosen.every((p) => p.id === 'face') ? 7 : 4,
    workouts: { beginner: level('beginner'), intermediate: level('intermediate'), advanced: level('advanced') },
  }
}
