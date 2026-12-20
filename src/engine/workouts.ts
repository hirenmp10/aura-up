/** Workout templates, custom exercises and scheduling. Pure: each function returns a patch. */
import { exerciseById } from '../data/exercises'
import { addDays } from '../lib/date'
import type { Data } from '../store/useStore'
import type { CustomExercise, ScheduledWorkout, Session, TemplateItem, WorkoutLog, WorkoutTemplate } from '../types'

const clamp = (n: number, min: number, max: number) => (Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min)

export function newItem(exerciseId: string): TemplateItem {
  const measure = exerciseById(exerciseId).measure
  return { exerciseId, sets: 3, reps: measure === 'sec' ? 30 : 10, weightKg: 0, restSec: 90 }
}

/** Why a template can't be saved, or null. */
export function templateProblem(t: WorkoutTemplate) {
  if (!t.name.trim()) return 'Give the workout a name.'
  if (!t.items.length) return 'Add at least one exercise.'
  return null
}

const clean = (t: WorkoutTemplate): WorkoutTemplate => ({
  ...t,
  name: t.name.trim().slice(0, 60),
  items: t.items.slice(0, 30).map((x, i) => ({
    exerciseId: x.exerciseId,
    sets: Math.round(clamp(x.sets, 1, 20)), reps: Math.round(clamp(x.reps, 1, 999)),
    weightKg: exerciseById(x.exerciseId)?.equipment === 'resistance tube' ? 0 : clamp(x.weightKg, 0, 1000), restSec: Math.round(clamp(x.restSec, 0, 900)),
    // The first exercise has nothing above it to link to.
    ...(x.linked && i > 0 ? { linked: true } : {}),
  })),
})

export function saveTemplate(d: Data, t: WorkoutTemplate): Partial<Data> {
  if (templateProblem(t)) return {}
  const next = clean(t)
  const exists = d.templates.some((x) => x.id === next.id)
  return {
    templates: exists ? d.templates.map((x) => (x.id === next.id ? next : x)) : [...d.templates, next],
    scheduled: d.scheduled.map((s) => (s.templateId === next.id ? { ...s, name: next.name } : s)),
  }
}

export function duplicateTemplate(d: Data, id: string, newId: string): Partial<Data> {
  const found = d.templates.find((t) => t.id === id)
  if (!found) return {}
  const copy = { ...found, id: newId, name: `${found.name} (copy)`.slice(0, 60), favorite: false, items: found.items.map((x) => ({ ...x })) }
  return { templates: [...d.templates, copy] }
}

/** Removes the template and its upcoming dates. Completed workouts stay in history. */
export function deleteTemplate(d: Data, id: string, today: string): Partial<Data> {
  return {
    templates: d.templates.filter((t) => t.id !== id),
    scheduled: d.scheduled.filter((s) => s.templateId !== id || s.date < today),
  }
}

export const toggleFavorite = (d: Data, id: string): Partial<Data> => ({
  templates: d.templates.map((t) => (t.id === id ? { ...t, favorite: !t.favorite } : t)),
})

export const sortTemplates = (list: WorkoutTemplate[]) =>
  [...list].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name))

/** Moves one exercise up (-1) or down (+1). */
export function moveItem<T>(items: T[], index: number, by: -1 | 1): T[] {
  const to = index + by
  if (index < 0 || index >= items.length || to < 0 || to >= items.length) return items
  const next = [...items]
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}

/** "Superset" or "Circuit" plus a letter for each linked run; '' for single exercises. */
export function groupLabels(items: { linked?: boolean }[]): string[] {
  const labels = items.map(() => '')
  let letter = 0
  for (let i = 0; i < items.length; ) {
    let end = i + 1
    while (end < items.length && items[end].linked) end++
    if (end - i > 1) {
      const name = `${end - i === 2 ? 'Superset' : 'Circuit'} ${String.fromCharCode(65 + letter++)}`
      labels.fill(name, i, end)
    }
    i = end
  }
  return labels
}

/**
 * Removes exercises without breaking the groups around them: if the first of a superset goes,
 * the next one starts the group instead of joining the exercise above.
 */
