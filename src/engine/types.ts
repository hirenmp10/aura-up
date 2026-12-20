export type Area = 'knee' | 'lower_back' | 'shoulder' | 'wrist' | 'elbow' | 'ankle' | 'hip' | 'neck'

export const AREA_LABELS: Record<Area, string> = {
  knee: 'Knee', lower_back: 'Lower back', shoulder: 'Shoulder', wrist: 'Wrist',
  elbow: 'Elbow', ankle: 'Ankle', hip: 'Hip', neck: 'Neck',
}

export type Pattern =
  | 'squat' | 'hinge' | 'lunge' | 'push_h' | 'push_v' | 'pull_h' | 'pull_v'
  | 'elbow_flex' | 'elbow_ext' | 'shoulder_iso' | 'core' | 'conditioning' | 'mobility'

export type Focus = 'arms' | 'core' | 'full' | 'upper' | 'lower' | 'push' | 'pull' | 'legs' | 'cardio' | 'mobility'

export interface PlannedExercise {
  exerciseId: string
  sets: number
  /** reps, seconds or minutes depending on the exercise */
  reps: number
  restSec: number
  /** 0 = bodyweight or not yet known */
  weightKg: number
  why: string
  /** done back to back with the exercise above (Beast Mode superset); rest comes after the pair */
  linked?: boolean
}

export interface Drill { name: string; minutes: number }

export interface PlannedSession {
  id: string
  focus: Focus
  title: string
  warmup: Drill[]
  exercises: PlannedExercise[]
  cooldown: Drill[]
  minutes: number
  muscles: string[]
  notes: string[]
}

export interface ScheduleDay {
  date: string
  type: 'training' | 'recovery' | 'rest'
  session?: PlannedSession
  /** set when this day's session was moved elsewhere */
  movedTo?: string
  skipped?: boolean
  /** changed by the user, so regeneration keeps it */
  edited?: boolean
}

export interface WeekPlan {
  weekStart: string
  /** changes when the inputs that shaped the plan change */
  signature: string
  days: ScheduleDay[]
}

export interface CheckIn {
  date: string
  sleepHours: number
  /** all ratings are 1–5 */
  sleepQuality: number
  energy: number
  soreness: number
  stress: number
  motivation: number
  painAreas: Area[]
  /** chest pain, dizziness, fainting, severe pain and similar */
  redFlag: boolean
}

export type AdjustmentKind = 'overload' | 'deload' | 'volume' | 'reschedule' | 'swap' | 'recovery'

export interface Adjustment {
  id: string
  /** identifies the evidence, so a decided suggestion is not raised again */
  key: string
  date: string
  kind: AdjustmentKind
  title: string
  why: string
  exerciseId?: string
  replacementId?: string
  weightKg?: number
  reps?: number
  setsDelta?: number
  fromDate?: string
  toDate?: string
  status: 'pending' | 'accepted' | 'modified' | 'rejected'
  resolvedOn?: string
}

export interface ExercisePrefs { favorites: string[]; avoided: string[] }
