export type Goal = 'lose' | 'build' | 'maintain' | 'endurance' | 'strength' | 'mobility' | 'bodyweight'
export type Experience = 'beginner' | 'intermediate' | 'advanced'
export type Sex = 'female' | 'male' | 'unspecified'
export type Diet = 'any' | 'vegetarian' | 'eggetarian' | 'vegan' | 'jain'
export type Equipment = 'gym' | 'dumbbells' | 'bodyweight'
export type WeightUnit = 'kg' | 'lb'
export type Muscle = 'Chest' | 'Back' | 'Legs' | 'Shoulders' | 'Arms' | 'Core' | 'Cardio' | 'Mobility'
export type Meal = 'Breakfast' | 'Lunch' | 'Snack' | 'Dinner'

export interface Profile {
  training?: import('./engine/modes').TrainingModes
  name: string
  age: number
  sex: Sex
  heightCm: number
  weightKg: number
  goal: Goal
  /** what the user chose (see data/goals); `goal` is the engine's reading of the primary one */
  goals?: { primary: import('./data/goals').GoalChoice; secondary: import('./data/goals').GoalChoice[] }
  experience: Experience
  diet: Diet
  equipment: Equipment
  daysPerWeek: number
  unit: WeightUnit
  restSeconds: number
  sound: boolean
  targetWeightKg?: number
  /** 0 = Monday … 6 = Sunday */
  trainingDays: number[]
  sessionMinutes: number
  location: Location
  availableEquipment: string[]
  /** Optional free text. Sensitive: never log it. */
  limitations: string
  intensity: Intensity
  /** body areas the user chose to protect */
  avoidAreas?: string[]
  /** areas mentioned in the note that the user confirmed are fine */
  okAreas?: string[]
  /** explicit answers; undefined means "not asked", so the note is used */
  noImpact?: boolean
  medicalCondition?: boolean
}

export type Location = 'home' | 'gym' | 'both'
export type Intensity = 'light' | 'moderate' | 'hard'

/** Post-workout self report, kept for future personalisation. Ratings are 1–5. */
export interface WorkoutFeedback {
  difficulty: number
  energy: number
  fatigue: number
  satisfaction: number
  discomfort: boolean
  discomfortNotes: string
}

export type VerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected'

export type VideoView = 'primary' | 'front' | 'side'

export interface ExerciseClip {
  url: string
  sha256: string
  source: 'ai_generated' | 'professional' | 'community'
  license: string
  verification: VerificationStatus
  bundled?: boolean
}

export interface ExerciseMedia {
  exerciseId?: string
  clips?: Partial<Record<VideoView, ExerciseClip>>
  // Older catalogue entries can still be read. URL-only fields cannot establish approval.
  videoUrl?: string
  thumbnailUrl?: string
  frontViewUrl?: string
  sideViewUrl?: string
  source?: 'ai_generated' | 'professional' | 'community'
  verification?: VerificationStatus
}

export interface Targets {
  kcal: number
  protein: number
  carbs: number
  fat: number
  waterMl: number
  activeMin: number
}

export interface Exercise {
  id: string
  name: string
  muscle: Muscle
  equipment: Equipment | 'resistance tube'
  level: Experience
  /** unit of the "reps" field */
  measure: 'reps' | 'sec' | 'min'
  /** Text instructions */
  cues: string[]
  media?: ExerciseMedia
  primaryMuscles?: string[]
  secondaryMuscles?: string[]
  commonMistakes?: string[]
  breathing?: string
  alternativeIds?: string[]
}

export interface PlanItem { exerciseId: string; sets: number; reps: number }
export interface PlanDay { name: string; items: PlanItem[] }
export interface Plan {
  id: string
  name: string
  blurb: string
  level: Experience
  equipment: Equipment
  perWeek: number
  minutes: number
  image: string
  days: PlanDay[]
}

