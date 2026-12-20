import { exerciseById, isCustomId } from '../data/exercises'
import { addDays, dayLabel } from '../lib/date'
import type { SetLog, WorkoutLog } from '../types'
import { areasFromText, isAllowed } from './constraints'
import { constraintsFor, scheme, type TrainingInput } from './generator'
import { editExercise, substitutes, swapExercise } from './modify'
import { missedDays, moveProblem, moveSession, nextFreeDay, updateDay } from './schedule'
import type { Adjustment, WeekPlan } from './types'

type Draft = Omit<Adjustment, 'id' | 'status' | 'date'>

interface Performance { workout: WorkoutLog; sets: SetLog[]; weight: number; minReps: number; score: number }

/** Real (non-demo) performances of one exercise, oldest first. */
export function performances(workouts: WorkoutLog[], exerciseId: string): Performance[] {
  return workouts
    .filter((w) => !w.demo)
    .sort((a, b) => a.date.localeCompare(b.date))
    .flatMap((workout) => {
      const sets = workout.exercises.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets.filter((s) => s.done))
      if (!sets.length) return []
      const weight = Math.max(...sets.map((s) => s.weight))
      return [{ workout, sets, weight, minReps: Math.min(...sets.map((s) => s.reps)), score: Math.max(...sets.map((s) => estimate1rm(s))) }]
    })
}

/** Epley estimate for weighted sets; plain reps when unweighted. */
export const estimate1rm = (s: Pick<SetLog, 'weight' | 'reps'>) => (s.weight ? s.weight * (1 + Math.min(s.reps, 15) / 30) : s.reps)

const easyAndPainFree = (w: WorkoutLog) => !!w.feedback && w.feedback.difficulty <= 3 && w.feedback.fatigue <= 3 && !w.feedback.discomfort

/**
 * Progress only with evidence: the last two sessions at the same weight both hit the target reps,
 * and both were reported as manageable and pain-free.
 */
export function overloadFor(input: TrainingInput, exerciseId: string): Draft | null {
  const history = performances(input.workouts, exerciseId)
  const [prev, last] = history.slice(-2)
  if (!last || !prev) return null
  const e = exerciseById(exerciseId)
  const c = constraintsFor(input)
  if (e.custom && !isAllowed(e, c)) return null
  if (c.areas.size && e.stresses.some((a) => c.areas.has(a))) return null
  if ([prev,last].some(p => {
    const note = p.workout.practice?.[exerciseId]
    return note?.assistance || note?.control === 'Unsteady' || note?.feeling === 'Too difficult' || note?.feeling === 'Could not finish'
  })) return null
  if (!easyAndPainFree(prev.workout) || !easyAndPainFree(last.workout)) return null
  if (prev.weight !== last.weight || e.measure === 'min') return null
  const target = e.measure === 'sec' ? 30 : scheme(input.profile.goal, c).reps
  if (prev.minReps < target || last.minReps < target) return null

  const key = `overload:${exerciseId}:${last.workout.id}`
  const why = `You completed at least ${target} ${e.measure === 'sec' ? 'seconds' : 'reps'} on every set in your last two sessions and rated both as manageable.`
  const adult = input.profile.age >= 18
  if (last.weight > 0 && adult) {
    const next = last.weight + (last.weight < 20 ? 1 : 2.5)
    return { key, kind: 'overload', exerciseId, weightKg: next, title: `${e.name}: try ${next} kg`, why }
  }
  const next = last.minReps + (e.measure === 'sec' ? 5 : 1)
  if (next > (e.measure === 'sec' ? 90 : 20)) return null
  return { key, kind: 'overload', exerciseId, reps: next, title: `${e.name}: aim for ${next} ${e.measure}`, why }
}

function deloadFor(input: TrainingInput, exerciseId: string): Draft | null {
  const [prev, last] = performances(input.workouts, exerciseId).slice(-2)
  const e = exerciseById(exerciseId)
  if (!last || !prev || !last.weight || e.measure !== 'reps') return null
  const target = scheme(input.profile.goal, constraintsFor(input)).reps
  const struggled = (p: Performance) => p.minReps < target * 0.7 && (p.workout.feedback?.difficulty ?? 0) >= 4
  if (!struggled(prev) || !struggled(last)) return null
  const next = Math.round(last.weight * 0.9 * 2) / 2
  return { key: `deload:${exerciseId}:${last.workout.id}`, kind: 'deload', exerciseId, weightKg: next, title: `${e.name}: drop to ${next} kg`, why: `The last two sessions felt hard and fell well short of ${target} reps. A little less weight lets you rebuild with good form.` }
}

/** No improvement across the last three sessions compared with the best before them. */
export function plateaued(workouts: WorkoutLog[], exerciseId: string) {
  const history = performances(workouts, exerciseId)
  if (history.length < 5) return false
  const earlier = Math.max(...history.slice(0, -3).map((p) => p.score))
  return history.slice(-3).every((p) => p.score <= earlier)
}

