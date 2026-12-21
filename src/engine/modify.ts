import { customLibrary, exerciseById, TRAINING_LIBRARY } from '../data/exercises'
import { isAllowed, type Constraints } from './constraints'
import { estimateMinutes, generateSession, sessionMuscles, toPlanned, type TrainingInput } from './generator'
import type { Focus, PlannedExercise, PlannedSession } from './types'
import { keepGroups } from './workouts'

const rebuild = (s: PlannedSession, list: PlannedExercise[], note?: string): PlannedSession => {
  // A superset needs a partner above it; a leading half keeps its own rest again.
  const exercises = list.map((p, i) => {
    if (p.linked && i === 0) { const { linked: _, ...alone } = p; return alone }
    return p
  })
  const next = { ...s, exercises, notes: note ? [...s.notes.filter((n) => n !== note), note] : s.notes }
  return { ...next, minutes: estimateMinutes(next), muscles: sessionMuscles(exercises) }
}

/** Fits a session into `minutes` by trimming sets, then exercises, keeping the earliest (main) lifts. */
export function shorten(s: PlannedSession, minutes: number): PlannedSession {
  const target = Math.min(180, Math.max(10, minutes || 15))
  const warmup = s.warmup.map((d) => ({ ...d, minutes: target < 30 ? 1 : d.minutes }))
  const cooldown = s.cooldown.map((d) => ({ ...d, minutes: target < 30 ? 1 : d.minutes }))
  let list = s.exercises.map((p) => ({ ...p, restSec: target < 30 ? Math.min(p.restSec, 60) : p.restSec }))
  const over = () => estimateMinutes({ warmup, cooldown, exercises: list }) > target
  while (over()) {
    const widest = Math.max(...list.map((p) => p.sets))
    if (widest > 2) list = list.map((p) => (p.sets === widest ? { ...p, sets: p.sets - 1 } : p))
    else if (list.length > 2) list = list.slice(0, -1)
    else if (widest > 1) list = list.map((p) => ({ ...p, sets: 1 }))
    else {
      const long = list.find((p) => exerciseById(p.exerciseId).measure === 'min' && p.reps > 3)
      if (long) list = list.map((p) => (p === long ? { ...p, reps: p.reps - 1 } : p))
      else if (list.length > 1) list = list.slice(0, -1)
      else break
    }
  }
  return rebuild({ ...s, warmup, cooldown }, list, `Shortened to about ${target} minutes.`)
}

/** One set fewer, longer rests, about 10% less weight. */
export function makeEasier(s: PlannedSession): PlannedSession {
  return rebuild(s, s.exercises.map((p) => ({
    ...p,
    sets: Math.max(1, p.sets - 1),
    restSec: p.restSec + 30,
    weightKg: p.weightKg ? Math.round(p.weightKg * 0.9 * 2) / 2 : 0,
  })), 'Made easier: one set fewer, longer rest, lighter weight.')
}

/** Bodyweight, tube or external load: a dumbbell press is a closer swap for a barbell press than a push-up. */
const load = (e: { equipment: string }) => (e.equipment === 'bodyweight' ? 0 : e.equipment === 'resistance tube' ? 1 : 2)

/** Replacements that pass the limit checks: same movement pattern first, then same muscle, then the same kind of load. */
export function substitutes(exerciseId: string, c: Constraints, exclude: string[] = []) {
  const from = exerciseById(exerciseId)
  const rank = (e: (typeof TRAINING_LIBRARY)[number]) => (!from.custom && !e.custom && e.pattern === from.pattern ? 2 : e.muscle === from.muscle ? 1 : 0)
  return [...TRAINING_LIBRARY, ...customLibrary()].filter((e) => e.id !== exerciseId && !exclude.includes(e.id) && rank(e) > 0 && isAllowed(e, c)).sort(
    (a, b) => rank(b) - rank(a) || Number(!!a.custom) - Number(!!b.custom) || Number(load(b) === load(from)) - Number(load(a) === load(from)) || a.id.localeCompare(b.id),
  )
}

export function swapExercise(s: PlannedSession, exerciseId: string, replacementId: string, input: TrainingInput, c: Constraints): PlannedSession {
  const replacement = exerciseById(replacementId)
  if (!replacement || !isAllowed(replacement, c) || s.exercises.some((p) => p.exerciseId === replacementId)) return s
  return rebuild(s, s.exercises.map((p) => (p.exerciseId === exerciseId
    ? { ...toPlanned(replacement, input, c), ...(p.linked && { linked: true }) } : p)))
}

/** Replaces anything the constraints now forbid; drops it if there is no safe substitute. */
export function makeSafe(s: PlannedSession, input: TrainingInput, c: Constraints): PlannedSession {
  const out: PlannedExercise[] = []
  let changed = 0
  for (const p of s.exercises) {
    if (isAllowed(exerciseById(p.exerciseId), c)) { out.push(p); continue }
    changed++
    const taken = [...s.exercises.map((x) => x.exerciseId), ...out.map((x) => x.exerciseId)]
    const sub = substitutes(p.exerciseId, c, taken)[0]
    if (sub) out.push({ ...toPlanned(sub, input, c), ...(p.linked && { linked: true }) })
  }
  return changed ? rebuild(s, out, `Swapped or removed ${changed} exercise${changed > 1 ? 's' : ''} that no longer fit your limits or equipment.`) : s
}

export function withoutEquipment(s: PlannedSession, input: TrainingInput, c: Constraints): PlannedSession {
  const next = generateSession(input, { id: s.id, focus: s.focus, minutes: s.minutes, constraints: { ...c, equipment: new Set() } })
  return { ...next, notes: [...next.notes, 'Rebuilt with no equipment.'] }
}

export function changeFocus(s: PlannedSession, focus: Focus, input: TrainingInput, c: Constraints): PlannedSession {
  return generateSession(input, { id: s.id, focus, constraints: c })
}

export function editExercise(s: PlannedSession, exerciseId: string, patch: Partial<Pick<PlannedExercise, 'sets' | 'reps'>>): PlannedSession {
  return rebuild(s, s.exercises.map((p) => (p.exerciseId === exerciseId ? { ...p, ...patch } : p)))
}

export const removeExercise = (s: PlannedSession, exerciseId: string) => rebuild(s, keepGroups(s.exercises, (p) => p.exerciseId !== exerciseId))

/**
 * One set more (up to the level's cap) and 15 s less rest (never under 30 s).
 * Weights are left alone: a heavier load needs logged evidence, not a button press.
 */
export function makeHarder(s: PlannedSession, c: Pick<Constraints, 'level'>): PlannedSession {
  const cap = c.level === 'beginner' ? 3 : c.level === 'intermediate' ? 4 : 5
  const list = s.exercises.map((p) => {
    const e = exerciseById(p.exerciseId)
    if (e.pattern === 'mobility' || e.measure === 'min') return p
    return { ...p, sets: Math.min(cap, p.sets + 1), restSec: Math.max(30, p.restSec - 15) }
  })
  if (list.every((p, i) => p.sets === s.exercises[i].sets && p.restSec === s.exercises[i].restSec)) return s
  return rebuild(s, list, `Made harder: one more set (up to ${cap} for your level), shorter rest. Weights unchanged.`)
}