export interface SetLog { weight: number; reps: number; done: boolean }
export interface SessionExercise {
  exerciseId: string; sets: SetLog[]; restSec?: number; linked?: boolean
  /** set aside during the workout; any unfinished sets are not saved */
  skipped?: boolean
}
export interface Session {
  /** missing only on sessions saved by older versions */
  id?: string
  /** last change, to tell an interrupted workout from an active one */
  updatedAt?: number
  name: string
  planId?: string
  startedAt: number
  exercises: SessionExercise[]
  /** when the current pause began; absent while training */
  pausedAt?: number
  /** total time spent paused before the current pause */
  pausedMs?: number
  /** the user's own notes, by exercise */
  notes?: Record<string, string>
}
export const feelings = ['Too easy','Comfortable','Challenging','Too difficult','Could not finish'] as const
export interface PracticeNote {
  feeling?: typeof feelings[number]
  control?: 'Controlled' | 'Unsteady'
  assistance?: 'Band' | 'Machine' | 'Partner' | 'Other'
}
export interface WorkoutLog {
  practice?: Record<string,PracticeNote>
  skippedIds?: string[]
  /** the user's notes by exercise; kept on this device, not yet stored in the database */
  notes?: Record<string, string>
  id: string
  date: string
  name: string
  planId?: string
  durationMin: number
  exercises: SessionExercise[]
  feedback?: WorkoutFeedback
  demo?: boolean
}

export interface Food {
  id: string
  name: string
  serving: string
  kcal: number
  protein: number
  carbs: number
  fat: number
  diet: 'vegan' | 'vegetarian' | 'egg' | 'nonveg'
}
export interface FoodEntry {
  id: string
  date: string
  meal: Meal
  name: string
  serving: string
  qty: number
  kcal: number
  protein: number
  carbs: number
  fat: number
  fibre?: number
  /** catalogue or custom food this came from */
  foodKey?: string
  demo?: boolean
}

export interface WaterEntry { id: string; date: string; ml: number; demo?: boolean }
export interface WeightEntry { date: string; kg: number; demo?: boolean }

export type MuscleGroup =
  | 'chest' | 'shoulders' | 'biceps' | 'triceps' | 'forearms' | 'upper_back' | 'lats' | 'lower_back'
  | 'abs' | 'obliques' | 'glutes' | 'quads' | 'hamstrings' | 'calves'

export interface TemplateItem {
  exerciseId: string
  sets: number
  /** reps, seconds or minutes depending on the exercise */
  reps: number
  weightKg: number
  restSec: number
  /** done back to back with the item above (superset or circuit) */
  linked?: boolean
}
export interface WorkoutTemplate { id: string; name: string; items: TemplateItem[]; favorite?: boolean }

export interface ExerciseLimits {
  /** body areas it loads; an empty list is the user's answer "none of these" */
  stresses: string[]
  /** equipment keys it needs */
  needs: string[]
  level: Experience
  impact: boolean
}

export interface CustomExercise {
  id: string
  name: string
  muscle: Muscle
  muscles: MuscleGroup[]
  equipment: Equipment
  measure: Exercise['measure']
  /** Answers the limit checks need. Missing means unassessed: loggable, never suggested. */
  limits?: ExerciseLimits
  /** hidden from pickers but kept so old workouts still have a name */
  archived?: boolean
}

export interface ScheduledWorkout { id: string; date: string; templateId: string; name: string }

export type BodyPart = 'waist' | 'chest' | 'hips' | 'arms' | 'thighs' | 'shoulders' | 'calves'
/** Always stored in centimetres. Weight lives in WeightEntry. */
export interface Measurement { date: string; values: Partial<Record<BodyPart, number>> }
export interface MeasureGoal { part: BodyPart; targetCm: number; startCm: number; setOn: string }

/** Self-reported, 0 (none) to 4 (very sore). */
export interface Soreness { date: string; muscle: MuscleGroup; level: number }

export interface ChallengePick { weekStart: string; challengeId: string }
