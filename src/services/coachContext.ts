/**
 * What an external AI would be told, and nothing more. Deliberately left out: name, email,
 * height, body weight, sex, the free-text health note, discomfort notes, medical conditions,
 * custom food names, photos, camera data and all demo records. Dates are limited to this plan.
 */
import { exerciseById } from '../data/exercises'
import { exerciseTrends, personalRecords, recoveryTrends, weightTrend } from '../engine/analytics'
import { constraintsFor } from '../engine/generator'
import { recentPainAreas } from '../engine/constraints'
import { readiness } from '../engine/readiness'
import { sumFood } from '../lib/calc'
import { addDays, fromKey } from '../lib/date'
import { estimateNutrition } from '../nutrition/estimate'
import { weeklyNutrition } from '../nutrition/summary'
import { currentPlan, trainingInput } from '../store/training'
import type { Data } from '../store/useStore'
import { MAX_CONTEXT_CHARS } from '../../supabase/functions/_shared/protocol'

const daysAgo = (date: string, today: string) => Math.round((fromKey(today).getTime() - fromKey(date).getTime()) / 86400000)

export function buildContext(d: Data, today: string): Record<string, unknown> {
  const input = trainingInput(d, today)
  if (!input) return {}
  const p = input.profile
  const c = constraintsFor({ ...input, checkIns: d.checkIns })
  const estimate = estimateNutrition(p, d.nutritionPrefs)
  const age = Number(p.age)
  const sensitiveNutrition = d.nutritionPrefs.conditions.includes('eating_disorder')

  // Needed to answer safely, so shared even with personalisation off.
  const base = {
    personalised: d.coach.personalise,
    today,
    profile: { ageBand: !(age >= 18) ? 'under18' : age >= 65 ? '65plus' : 'adult', experience: c.level },
    limits: {
      avoidAreas: [...new Set([...c.areas, ...recentPainAreas(d.checkIns, input.workouts, today)])],
      noImpact: c.noImpact,
      intensity: c.intensity,
      equipment: [...c.equipment],
    },
    nutrition: { diet: p.diet, allergies: [...d.nutritionPrefs.allergies, ...(d.nutritionPrefs.otherAllergy ? [d.nutritionPrefs.otherAllergy.slice(0, 40)] : [])] },
  }
  if (!d.coach.personalise) return base

  const plan = currentPlan(d, today)
  const session = plan?.days.find((x) => x.date === today && !x.movedTo)?.session
  const checkIn = d.checkIns.find((x) => x.date === today)
  const real = d.food.filter((f) => !f.demo)
  const week = weeklyNutrition(real, d.water.filter((w) => !w.demo), today)
  const eaten = sumFood(real.filter((f) => f.date === today))
  const trend = sensitiveNutrition ? null : weightTrend(d.weights.filter((w) => !w.demo), today)

  const context: Record<string, unknown> = {
    ...base,
    profile: { ...base.profile, goal: p.goal },
    schedule: { daysPerWeek: p.daysPerWeek, trainingDays: p.trainingDays, sessionMinutes: p.sessionMinutes },
    todaySession: session ? session.exercises.map((x) => ({ id: x.exerciseId, sets: x.sets, reps: x.reps, kg: x.weightKg })) : null,
    upcoming: plan?.days.filter((x) => x.date >= addDays(today, -6) && x.type === 'training' && !x.movedTo).map((x) => ({ date: x.date, title: x.session?.title })),
    recentWorkouts: input.workouts.slice(-5).map((w) => ({
      daysAgo: daysAgo(w.date, today),
      minutes: w.durationMin,
      exercises: w.exercises.slice(0, 8).map((e) => ({ id: e.exerciseId, sets: e.sets.filter((s) => s.done).map((s) => [s.weight, s.reps]).slice(0, 6) })),
      ...(w.feedback && { difficulty: w.feedback.difficulty, fatigue: w.feedback.fatigue, discomfort: w.feedback.discomfort }),
    })),
    performance: exerciseTrends(input.workouts).slice(0, 6).map((t) => ({ id: t.exerciseId, sessions: t.sessions, changePct: t.changePct })),
    records: personalRecords(input.workouts).filter((r) => r.type !== 'max_volume').slice(-8).map((r) => ({ id: r.exerciseId, type: r.type, value: r.value })),
    readiness: checkIn ? { score: readiness(checkIn).score, suggestion: readiness(checkIn).suggestion } : null,
    recovery: recoveryTrends(d.checkIns, input.workouts, today).filter((r) => r.now !== null),
    nutrition: {
      ...base.nutrition,
      ...(!sensitiveNutrition && {
        loggedDays: week.loggedDays,
        avgProtein: week.avgProtein,
        proteinTarget: d.targets.protein,
        proteinToday: Math.round(eaten.protein),
        ...(estimate.showCalories && { avgKcal: week.avgKcal }),
      }),
    },
    weightTrend: trend ? { kgPerWeek: trend.perWeekKg } : null,
    adjustments: d.adjustments
      .filter((a) => a.status === 'accepted' || a.status === 'modified')
      .slice(-5)
      .map((a) => ({ kind: a.kind, id: a.exerciseId && exerciseById(a.exerciseId) ? a.exerciseId : undefined, kg: a.weightKg, reps: a.reps })),
    memory: d.coach.memory.map((m) => m.text),
  }

  // Stay within the gateway's size limit by dropping the bulkiest history first.
  for (const key of ['recentWorkouts', 'records', 'performance', 'memory', 'upcoming']) {
    if (JSON.stringify(context).length <= MAX_CONTEXT_CHARS) break
    delete context[key]
  }
  return context
}
