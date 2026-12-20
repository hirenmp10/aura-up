/** Weekly report. Every number is calculated here from recorded data; demo records are left out. */
import { exerciseById } from '../data/exercises'
import { doneSets, sumFood, workoutVolume } from '../lib/calc'
import { addDays } from '../lib/date'
import { estimateNutrition } from '../nutrition/estimate'
import type { Data } from '../store/useStore'
import { performances } from './adaptive'
import { personalRecords } from './analytics'
import { mondayOf } from './generator'
import { readiness } from './readiness'

export interface WeeklyReport {
  weekStart: string
  weekEnd: string
  consistency: { days: number; target: number; plannedDone: number | null; plannedDue: number | null }
  training: { workouts: number; minutes: number; sets: number; volumeKg: number; previousVolumeKg: number }
  strength: { exerciseId: string; before: number; after: number; unit: 'kg' | 'reps' | 'sec' }[]
  muscles: { muscle: string; sets: number }[]
  untrained: string[]
  nutrition: { loggedDays: number; avgProtein: number | null; proteinTarget: number; proteinDaysMet: number; avgKcal: number | null; avgWaterMl: number | null }
  recovery: { checkIns: number; avgSleep: number | null; previousSleep: number | null; avgReadiness: number | null; avgFatigue: number | null }
  records: { exerciseId: string; type: string; value: number }[]
  priorities: string[]
}

const MAJOR = ['Chest', 'Back', 'Legs', 'Shoulders', 'Core']
const avg = (list: number[], digits = 0) => (list.length ? Number((list.reduce((a, b) => a + b, 0) / list.length).toFixed(digits)) : null)

export function weeklyReport(d: Data, today: string): WeeklyReport {
  const weekStart = mondayOf(today)
  const weekEnd = addDays(weekStart, 6)
  const prevStart = addDays(weekStart, -7)
  const inWeek = <T extends { date: string }>(list: T[], from = weekStart) => list.filter((x) => x.date >= from && x.date <= addDays(from, 6) && x.date <= today)
  const real = <T extends { demo?: boolean }>(list: T[]) => list.filter((x) => !x.demo)

  const all = real(d.workouts)
  const workouts = inWeek(all)
  const volume = (list: typeof all) => Math.round(list.reduce((n, w) => n + workoutVolume(w), 0))
  const days = new Set(workouts.map((w) => w.date)).size
  const target = d.profile?.daysPerWeek ?? 3
  const plan = d.weekPlans.find((p) => p.weekStart === weekStart)
  const due = plan?.days.filter((x) => x.type === 'training' && !x.movedTo && !x.skipped && x.date <= today) ?? []

  const muscles = new Map<string, number>()
  for (const w of workouts) {
    for (const e of w.exercises) {
      const m = exerciseById(e.exerciseId)?.muscle
      if (m && e.sets.some(s => s.done)) muscles.set(m, (muscles.get(m) ?? 0) + e.sets.filter((s) => s.done).length)
    }
  }

  // Best set this week against the best set before it, for exercises done in both.
  const strength: WeeklyReport['strength'] = []
  for (const id of new Set(workouts.flatMap((w) => w.exercises.map((e) => e.exerciseId)))) {
    const exercise = exerciseById(id)
    if (!exercise || exercise.measure === 'min') continue
    const history = performances(all, id)
    const weighted = history.some((p) => p.weight > 0)
    const best = (from: string, to: string) => {
      const values = all
        .filter((w) => w.date >= from && w.date <= to)
        .flatMap((w) => w.exercises.filter((e) => e.exerciseId === id).flatMap((e) => e.sets.filter((s) => s.done).map((s) => (weighted ? s.weight : s.reps))))
      return values.length ? Math.max(...values) : null
    }
    const before = best('', addDays(weekStart, -1))
    const after = best(weekStart, today)
    if (before !== null && after !== null) strength.push({ exerciseId: id, before, after, unit: weighted ? 'kg' : exercise.measure === 'sec' ? 'sec' : 'reps' })
  }

  const food = inWeek(real(d.food))
  const foodDays = [...new Set(food.map((f) => f.date))].map((date) => sumFood(food.filter((f) => f.date === date)))
  const water = inWeek(real(d.water))
  const waterDays = [...new Set(water.map((w) => w.date))].map((date) => water.filter((w) => w.date === date).reduce((n, w) => n + w.ml, 0))
  const showCalories = d.profile ? estimateNutrition(d.profile, d.nutritionPrefs).showCalories : false
  const proteinTarget = d.targets.protein

  const checks = inWeek(d.checkIns)
  const feedback = workouts.flatMap((w) => (w.feedback ? [w.feedback] : []))

  const records = personalRecords(all)
    .filter((r) => r.date >= weekStart && r.date <= today)
    .filter((r) => all.some((w) => w.date < weekStart && w.exercises.some((e) => e.exerciseId === r.exerciseId)))
    .map(({ exerciseId, type, value }) => ({ exerciseId, type, value }))

  const report: WeeklyReport = {
    weekStart, weekEnd,
    consistency: {
      days, target,
      plannedDone: due.length ? due.filter((x) => workouts.some((w) => w.date === x.date)).length : null,
      plannedDue: due.length || null,
    },
    training: {
      workouts: workouts.length,
      minutes: workouts.reduce((n, w) => n + w.durationMin, 0),
      sets: workouts.reduce((n, w) => n + doneSets(w), 0),
      volumeKg: volume(workouts),
      previousVolumeKg: volume(inWeek(all, prevStart)),
    },
    strength,
    muscles: [...muscles].map(([muscle, sets]) => ({ muscle, sets })).sort((a, b) => b.sets - a.sets),
    untrained: MAJOR.filter((m) => !muscles.has(m)),
    nutrition: {
      loggedDays: foodDays.length,
      avgProtein: avg(foodDays.map((x) => x.protein)),
      proteinTarget,
      proteinDaysMet: foodDays.filter((x) => x.protein >= proteinTarget * 0.9).length,
      avgKcal: showCalories ? avg(foodDays.map((x) => x.kcal)) : null,
      avgWaterMl: avg(waterDays),
    },
    recovery: {
      checkIns: checks.length,
      avgSleep: avg(checks.map((c) => c.sleepHours), 1),
      previousSleep: avg(inWeek(d.checkIns, prevStart).map((c) => c.sleepHours), 1),
      avgReadiness: avg(checks.map((c) => readiness(c).score)),
      avgFatigue: avg(feedback.map((f) => f.fatigue), 1),
    },
    records,
    priorities: [],
  }
  report.priorities = priorities(report, feedback.some((f) => f.discomfort))
  return report
}

