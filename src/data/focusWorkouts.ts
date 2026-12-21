/**
 * One-off home workouts by body area and level, the way many home-workout apps organise their main training screen
 * (abs, chest, arms, legs, shoulders and back, full body; beginner to advanced). Routines and wording are Aura-Up's
 * own and use only exercises already in the library, all doable with a floor, a wall and a chair.
 */
import type { LibraryExercise } from './exercises'
import type { MuscleGroup, Session } from '../types'
import type { ProgramLevel } from './programs'

export type FocusArea = 'abs' | 'chest' | 'arms' | 'legs' | 'shoulders-back' | 'full-body'

/** [exercise, reps or seconds, sets (default 1)] */
type Item = [id: string, amount: number, sets?: number]

export interface FocusWorkout { area: FocusArea; level: ProgramLevel; items: Item[] }

export const FOCUS_AREAS: { id: FocusArea; name: string; groups: MuscleGroup[]; side: 'front' | 'back' }[] = [
  { id: 'abs', name: 'Abs', groups: ['abs', 'obliques'], side: 'front' },
  { id: 'chest', name: 'Chest', groups: ['chest'], side: 'front' },
  { id: 'arms', name: 'Arms', groups: ['biceps', 'triceps', 'forearms'], side: 'front' },
  { id: 'legs', name: 'Legs', groups: ['quads', 'calves', 'glutes', 'hamstrings'], side: 'front' },
  { id: 'shoulders-back', name: 'Shoulders & Back', groups: ['shoulders', 'upper_back', 'lats', 'lower_back'], side: 'back' },
  { id: 'full-body', name: 'Full Body', groups: ['chest', 'shoulders', 'abs', 'obliques', 'quads', 'biceps', 'calves', 'upper_back'], side: 'front' },
]

