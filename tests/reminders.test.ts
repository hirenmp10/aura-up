import { describe, expect, it } from 'vitest'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { DEFAULT_REMINDERS, dueReminders, isQuiet, KINDS, type ReminderKind, type ReminderPrefs } from '../src/engine/reminders'
import { initial, upgradeData, type Data } from '../src/store/useStore'

const allOn = (): ReminderPrefs['items'] =>
  Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, { on: true, time: v.time }])) as ReminderPrefs['items']
const data = (over: Partial<ReminderPrefs> = {}): Data => ({
  ...initial,
  profile: { ...DEFAULT_PROFILE, trainingDays: [0, 2, 4] },
  reminders: { ...DEFAULT_REMINDERS, items: allOn(), ...over },
})
// 5 January 2026 is a Monday; 11 January a Sunday.
const monday = (h: number) => new Date(2026, 0, 5, h, 30)
const sunday = new Date(2026, 0, 11, 21, 0)

describe('reminders', () => {
  it('are all off until the user turns them on', () => {
    expect(dueReminders({ ...data(), reminders: DEFAULT_REMINDERS }, monday(21))).toEqual([])
    expect(DEFAULT_REMINDERS.notify).toBe(false)
  })

  it('appear from their set time, only while still needed', () => {
    expect(dueReminders(data(), monday(8))).toEqual(['readiness'])
    expect(dueReminders(data(), monday(20))).toEqual<ReminderKind[]>(['readiness', 'workout', 'hydration', 'meals'])
    const done: Data = {
      ...data(),
      water: [{ id: 'w', date: '2026-01-05', ml: 2000 }],
      food: [{ id: 'f', date: '2026-01-05', meal: 'Lunch', name: 'x', serving: '1', qty: 1, kcal: 1, protein: 0, carbs: 0, fat: 0 }],
      workouts: [{ id: 's', date: '2026-01-05', name: 'x', durationMin: 30, exercises: [] }],
      checkIns: [{ date: '2026-01-05', sleepHours: 8, sleepQuality: 4, energy: 4, soreness: 2, stress: 2, motivation: 4, painAreas: [], redFlag: false }],
    }
    expect(dueReminders(done, monday(20))).toEqual([])
  })

  it('respect quiet hours, including past midnight', () => {
    expect(isQuiet('23:00', '22:00', '07:00')).toBe(true)
    expect(isQuiet('06:59', '22:00', '07:00')).toBe(true)
    expect(isQuiet('07:00', '22:00', '07:00')).toBe(false)
    expect(isQuiet('13:00', '12:00', '14:00')).toBe(true)
    expect(dueReminders(data(), monday(22))).toEqual([])
  })

  it('stay dismissed for the day', () => {
    expect(dueReminders(data({ dismissed: { readiness: '2026-01-05' } }), monday(8))).toEqual([])
    expect(dueReminders(data({ dismissed: { readiness: '2026-01-04' } }), monday(8))).toEqual(['readiness'])
  })

  it('offer the weekly review on Sundays only, and no workout on rest days', () => {
    expect(dueReminders(data(), sunday)).toContain('review')
    expect(dueReminders(data(), sunday)).not.toContain('workout')
    expect(dueReminders(data(), monday(20))).not.toContain('review')
  })

  it('are added to data saved by older versions', () => {
    expect(upgradeData({ profile: DEFAULT_PROFILE }).reminders).toEqual(DEFAULT_REMINDERS)
  })
})
