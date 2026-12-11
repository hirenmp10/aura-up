import type { BodyPart, MeasureGoal, Measurement, WeightEntry, WeightUnit } from '../types'

export const BODY_PARTS: Record<BodyPart, string> = {
  waist: 'Waist', chest: 'Chest', hips: 'Hips', arms: 'Arms', thighs: 'Thighs', shoulders: 'Shoulders', calves: 'Calves',
}
export const PART_IDS = Object.keys(BODY_PARTS) as BodyPart[]

const CM_PER_IN = 2.54
const round = (n: number) => Math.round(n * 10) / 10
/** Length unit follows the weight unit: kg users see cm, lb users see inches. */
export const lengthUnit = (unit: WeightUnit) => (unit === 'lb' ? 'in' : 'cm')
export const toLength = (cm: number, unit: WeightUnit) => round(unit === 'lb' ? cm / CM_PER_IN : cm)
export const fromLength = (v: number, unit: WeightUnit) => Math.round((unit === 'lb' ? v * CM_PER_IN : v) * 100) / 100

/** Body measurements outside this range are almost certainly typing mistakes. */
export const validCm = (cm: number) => Number.isFinite(cm) && cm >= 10 && cm <= 300

/** Merges new values into that date's entry. Invalid values are ignored. */
export function saveMeasurement(list: Measurement[], date: string, values: Measurement['values']): Measurement[] {
  const valid = Object.fromEntries(Object.entries(values).filter(([, v]) => validCm(v as number)))
  if (!date || !Object.keys(valid).length) return list
  const old = list.find((m) => m.date === date)
  return [...list.filter((m) => m.date !== date), { date, values: { ...old?.values, ...valid } }].sort((a, b) => a.date.localeCompare(b.date))
}

export type Metric = BodyPart | 'weight'

/** Values for one metric in a date range, oldest first. Weight is in kg, lengths in cm. */
export function series(measurements: Measurement[], weights: WeightEntry[], metric: Metric, from = '', to = '9999') {
  const all = metric === 'weight'
    ? weights.filter((w) => !w.demo).map((w) => ({ date: w.date, value: w.kg }))
    : measurements.flatMap((m) => (m.values[metric] === undefined ? [] : [{ date: m.date, value: m.values[metric]! }]))
  return all.filter((x) => x.date >= from && x.date <= to).sort((a, b) => a.date.localeCompare(b.date))
}

/** First against last in the range; null with fewer than two entries. */
export function change(points: { date: string; value: number }[]) {
  if (points.length < 2) return null
  const first = points[0]
  const last = points[points.length - 1]
  return { first, last, delta: round(last.value - first.value) }
}

export function goalStatus(goal: MeasureGoal, list: Measurement[]) {
  const latest = series(list, [], goal.part).at(-1)?.value ?? goal.startCm
  const total = goal.targetCm - goal.startCm
  const pct = Math.abs(total) < 0.5 ? 100 : Math.round(Math.min(1, Math.max(0, (latest - goal.startCm) / total)) * 100)
  return { latest, pct, reached: total >= 0 ? latest >= goal.targetCm : latest <= goal.targetCm }
}