/** At most three, most important first. */
function priorities(r: WeeklyReport, discomfort: boolean) {
  const out: string[] = []
  if (discomfort) out.push('You reported discomfort. Leave out what caused it, and see a physiotherapist if it continues.')
  if (r.recovery.avgSleep !== null && r.recovery.avgSleep < 7) out.push(`Sleep averaged ${r.recovery.avgSleep} h. Aim for 7 or more before adding training.`)
  if (r.recovery.avgFatigue !== null && r.recovery.avgFatigue >= 4) out.push('Fatigue was high. Take an easier session or an extra rest day.')
  if (!r.training.workouts) out.push('No workouts recorded. Start with one short session.')
  else if (r.consistency.days < r.consistency.target) out.push(`You trained ${r.consistency.days} of ${r.consistency.target} days. Pick your next training day now.`)
  if (r.training.workouts >= 2 && r.untrained.length) out.push(`Not trained this week: ${r.untrained.slice(0, 2).join(' and ')}.`)
  if (r.nutrition.loggedDays >= 3 && r.nutrition.avgProtein !== null && r.nutrition.avgProtein < r.nutrition.proteinTarget * 0.8) {
    out.push(`Protein averaged ${r.nutrition.avgProtein} g against a target of ${r.nutrition.proteinTarget} g.`)
  } else if (r.nutrition.loggedDays < 3) out.push('Log food on a few more days to see your nutrition picture.')
  if (!out.length) out.push('A solid week. Keep the same routine.')
  return out.slice(0, 3)
}

export function reportText(r: WeeklyReport) {
  const lines = [
    `• Training days: ${r.consistency.days} of ${r.consistency.target}`,
    `• ${r.training.workouts} workouts, ${r.training.minutes} min, ${r.training.sets} sets, ${r.training.volumeKg} kg volume`,
    ...r.strength.filter((s) => s.after > s.before).slice(0, 3).map((s) => `• ${exerciseById(s.exerciseId).name}: ${s.before} → ${s.after} ${s.unit}`),
    r.nutrition.loggedDays ? `• Food logged on ${r.nutrition.loggedDays} days, about ${r.nutrition.avgProtein} g protein a day` : '• No food logged',
    r.recovery.avgSleep !== null ? `• Sleep about ${r.recovery.avgSleep} h` : '• No check-ins',
  ]
  return `Week of ${r.weekStart}:\n${lines.join('\n')}\nNext week:\n${r.priorities.map((p) => `• ${p}`).join('\n')}`
}
