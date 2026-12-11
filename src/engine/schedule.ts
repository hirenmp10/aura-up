import { addDays, dayLabel } from '../lib/date'
import type { WorkoutLog } from '../types'
import type { ScheduleDay, WeekPlan } from './types'

const MAX_IN_A_ROW = 3

export const isDone = (day: ScheduleDay, workouts: WorkoutLog[]) => workouts.some((w) => !w.demo && w.date === day.date)

/** Past training days this week with nothing logged and not already dealt with. */
export function missedDays(plan: WeekPlan, workouts: WorkoutLog[], today: string, since = plan.weekStart) {
  return plan.days.filter((d) => d.type === 'training' && d.session && d.date < today && d.date >= since && !d.movedTo && !d.skipped && !isDone(d, workouts))
}

/** Why a session cannot move to `to`, or null if it can. One session per day, never more than three days running. */
export function moveProblem(plan: WeekPlan, from: string, to: string, workouts: WorkoutLog[], today: string): string | null {
  const source = plan.days.find((d) => d.date === from)
  const target = plan.days.find((d) => d.date === to)
  if (!source?.session || source.movedTo) return 'There is no session to move from that day.'
  if (!target) return 'Pick a day in this week.'
  if (to < today) return 'That day has passed.'
  if (to === from) return 'It is already on that day.'
  if (target.type === 'training' && !target.movedTo && !target.skipped) return `${dayLabel(to)} already has a session. Two in one day would be too much.`
  if (isDone(target, workouts)) return 'You already trained that day.'
  const training = (date: string) => {
    if (date === to) return true
    if (date === from) return false
    const d = plan.days.find((x) => x.date === date)
    return !!d && (isDone(d, workouts) || (d.type === 'training' && !d.movedTo && !d.skipped && date >= today))
  }
  let run = 1
  for (let d = addDays(to, -1); training(d); d = addDays(d, -1)) run++
  for (let d = addDays(to, 1); training(d); d = addDays(d, 1)) run++
  return run > MAX_IN_A_ROW ? `That would make ${run} training days in a row. Keep a rest day.` : null
}

/** First day this week that can take the session, or undefined. */
export const nextFreeDay = (plan: WeekPlan, from: string, workouts: WorkoutLog[], today: string) =>
  plan.days.find((d) => !moveProblem(plan, from, d.date, workouts, today))?.date

export function moveSession(plan: WeekPlan, from: string, to: string): WeekPlan {
  const source = plan.days.find((d) => d.date === from)!
  return {
    ...plan,
    days: plan.days.map((d) => {
      if (d.date === from) return { date: d.date, type: 'rest' as const, movedTo: to }
      if (d.date === to) return { date: d.date, type: 'training' as const, session: source.session, edited: true }
      return d
    }),
  }
}

export const updateDay = (plan: WeekPlan, date: string, patch: Partial<ScheduleDay>): WeekPlan => ({
  ...plan,
  days: plan.days.map((d) => (d.date === date ? { ...d, ...patch } : d)),
})