const W: Record<FocusArea, Record<ProgramLevel, Item[]>> = {
  abs: {
    beginner: [['jumping-jack', 20], ['crunch', 12], ['heel-touch', 16], ['reverse-crunch', 10], ['bicycle', 12], ['deadbug', 10], ['flutter-kick', 20], ['plank', 20], ['cobra', 20]],
    intermediate: [['jumping-jack', 30], ['crunch', 16, 2], ['bicycle', 20, 2], ['reverse-crunch', 14], ['flutter-kick', 30], ['lying-leg-raise', 12], ['climber', 30], ['plank', 40], ['side-plank', 25], ['cobra', 30]],
    advanced: [['jumping-jack', 40], ['v-up', 15, 2], ['bicycle', 28, 2], ['lying-leg-raise', 16, 2], ['hollow-hold', 30], ['climber', 40, 2], ['twist', 24], ['plank', 60], ['side-plank', 40], ['cobra', 30]],
  },
  chest: {
    beginner: [['jumping-jack', 20], ['wall-pushup', 12], ['incline-pushup', 10, 2], ['knee-pushup', 8, 2], ['shoulder-tap', 12], ['doorway', 30], ['cobra', 20]],
    intermediate: [['jumping-jack', 30], ['incline-pushup', 14], ['knee-pushup', 12], ['pushup', 12, 2], ['diamond-pushup', 8], ['decline-pushup', 8], ['shoulder-tap', 20], ['doorway', 30]],
    advanced: [['jumping-jack', 40], ['pushup', 20, 2], ['decline-pushup', 14, 2], ['diamond-pushup', 12], ['archer-pushup', 8, 2], ['burpee', 10], ['doorway', 30]],
  },
  arms: {
    beginner: [['arm-circles', 30], ['wall-pushup', 10], ['wall-triceps', 10, 2], ['floor-dip', 8, 2], ['towel-curl', 15, 2], ['prone-y', 10], ['triceps-stretch', 20]],
    intermediate: [['arm-circles', 30], ['knee-pushup', 12], ['floor-dip', 12, 2], ['towel-curl', 25, 2], ['diamond-pushup', 8, 2], ['plank-updown', 10], ['pike', 8], ['triceps-stretch', 20]],
    advanced: [['arm-circles', 30], ['pushup', 15], ['floor-dip', 18, 2], ['diamond-pushup', 14, 2], ['towel-curl', 35, 2], ['plank-updown', 16, 2], ['pike', 12], ['triceps-stretch', 20]],
  },
  legs: {
    beginner: [['jumping-jack', 20], ['bw-squat', 12, 2], ['glute-bridge', 12, 2], ['reverse-lunge', 8, 2], ['wall-sit', 20], ['hip-flexor', 30], ['hamstring', 30]],
    intermediate: [['jumping-jack', 30], ['bw-squat', 20, 2], ['reverse-lunge', 12, 2], ['split-squat', 10], ['single-bridge', 10, 2], ['wall-sit', 40], ['squat-jump', 10], ['hamstring', 30], ['hip-flexor', 30]],
    advanced: [['jumping-jack', 40], ['squat-jump', 15, 2], ['bulgarian', 12, 2], ['lunge', 16, 2], ['single-bridge', 15, 2], ['wall-sit', 60], ['skater', 20], ['hamstring', 30], ['hip-flexor', 30]],
  },
  'shoulders-back': {
    beginner: [['arm-circles', 30], ['cat-cow', 30], ['superman', 20, 2], ['prone-y', 10, 2], ['bird-dog', 10], ['snow-angel', 10], ['childs-pose', 30]],
    intermediate: [['arm-circles', 30], ['prone-w', 12, 2], ['superman', 30, 2], ['prone-y', 14, 2], ['shoulder-tap', 16], ['pike', 10], ['bird-dog', 14], ['childs-pose', 30]],
    advanced: [['arm-circles', 30], ['pike', 14, 2], ['prone-y', 18, 2], ['superman', 45, 2], ['snow-angel', 15], ['shoulder-tap', 24, 2], ['plank-updown', 14], ['childs-pose', 30]],
  },
  'full-body': {
    beginner: [['jumping-jack', 20], ['bw-squat', 12], ['wall-pushup', 12], ['high-knees', 20], ['glute-bridge', 12], ['inchworm', 5], ['plank', 20], ['butt-kicks', 20], ['childs-pose', 30]],
    intermediate: [['jumping-jack', 30], ['high-knees', 30], ['bw-squat', 20], ['pushup', 10], ['climber', 30], ['reverse-lunge', 12], ['inchworm', 8], ['plank-jack', 30], ['plank', 40]],
    advanced: [['jumping-jack', 40], ['burpee', 12, 2], ['squat-jump', 15], ['pushup', 18], ['skater', 20], ['climber', 40, 2], ['plank-jack', 40], ['inchworm', 10], ['plank', 60]],
  },
}

export const REST_SEC = 15

export const focusWorkout = (area: FocusArea, level: ProgramLevel): FocusWorkout | null =>
  W[area]?.[level] ? { area, level, items: W[area][level] } : null

export const areaById = (id: string) => FOCUS_AREAS.find((a) => a.id === id)

/** Rough minutes: 3 s a rep, the listed seconds for timed moves, and the rests. */
export function focusMinutes(w: FocusWorkout, measureOf: (id: string) => LibraryExercise['measure']): number {
  const s = w.items.reduce((a, [id, amount, sets = 1]) => {
    const m = measureOf(id)
    const work = m === 'reps' ? amount * 3 : m === 'sec' ? amount : amount * 60
    return a + sets * (work + REST_SEC)
  }, 0)
  return Math.max(1, Math.round(s / 60))
}

export const focusKey = (area: FocusArea, level: ProgramLevel) => `focus:${area}:${level}`

/** `restSec` overrides the standard rest (the personalised plan passes its own). */
export function focusSession(w: FocusWorkout, id: string, now: number, restSec = REST_SEC): Session {
  const area = areaById(w.area)!
  return {
    id, name: `${area.name} · ${w.level[0].toUpperCase()}${w.level.slice(1)}`, planId: focusKey(w.area, w.level), startedAt: now,
    exercises: w.items.map(([exerciseId, amount, sets = 1]) => ({
      exerciseId, restSec,
      sets: Array.from({ length: sets }, () => ({ weight: 0, reps: amount, done: false })),
    })),
  }
}