export function keepGroups<T extends { linked?: boolean }>(items: T[], keep: (x: T, i: number) => boolean): T[] {
  const out: T[] = []
  let groupStarted = false
  items.forEach((x, i) => {
    if (!x.linked) groupStarted = false
    if (!keep(x, i)) return
    if (x.linked && !groupStarted) {
      const { linked: _, ...alone } = x
      out.push(alone as T)
    } else out.push(x)
    groupStarted = true
  })
  return out
}

export const sessionFromTemplate = (t: WorkoutTemplate, id: string, now: number): Session => ({
  id, name: t.name, planId: `tpl:${t.id}`, startedAt: now,
  exercises: t.items.map((x) => ({
    exerciseId: x.exerciseId, restSec: x.restSec, ...(x.linked && { linked: true }),
    sets: Array.from({ length: x.sets }, () => ({ weight: x.weightKg, reps: x.reps, done: false })),
  })),
})

/** The same exercises, weights and reps as a past workout, all unticked. */
export const sessionFromLog = (w: WorkoutLog, id: string, now: number): Session => ({
  id, name: w.name, ...(w.planId && { planId: w.planId }), startedAt: now,
  exercises: w.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, done: false })) })),
})

export const templateFromLog = (w: WorkoutLog, id: string): WorkoutTemplate => ({
  id, name: w.name,
  items: w.exercises.map((e) => ({
    ...newItem(e.exerciseId), sets: e.sets.length, reps: e.sets[0]?.reps ?? 10, weightKg: Math.max(0, ...e.sets.map((s) => s.weight)),
    ...(e.restSec !== undefined && { restSec: e.restSec }), ...(e.linked && { linked: true }),
  })),
})

export const isScheduledDone = (s: ScheduledWorkout, workouts: WorkoutLog[]) =>
  workouts.some((w) => !w.demo && w.date === s.date && w.planId === `tpl:${s.templateId}`)

export function scheduleTemplate(d: Data, templateId: string, date: string, today: string, id: string, weeks = 1): { patch: Partial<Data>; error: string | null } {
  const t = d.templates.find((x) => x.id === templateId)
  if (!t) return { patch: {}, error: 'That workout no longer exists.' }
  if (!date || date < today) return { patch: {}, error: 'Pick today or a future date.' }
  const added = Array.from({ length: Math.round(clamp(weeks, 1, 12)) }, (_, i) => ({ id: `${id}-${i}`, date: addDays(date, 7 * i), templateId, name: t.name }))
    .filter((a) => !d.scheduled.some((s) => s.date === a.date && s.templateId === templateId))
  if (!added.length) return { patch: {}, error: 'Already scheduled then.' }
  return { patch: { scheduled: [...d.scheduled, ...added].sort((a, b) => a.date.localeCompare(b.date)) }, error: null }
}

export function moveScheduled(d: Data, id: string, to: string, today: string): { patch: Partial<Data>; error: string | null } {
  const s = d.scheduled.find((x) => x.id === id)
  if (!s) return { patch: {}, error: 'Not found.' }
  if (isScheduledDone(s, d.workouts)) return { patch: {}, error: 'That session is already done.' }
  if (!to || to < today) return { patch: {}, error: 'Pick today or a future date.' }
  if (d.scheduled.some((x) => x.id !== id && x.date === to && x.templateId === s.templateId)) return { patch: {}, error: 'Already scheduled then.' }
  return { patch: { scheduled: d.scheduled.map((x) => (x.id === id ? { ...x, date: to } : x)).sort((a, b) => a.date.localeCompare(b.date)) }, error: null }
}

export const unschedule = (d: Data, id: string): Partial<Data> => ({ scheduled: d.scheduled.filter((s) => s.id !== id) })

export function saveCustomExercise(d: Data, e: CustomExercise): { patch: Partial<Data>; error: string | null } {
  const name = e.name.trim().slice(0, 60)
  if (!name) return { patch: {}, error: 'Name the exercise.' }
  if (d.customExercises.some((x) => !x.archived && x.id !== e.id && x.name.toLowerCase() === name.toLowerCase())) {
    return { patch: {}, error: 'You already have an exercise with that name.' }
  }
  return { patch: { customExercises: [...d.customExercises.filter((x) => x.id !== e.id), { ...e, name }] }, error: null }
}

export const archiveCustomExercise = (d: Data, id: string): Partial<Data> => ({
  customExercises: d.customExercises.map((e) => (e.id === id ? { ...e, archived: true } : e)),
})
