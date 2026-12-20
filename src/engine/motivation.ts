/**
 * Encouragement that never punishes rest. Streaks count weeks that met the user's own weekly target,
 * so a planned rest day, or a week still in progress, never breaks one. Sample data never counts.
 */
import { addDays } from '../lib/date'
import type { WorkoutLog } from '../types'
import { mondayOf } from './generator'
import { isDone } from './schedule'
import type { WeekPlan } from './types'

const daysIn = (workouts: WorkoutLog[], start: string, end: string) =>
  new Set(workouts.filter((w) => !w.demo && w.date >= start && w.date <= end).map((w) => w.date)).size

/** Weeks in a row that met the target, ending with the current week if it is already met, else last week. */
export function weekStreak(workouts: WorkoutLog[], targetDays: number, today: string) {
  const target = Math.max(1, Math.min(7, targetDays || 1))
  const thisWeek = mondayOf(today)
  const doneThisWeek = daysIn(workouts, thisWeek, today)
  let count = doneThisWeek >= target ? 1 : 0
  for (let start = addDays(thisWeek, -7); count < 520; start = addDays(start, -7)) {
    if (daysIn(workouts, start, addDays(start, 6)) < target) break
    count++
  }
  return { weeks: count, thisWeek: doneThisWeek, target, metThisWeek: doneThisWeek >= target }
}

/** The longest run of weeks that met the target, so an earned badge never locks again. */
export function bestWeekStreak(workouts: WorkoutLog[], targetDays: number) {
  const target = Math.max(1, Math.min(7, targetDays || 1))
  const perWeek = new Map<string, Set<string>>()
  for (const w of workouts) if (!w.demo) perWeek.set(mondayOf(w.date), (perWeek.get(mondayOf(w.date)) ?? new Set()).add(w.date))
  const met = [...perWeek].filter(([, days]) => days.size >= target).map(([start]) => start).sort()
  let best = 0
  let run = 0
  met.forEach((start, i) => {
    run = i && addDays(met[i - 1], 7) === start ? run + 1 : 1
    best = Math.max(best, run)
  })
  return best
}

/** The next planned training day that isn't done, moved or skipped (today counts until it's done). */
export function nextWorkout(plan: WeekPlan | undefined, workouts: WorkoutLog[], today: string) {
  return plan?.days.find((d) => d.date >= today && d.type === 'training' && d.session && !d.movedTo && !d.skipped && !isDone(d, workouts)) ?? null
}