/** All suggestions justified by the data right now. Nothing here changes the plan by itself. */
export function recommendations(input: TrainingInput, plan: WeekPlan | undefined): Draft[] {
  const { today } = input
  const workouts = input.workouts.filter((w) => !w.demo).sort((a, b) => a.date.localeCompare(b.date))
  const out: Draft[] = []
  const c = constraintsFor(input)

  if (plan) {
    // Only the most recent miss is offered, so missed sessions never pile up.
    const missed = missedDays(plan, workouts, today).at(-1)
    if (missed) {
      const to = nextFreeDay(plan, missed.date, workouts, today)
      out.push(
        to
          ? { key: `reschedule:${missed.date}`, kind: 'reschedule', fromDate: missed.date, toDate: to, title: `Move ${missed.session!.title} to ${dayLabel(to)}`, why: `You missed it ${dayLabel(missed.date).toLowerCase()}. ${dayLabel(to)} is free and keeps your rest days.` }
          : { key: `reschedule:${missed.date}`, kind: 'reschedule', fromDate: missed.date, title: `Let ${missed.session!.title} go`, why: 'There is no free day left this week without crowding your recovery. Carry on with the plan rather than doubling up.' },
      )
    }
  }

  const rated = workouts.filter((w) => w.feedback && w.date >= addDays(today, -13)).slice(-3)
  const highRatings: string[] = []
  if (rated.length >= 2) {
    const average = (metric: 'fatigue' | 'difficulty') => rated.reduce((sum, w) => sum + w.feedback![metric], 0) / rated.length
    const fatigue = average('fatigue')
    const difficulty = average('difficulty')
    if (fatigue >= 4) highRatings.push(`fatigue averaged ${Math.round(fatigue * 10) / 10} out of 5`)
    if (difficulty >= 4.5) highRatings.push(`difficulty averaged ${Math.round(difficulty * 10) / 10} out of 5`)
  }
  const tired = highRatings.length > 0
  if (tired) {
    out.push({
      key: `volume-down:${rated.at(-1)!.id}`, kind: 'volume', setsDelta: -1, title: 'Do one set fewer this week',
      why: `Your ${highRatings.join(' and ')} across your last ${rated.length === 2 ? 'two' : 'three'} rated workouts.`,
    })
  }

  const exerciseIds = [...new Set(workouts.slice(-6).flatMap((w) => w.exercises.map((e) => e.exerciseId)))].filter(exerciseById)
  for (const id of exerciseIds) {
    // A previous kit or temporary session is not permission to suggest it again.
    if ((c.training || id.startsWith('tube-') || isCustomId(id)) && !isAllowed(exerciseById(id), c)) continue
    const down = deloadFor(input, id)
    if (down) out.push(down)
    else if (!tired) {
      const up = overloadFor(input, id)
      if (up) out.push(up)
      else if (!isCustomId(id) && plateaued(workouts, id)) {
        const alt = substitutes(id, c)[0]
        if (alt) out.push({ key: `plateau:${id}:${performances(workouts, id).at(-1)!.workout.id}`, kind: 'swap', exerciseId: id, replacementId: alt.id, title: `Swap ${exerciseById(id).name} for ${alt.name}`, why: 'Performance has not improved over your last three sessions. A variation can help you progress again.' })
      }
    }
  }

  const sore = [...workouts].reverse().find((w) => w.date >= addDays(today, -13) && w.feedback?.discomfort)
  if (sore) {
    const areas = areasFromText(sore.feedback!.discomfortNotes)
    out.push({
      key: `discomfort:${sore.id}`, kind: 'recovery', title: 'Take care with that discomfort',
      why: `You reported discomfort after ${sore.name}. ${areas.length ? 'Upcoming sessions can avoid exercises that load that area.' : 'Skip any movement that reproduces it.'} If it persists, see a physiotherapist or doctor.`,
    })
  }

  const trained = new Set(workouts.map((w) => w.date))
  let streak = 0
  for (let d = trained.has(today) ? today : addDays(today, -1); trained.has(d); d = addDays(d, -1)) streak++
  if (streak >= 4) out.push({ key: `rest:${today}`, kind: 'recovery', title: 'Plan a rest day', why: `You have trained ${streak} days in a row. Rest is when your body adapts.` })

  const sleep = input.checkIns.filter((x) => x.date >= addDays(today, -6)).slice(-3)
  if (sleep.length === 3 && sleep.reduce((a, x) => a + x.sleepHours, 0) / 3 < 6) {
    out.push({ key: `sleep:${sleep[2].date}`, kind: 'recovery', title: 'Prioritise sleep', why: 'You reported under 6 hours on average across your last three check-ins. Keep training easy until you catch up.' })
  }
  return out
}

/** Applies an accepted suggestion to today's and future sessions. */
export function applyAdjustment(plan: WeekPlan, a: Adjustment, input: TrainingInput): WeekPlan {
  if (a.kind === 'reschedule' && a.fromDate) {
    if (!a.toDate) return updateDay(plan, a.fromDate, { skipped: true })
    return moveProblem(plan, a.fromDate, a.toDate, input.workouts, input.today) ? plan : moveSession(plan, a.fromDate, a.toDate)
  }
  return {
    ...plan,
    days: plan.days.map((day) => {
      let s = day.session
      if (!s || day.date < input.today) return day
      if (a.kind === 'volume' && a.setsDelta) {
        for (const p of s.exercises) s = editExercise(s, p.exerciseId, { sets: Math.min(5, Math.max(1, p.sets + a.setsDelta)) })
      } else if ((a.kind === 'overload' || a.kind === 'deload') && a.exerciseId) {
        s = { ...s, exercises: s.exercises.map((p) => (p.exerciseId === a.exerciseId ? { ...p, weightKg: a.weightKg ?? p.weightKg, reps: a.reps ?? p.reps } : p)) }
      } else if (a.kind === 'swap' && a.exerciseId && a.replacementId) {
        s = swapExercise(s, a.exerciseId, a.replacementId, input, constraintsFor(input, day.date))
      }
      return { ...day, session: s }
    }),
  }
}

/** A user's own change to a suggested load is allowed, within 10% above the suggestion. */
export function clampModification(a: Adjustment, value: number) {
  const suggested = a.weightKg ?? a.reps ?? 0
  return Math.min(Math.max(0, value), Math.round(suggested * 1.1 * 2) / 2)
}
