import { currentPlan, trainingInput } from '../store/training'
import { generateWeek, constraintsFor } from '../engine/generator'
import { readiness, applyReadiness } from '../engine/readiness'
import { planContext } from '../store/nutrition'
import { generateDay } from '../nutrition/planner'
import { estimateNutrition } from '../nutrition/estimate'
import { needsReview } from './safety'
import { errors, type Report } from './report'
import type { Data } from '../store/useStore'

// No mutation, report text, device estimates or change to the saved weekly schedule.
export function preview(d: Data, r: Report, today: string, screened: boolean) {
  const p = d.profile
  if (
    !screened ||
    !r.confirmed ||
    !p ||
    r.date !== today ||
    errors(r, today).length ||
    (!r.values.Weight && !r.values.Height) ||
    p.age < 19 ||
    needsReview(p, d.nutritionPrefs.conditions)
  )
    return null
  const profile = { ...p, weightKg: Number(r.values.Weight) || p.weightKg, heightCm: Number(r.values.Height) || p.heightCm }
  if (!(profile.weightKg >= 25 && profile.weightKg <= 300 && profile.heightCm >= 100 && profile.heightCm <= 250)) return null
  const check = d.checkIns.find((x) => x.date === today)
  if (check?.redFlag) return null
  const recovery = check ? readiness(check) : null
  const estimate = estimateNutrition(profile, d.nutritionPrefs)
  const state = { ...d, profile, targets: { ...d.targets, kcal: estimate.kcal, protein: estimate.protein } }
  const input = trainingInput(state, today)!
  const day = (currentPlan(state, today) ?? generateWeek(input)).days.find((x) => x.date === today)
  const planned =
    day?.type === 'training' && !day.movedTo && !day.skipped && !input.workouts.some((w) => w.date === today)
      ? day.session
      : null
  const session = planned && recovery ? applyReadiness(planned, recovery, input, constraintsFor(input)) : null
  const menu = generateDay(today, {
    ...planContext(state)!,
    isTrainingDay: () => !!session || input.workouts.some((w) => w.date === today),
  })
  return { session, menu, recovery, estimate }
}
