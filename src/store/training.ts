/** Pure state transitions for the training engine. The store wraps these. */
import { applyAdjustment, clampModification, recommendations } from '../engine/adaptive'
import { constraintsFor, generateWeek, mondayOf, planSignature, type TrainingInput } from '../engine/generator'
import { makeSafe } from '../engine/modify'
import { moveProblem, moveSession, updateDay } from '../engine/schedule'
import type { Adjustment, PlannedSession, WeekPlan } from '../engine/types'
import { todayKey } from '../lib/date'
import type { Session } from '../types'
import type { Data } from './useStore'

export function trainingInput(d: Data, today = todayKey()): TrainingInput | null {
  if (!d.profile) return null
  return {
    profile: d.profile, prefs: d.exercisePrefs, adjustments: d.adjustments, checkIns: d.checkIns, today,
    workouts: d.workouts.filter((w) => !w.demo),
  }
}

export const currentPlan = (d: Pick<Data, 'weekPlans'>, today = todayKey()) => d.weekPlans.find((p) => p.weekStart === mondayOf(today))

const putPlan = (d: Data, plan: WeekPlan): Pick<Data, 'weekPlans'> => ({
  weekPlans: [...d.weekPlans.filter((p) => p.weekStart !== plan.weekStart), plan].sort((a, b) => a.weekStart.localeCompare(b.weekStart)).slice(-12),
})

export interface Conflict {
  date: string
  /** exercises that no longer fit the user's limits or equipment */
  removed: string[]
  added: string[]
  resolved: PlannedSession
}

/** Edited days whose exercises are no longer allowed. Nothing is changed here. */
export function planConflicts(d: Data, plan: WeekPlan | undefined, today = todayKey()): Conflict[] {
  const input = trainingInput(d, today)
  if (!input || !plan) return []
  return plan.days.flatMap((day) => {
    if (!day.edited || !day.session || day.movedTo || day.date < today) return []
    const resolved = makeSafe(day.session, input, constraintsFor(input, day.date))
    if (resolved === day.session) return []
    const before = day.session.exercises.map((x) => x.exerciseId)
    const after = resolved.exercises.map((x) => x.exerciseId)
    return [{ date: day.date, resolved, removed: before.filter((x) => !after.includes(x)), added: after.filter((x) => !before.includes(x)) }]
  })
}

/**
 * Builds this week afresh from today. Edited, moved and skipped days are kept unless
 * `discardEdits`; accepted set-count changes and swaps are applied to the new sessions.
 */
export function regenerate(d: Data, today = todayKey(), discardEdits = false): WeekPlan | null {
  const input = trainingInput(d, today)
  if (!input) return null
  const existing = currentPlan(d, today)
  let fresh = generateWeek(input)
  for (const a of d.adjustments) {
    if ((a.kind === 'volume' || a.kind === 'swap') && (a.status === 'accepted' || a.status === 'modified') && (a.resolvedOn ?? '') >= fresh.weekStart) {
      fresh = applyAdjustment(fresh, a, input)
    }
  }
  const days = fresh.days.map((day) => {
    const old = existing?.days.find((x) => x.date === day.date)
    if (day.date < today) {
      if (existing) return old ?? day
      // The very first plan must not count earlier days as missed.
      return d.weekPlans.length || day.type !== 'training' ? day : { ...day, skipped: true }
    }
    return old && !discardEdits && (old.edited || old.movedTo || old.skipped) ? old : day
  })
  return { ...fresh, days }
}

/** Creates this week's plan, or updates it when the profile changed. */
export function ensurePlan(d: Data, today = todayKey()): Partial<Data> {
  const input = trainingInput(d, today)
  if (!input) return {}
  const existing = currentPlan(d, today)
  if (existing && existing.signature === planSignature(input)) return {}
  return putPlan(d, regenerate(d, today)!)
}

export function rebuildPlan(d: Data, discardEdits: boolean, today = todayKey()): Partial<Data> {
  let plan = regenerate(d, today, discardEdits)
  if (!plan) return {}
  for (const x of planConflicts(d, plan, today)) plan = updateDay(plan, x.date, { session: x.resolved })
  return putPlan(d, plan)
}

export function setDaySession(d: Data, date: string, session: PlannedSession): Partial<Data> {
  const plan = currentPlan(d, date)
  return plan ? putPlan(d, updateDay(plan, date, { type: 'training', session, movedTo: undefined, skipped: false, edited: true })) : {}
}

export function reschedule(d: Data, from: string, to: string, today = todayKey()): { patch: Partial<Data>; error: string | null } {
  const plan = currentPlan(d, today)
  if (!plan) return { patch: {}, error: 'No plan yet.' }
  const error = moveProblem(plan, from, to, d.workouts, today)
  return { patch: error ? {} : putPlan(d, moveSession(plan, from, to)), error }
}

/** Adds newly justified suggestions and retires pending ones whose evidence is gone. */
export function refreshAdjustments(d: Data, today = todayKey()): Partial<Data> {
  const input = trainingInput(d, today)
  if (!input) return {}
  const drafts = recommendations(input, currentPlan(d, today))
  const wanted = new Set(drafts.map((x) => x.key))
  const kept = d.adjustments.filter((a) => a.status !== 'pending' || wanted.has(a.key))
  const known = new Set(kept.map((a) => a.key))
  const added: Adjustment[] = drafts.filter((x) => !known.has(x.key)).map((x) => ({ ...x, id: x.key, date: today, status: 'pending' }))
  // The latest workout ID can stay the same while the ratings behind the average change.
  const volume = drafts.find((x) => x.kind === 'volume')
  const stale = volume ? kept.findIndex((a) => a.status === 'pending' && a.key === volume.key && a.why !== volume.why) : -1
  if (volume && stale >= 0) kept[stale] = { ...kept[stale], why: volume.why }
  return added.length || kept.length !== d.adjustments.length || stale >= 0 ? { adjustments: [...kept, ...added].slice(-100) } : {}
}

export function resolveAdjustment(d: Data, id: string, decision: 'accepted' | 'rejected', modified?: number, today = todayKey()): Partial<Data> {
  const found = d.adjustments.find((a) => a.id === id && a.status === 'pending')
  const input = trainingInput(d, today)
  if (!found || !input) return {}
  let next: Adjustment = { ...found, status: decision, resolvedOn: today }
  if (decision === 'accepted' && modified !== undefined) {
    const value = clampModification(found, modified)
    next = { ...next, status: 'modified', ...(found.weightKg !== undefined ? { weightKg: value } : { reps: Math.max(1, Math.round(value)) }) }
  }
  const adjustments = d.adjustments.map((a) => (a.id === id ? next : a))
  const plan = currentPlan(d, today)
  return { adjustments, ...(decision === 'accepted' && plan ? putPlan(d, applyAdjustment(plan, next, { ...input, adjustments })) : {}) }
}

export const toActiveSession = (s: PlannedSession): Session => ({
  name: s.title,
  planId: `gen:${s.id}`,
  startedAt: Date.now(),
  exercises: s.exercises.map((p) => ({
    exerciseId: p.exerciseId,
    restSec: p.restSec,
    ...(p.linked && { linked: true }),
    sets: Array.from({ length: p.sets }, () => ({ weight: p.weightKg, reps: p.reps, done: false })),
  })),
})
