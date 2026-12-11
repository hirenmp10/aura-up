import { exerciseById, EXERCISES, type LibraryExercise } from '../data/exercises'
import { addDays, fromKey } from '../lib/date'
import type { Goal, Profile, WorkoutLog } from '../types'
import { buildConstraints, isAllowed, recentPainAreas, type Constraints } from './constraints'
import type { Adjustment, CheckIn, Drill, ExercisePrefs, Focus, Pattern, PlannedExercise, PlannedSession, ScheduleDay, WeekPlan } from './types'

export interface TrainingInput {
  profile: Profile
  prefs: ExercisePrefs
  workouts: WorkoutLog[]
  adjustments: Adjustment[]
  checkIns: CheckIn[]
  today: string
}

export const constraintsFor = (i: TrainingInput) =>
  buildConstraints(i.profile, i.prefs, recentPainAreas(i.checkIns, i.workouts, i.today))

const SLOTS: Record<Focus, Pattern[]> = {
  full: ['squat', 'push_h', 'pull_h', 'hinge', 'core', 'push_v', 'lunge'],
  upper: ['push_h', 'pull_h', 'push_v', 'pull_v', 'elbow_flex', 'elbow_ext', 'shoulder_iso'],
  lower: ['squat', 'hinge', 'lunge', 'core', 'squat', 'core'],
  push: ['push_h', 'push_v', 'push_h', 'shoulder_iso', 'elbow_ext', 'core'],
  pull: ['pull_v', 'pull_h', 'hinge', 'elbow_flex', 'pull_h', 'core'],
  legs: ['squat', 'hinge', 'lunge', 'squat', 'core'],
  cardio: ['conditioning', 'core', 'conditioning', 'core', 'conditioning'],
  mobility: ['mobility', 'mobility', 'core', 'mobility', 'mobility', 'mobility', 'mobility'],
}

export const FOCUS_TITLES: Record<Focus, string> = {
  full: 'Full Body', upper: 'Upper Body', lower: 'Lower Body', push: 'Push', pull: 'Pull', legs: 'Legs', cardio: 'Conditioning', mobility: 'Mobility Flow',
}

/** Ordered session types for a week with `n` training days. */
export function weekSplit(goal: Goal, n: number, beginner: boolean): Focus[] {
  const cycle = (list: Focus[]) => Array.from({ length: n }, (_, i) => list[i % list.length])
  if (goal === 'mobility') return cycle(['mobility', 'mobility', 'full'])
  if (goal === 'endurance') return cycle(['cardio', 'full', 'cardio'])
  if (goal === 'lose' || goal === 'maintain') return cycle(['full', 'cardio'])
  if (goal === 'bodyweight' || beginner || n <= 3) return cycle(['full'])
  if (n === 4) return cycle(['upper', 'lower'])
  return cycle(['push', 'pull', 'legs', 'upper', 'lower'])
}

export function scheme(goal: Goal, c: Constraints) {
  const base: Record<Goal, [sets: number, reps: number, rest: number]> = {
    strength: [4, c.level === 'beginner' ? 8 : 5, 150], build: [3, 10, 90], lose: [3, 12, 60], maintain: [3, 10, 75],
    endurance: [3, 15, 45], bodyweight: [3, 12, 60], mobility: [2, 10, 20],
  }
  let [sets, reps, rest] = base[goal] ?? base.maintain
  if (c.intensity === 'light') { sets = Math.max(2, sets - 1); rest += 15 }
  if (c.intensity === 'hard' && c.level !== 'beginner') sets += 1
  if (c.level === 'beginner') sets = Math.min(sets, 3)
  return { sets: Math.min(sets, 5), reps, rest }
}

function prescribe(e: LibraryExercise, goal: Goal, c: Constraints) {
  const s = scheme(goal, c)
  if (e.pattern === 'mobility') return { sets: 2, reps: 40, restSec: 15 }
  if (e.measure === 'sec') return { sets: s.sets, reps: { light: 20, moderate: 30, hard: 40 }[c.intensity], restSec: Math.min(s.rest, 60) }
  if (e.measure === 'min') return { sets: 1, reps: { light: 8, moderate: 12, hard: 18 }[c.intensity], restSec: 60 }
  const isolation = ['elbow_flex', 'elbow_ext', 'shoulder_iso', 'core'].includes(e.pattern)
  return { sets: s.sets, reps: isolation ? Math.max(10, s.reps) : s.reps, restSec: isolation ? Math.min(s.rest, 60) : s.rest }
}

