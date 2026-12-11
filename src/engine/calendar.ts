/** Everything that happened, or is planned, on a date. All dates are local YYYY-MM-DD keys. */
import { addDays, fromKey, toKey } from '../lib/date'
import type { Data } from '../store/useStore'
import { mondayOf } from './generator'
import { isDone } from './schedule'
import { recordEvents } from './strength'
import { isScheduledDone } from './workouts'

/** Whole weeks (Monday first) covering the month of `date`. */
export function monthGrid(date: string): string[] {
  const d = fromKey(date)
  const first = toKey(new Date(d.getFullYear(), d.getMonth(), 1))
  const last = toKey(new Date(d.getFullYear(), d.getMonth() + 1, 0))
  const days: string[] = []
  for (let k = mondayOf(first); k <= last || days.length % 7; k = addDays(k, 1)) days.push(k)
  return days
}

export const weekGrid = (date: string) => Array.from({ length: 7 }, (_, i) => addDays(mondayOf(date), i))

export function shiftMonth(date: string, by: number) {
  const d = fromKey(date)
  return toKey(new Date(d.getFullYear(), d.getMonth() + by, 1))
}

export function calendarDays(d: Data, dates: string[], today: string) {
  const prs = recordEvents(d.workouts)
  const planned = new Map(d.weekPlans.flatMap((w) => w.days).map((x) => [x.date, x]))
  return dates.map((date) => {
    const workouts = d.workouts.filter((w) => w.date === date)
    const scheduled = d.scheduled.filter((s) => s.date === date).map((s) => ({ ...s, done: isScheduledDone(s, d.workouts) }))
    const day = planned.get(date)
    const plan = day?.type === 'training' && !day.movedTo && !day.skipped ? { title: day.session?.title ?? 'Training', done: isDone(day, d.workouts) } : null
    const food = d.food.filter((f) => f.date === date)
    const open = [...(plan && !plan.done ? [plan.title] : []), ...scheduled.filter((s) => !s.done).map((s) => s.name)]
    return {
      date, workouts, scheduled, plan,
      planned: date >= today ? open : [],
      missed: date < today ? open : [],
      rest: !!day && day.type !== 'training' && !workouts.length && !scheduled.length,
      kcal: food.length ? Math.round(food.reduce((a, f) => a + f.kcal, 0)) : null,
      records: prs.filter((r) => r.date === date),
      checkIn: d.checkIns.find((c) => c.date === date) ?? null,
      weight: d.weights.find((w) => w.date === date) ?? null,
    }
  })
}
