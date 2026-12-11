import { useEffect, useMemo } from 'react'
import { constraintsFor } from '../../engine/generator'
import { makeSafe } from '../../engine/modify'
import { applyReadiness, readiness } from '../../engine/readiness'
import { todayKey } from '../../lib/date'
import { currentPlan, trainingInput } from '../../store/training'
import { useStore } from '../../store/useStore'

/** Everything the dashboard and coach need about today. Keeps the plan and suggestions fresh. */
export function useTraining() {
  const state = useStore()
  const { profile, workouts, checkIns, exercisePrefs, weekPlans } = state
  const today = todayKey()

  useEffect(() => {
    useStore.getState().ensurePlan()
    useStore.getState().refreshAdjustments()
  }, [profile, workouts, checkIns, exercisePrefs, weekPlans, today])

  return useMemo(() => {
    const input = trainingInput(state, today)!
    const c = constraintsFor(input)
    const plan = currentPlan(state, today)
    const day = plan?.days.find((d) => d.date === today)
    const planned = day?.type === 'training' && !day.movedTo && !day.skipped ? day.session : undefined
    const checkIn = checkIns.find((x) => x.date === today)
    const ready = checkIn ? readiness(checkIn) : null
    // Current limits are always enforced, even on a plan made before they were reported.
    const safe = planned ? makeSafe(planned, input, c) : undefined
    const session = safe && ready ? applyReadiness(safe, ready, input, c) : (safe ?? null)
    return {
      today, input, constraints: c, plan, day, planned, checkIn, readiness: ready, session,
      doneToday: input.workouts.some((w) => w.date === today),
    }
  }, [state, checkIns, today])
}

export type Training = ReturnType<typeof useTraining>
