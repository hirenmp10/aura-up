/**
 * Which reminders are due right now. Pure and local: nothing is scheduled on a server,
 * so reminders only appear while the app is open.
 */
import { addDays, fromKey, toKey } from '../lib/date'
import type { Data } from '../store/useStore'

export const KINDS = {
  readiness: { label: 'Daily readiness', text: 'Take your 20-second readiness check-in.', to: '/', time: '08:00' },
  workout: { label: 'Scheduled workouts', text: 'You have a workout planned today.', to: '/', time: '17:00' },
  hydration: { label: 'Hydration', text: 'You’re under half your water target.', to: '/nutrition', time: '15:00' },
  meals: { label: 'Meal logging', text: 'No food logged today yet.', to: '/nutrition', time: '20:00' },
  review: { label: 'Weekly progress review (Sundays)', text: 'Your weekly report is ready to review.', to: '/progress', time: '18:00' },
} as const

export type ReminderKind = keyof typeof KINDS

export interface ReminderPrefs {
  items: Record<ReminderKind, { on: boolean; time: string }>
  quietFrom: string
  quietTo: string
  /** also raise a system notification while the app is open */
  notify: boolean
  /** kind → date it was dismissed or notified, so each appears once a day */
  dismissed: Partial<Record<ReminderKind, string>>
  notified: Partial<Record<ReminderKind, string>>
}

export const DEFAULT_REMINDERS: ReminderPrefs = {
  items: Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, { on: false, time: v.time }])) as ReminderPrefs['items'],
  quietFrom: '22:00',
  quietTo: '07:00',
  notify: false,
  dismissed: {},
  notified: {},
}

/** Quiet hours may run past midnight. Equal times mean none. */
export function isQuiet(time: string, from: string, to: string) {
  if (from === to) return false
  return from < to ? time >= from && time < to : time >= from || time < to
}

const clockTime = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

export function dueReminders(d: Data, now: Date): ReminderKind[] {
  const prefs = d.reminders
  const time = clockTime(now)
  if (!d.profile || isQuiet(time, prefs.quietFrom, prefs.quietTo)) return []
  const today = toKey(now)
  const weekday = (now.getDay() + 6) % 7
  const planned = d.weekPlans.flatMap((w) => w.days).find((x) => x.date === today)
  const real = <T extends { date: string; demo?: boolean }>(list: T[]) => list.filter((x) => x.date === today && !x.demo)
  const monday = addDays(today, -weekday)

  const needed: Record<ReminderKind, () => boolean> = {
    readiness: () => !d.checkIns.some((c) => c.date === today),
    workout: () => (planned ? planned.type === 'training' && !planned.movedTo : d.profile!.trainingDays.includes(weekday)) && !real(d.workouts).length && !d.session,
    hydration: () => real(d.water).reduce((a, w) => a + w.ml, 0) < d.targets.waterMl / 2,
    meals: () => !real(d.food).length,
    review: () => fromKey(today).getDay() === 0 && !d.coach.reports.some((r) => r.weekStart === monday),
  }
  return (Object.keys(KINDS) as ReminderKind[]).filter(
    (k) => prefs.items[k].on && time >= prefs.items[k].time && prefs.dismissed[k] !== today && needed[k](),
  )
}