const exerciseSeconds = (p: PlannedExercise) => {
  const measure = exerciseById(p.exerciseId).measure
  const work = measure === 'min' ? p.reps * 60 : measure === 'sec' ? p.reps : 40
  return p.sets * work + (p.sets - 1) * p.restSec + 45
}

export function estimateMinutes(s: Pick<PlannedSession, 'warmup' | 'cooldown' | 'exercises'>) {
  const drills = [...s.warmup, ...s.cooldown].reduce((a, d) => a + d.minutes, 0)
  return Math.round(drills + s.exercises.reduce((a, p) => a + exerciseSeconds(p), 0) / 60)
}

export const sessionMuscles = (list: PlannedExercise[]) => [...new Set(list.map((p) => exerciseById(p.exerciseId).muscle))]

function drills(minutes: number, focus: Focus, c: Constraints) {
  const short = minutes < 30
  const lower = ['full', 'lower', 'legs', 'cardio'].includes(focus)
  const warmup: Drill[] = [
    { name: c.areas.has('knee') || c.areas.has('ankle') ? 'Gentle seated arm and shoulder movement' : 'Easy march or walk', minutes: short ? 2 : 3 },
    { name: lower && !c.areas.has('hip') ? 'Controlled leg swings and hip circles' : c.areas.has('shoulder') ? 'Gentle torso rotations' : 'Arm circles and torso rotations', minutes: short ? 1 : 2 },
  ]
  const cooldown: Drill[] = [
    { name: 'Slow breathing walk', minutes: short ? 1 : 2 },
    { name: lower ? 'Gentle hamstring and hip stretch' : 'Gentle chest and upper-back stretch', minutes: short ? 1 : 2 },
  ]
  return { warmup, cooldown }
}

/** Latest accepted load/rep decision for an exercise, else the last weight actually lifted. */
function plannedLoad(input: TrainingInput, exerciseId: string) {
  const decided = [...input.adjustments].reverse().find(
    (a) => a.exerciseId === exerciseId && (a.kind === 'overload' || a.kind === 'deload') && (a.status === 'accepted' || a.status === 'modified'),
  )
  let lastDate = ''
  let lastWeight = 0
  for (const w of input.workouts) {
    const done = w.demo ? undefined : w.exercises.find((e) => e.exerciseId === exerciseId)?.sets.filter((s) => s.done)
    if (done?.length && w.date >= lastDate) {
      lastDate = w.date
      lastWeight = Math.max(...done.map((s) => s.weight))
    }
  }
  return {
    weightKg: decided?.weightKg !== undefined && decided.resolvedOn! >= lastDate ? decided.weightKg : lastWeight,
    reps: decided?.reps,
  }
}

function pick(pattern: Pattern, c: Constraints, goal: Goal, used: Map<string, number>, inSession: Set<string>) {
  const score = (e: LibraryExercise) =>
    (c.favorites.has(e.id) ? 20 : 0) +
    (e.level === c.level ? 3 : 0) +
    (['build', 'strength'].includes(goal) && e.needs.length ? 5 : 0) -
    (e.id === 'wall-pushup' && c.level !== 'beginner' ? 6 : 0) -
    (used.get(e.id) ?? 0) * 4
  return EXERCISES.filter((e) => e.pattern === pattern && !inSession.has(e.id) && isAllowed(e, c))
    .sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id))[0]
}

function explain(e: LibraryExercise, c: Constraints) {
  if (e.custom) return `Your own exercise for ${e.muscle.toLowerCase()}. The details you entered don’t conflict with your current limits; this isn’t a medical check.`
  const parts = [`Covers your ${e.pattern.replace('_h', ' (horizontal)').replace('_v', ' (vertical)').replace('_', ' ')} work (${e.muscle.toLowerCase()}).`]
  parts.push(e.needs.length ? `You have the equipment: ${e.needs.join(', ').replace('_', ' ')}.` : 'Needs no equipment.')
  parts.push(`Suits ${c.level} level.`)
  if (c.areas.size) parts.push('Does not load the areas you flagged.')
  if (c.favorites.has(e.id)) parts.push('You marked it as a favourite.')
  return parts.join(' ')
}

export function toPlanned(e: LibraryExercise, input: TrainingInput, c: Constraints): PlannedExercise {
  const base = prescribe(e, input.profile.goal, c)
  const load = plannedLoad(input, e.id)
  return { exerciseId: e.id, ...base, reps: load.reps ?? base.reps, weightKg: e.equipment === 'bodyweight' ? 0 : load.weightKg, why: explain(e, c) }
}

export interface SessionOptions { id: string; focus: Focus; minutes?: number; constraints?: Constraints; used?: Map<string, number> }

export function generateSession(input: TrainingInput, { id, focus, minutes, constraints, used = new Map() }: SessionOptions): PlannedSession {
  const c = constraints ?? constraintsFor(input)
  const requested = Number(minutes ?? input.profile.sessionMinutes)
  const target = Number.isFinite(requested) ? Math.min(180, Math.max(10, requested)) : 30
  const { warmup, cooldown } = drills(target, focus, c)
  const cap = c.level === 'beginner' ? 5 : 7
  const chosen: PlannedExercise[] = []
  const inSession = new Set<string>()

  // If a focus has too little safe material, fall back to core, low-impact cardio and mobility.
  for (const pattern of [...SLOTS[focus], 'core', 'conditioning', 'mobility', 'mobility'] as Pattern[]) {
    const fallback = chosen.length >= Math.min(3, cap)
    if (chosen.length >= cap || (fallback && !SLOTS[focus].includes(pattern))) continue
    const e = pick(pattern, c, input.profile.goal, used, inSession)
    if (!e) continue
    const planned = toPlanned(e, input, c)
    if (target <= 30) {
      planned.sets = Math.min(planned.sets, 3)
      planned.restSec = Math.min(planned.restSec, 90)
    }
    const fits = () => estimateMinutes({ warmup, cooldown, exercises: [...chosen, planned] }) <= target
    while (!fits() && chosen.length < 3 && (planned.sets > 1 || (e.measure === 'min' && planned.reps > 3))) {
      if (planned.sets > 1) planned.sets--
      else planned.reps--
    }
    if (!fits() && chosen.length >= 2) continue
    chosen.push(planned)
    inSession.add(e.id)
    used.set(e.id, (used.get(e.id) ?? 0) + 1)
  }

  const notes = [...c.notes]
  if (!chosen.length) notes.push('No exercise is safe with the current limits. Rest today and consider speaking to a professional.')
  const session = { id, focus, title: FOCUS_TITLES[focus], warmup, cooldown, exercises: chosen, notes }
  return { ...session, minutes: estimateMinutes(session), muscles: sessionMuscles(chosen) }
}

export function mondayOf(date: string) {
  return addDays(date, -((fromKey(date).getDay() + 6) % 7))
}

export function planSignature({ profile: p, prefs }: Pick<TrainingInput, 'profile' | 'prefs'>) {
  const limits = [p.avoidAreas, p.okAreas, p.noImpact, p.medicalCondition]
  return JSON.stringify([p.goal, p.experience, [...(p.availableEquipment ?? [])].sort(), p.location, [...(p.trainingDays ?? [])].sort(), p.sessionMinutes, p.intensity, p.limitations, p.age, [...prefs.favorites].sort(), [...prefs.avoided].sort(), ...(limits.some((x) => x !== undefined) ? limits : [])])
}

/** Which weekdays (0 = Monday) to train, thinned evenly if more than is advisable. */
export function trainingWeekdays(preferred: number[] | undefined, max: number) {
  const valid = [...new Set((preferred ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
  const days = valid.length ? valid : [0, 3]
  const limit = Math.min(max, 6)
  if (days.length <= limit) return days
  return Array.from({ length: limit }, (_, i) => days[Math.floor((i * days.length) / limit)])
}

export function generateWeek(input: TrainingInput): WeekPlan {
  const c = constraintsFor(input)
  const weekStart = mondayOf(input.today)
  const weekdays = trainingWeekdays(input.profile.trainingDays, c.maxDays)
  const split = weekSplit(input.profile.goal, weekdays.length, c.level === 'beginner')
  const used = new Map<string, number>()
  const days: ScheduleDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekStart, i)
    const n = weekdays.indexOf(i)
    if (n < 0) return { date, type: weekdays.includes(i - 1) ? 'recovery' : 'rest' }
    return { date, type: 'training', session: generateSession(input, { id: `${weekStart}.${i}`, focus: split[n], constraints: c, used }) }
  })
  return { weekStart, signature: planSignature(input), days }
}
