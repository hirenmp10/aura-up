import { completionRate, muscleFrequency, weeklyComparison } from '../../engine/analytics'
import type { Training } from './useTraining'

/** Short factual sentences from recorded data. Used by the dashboard and the coach. */
export function insightLines(t: Training) {
  const { workouts } = t.input
  if (!workouts.length) return ['No workouts recorded yet. Finish your first one and insights will appear here.']
  const lines: string[] = []
  const [sessions, minutes] = weeklyComparison(workouts, t.today)
  lines.push(`${sessions.current} workout${sessions.current === 1 ? '' : 's'} and ${minutes.current} minutes this week${sessions.previous ? ` (${sessions.previous} by this point last week)` : ''}.`)
  const done = completionRate(t.plan, workouts, t.today)
  if (done) lines.push(`${done.done} of ${done.due} planned sessions completed so far (${done.pct}%).`)
  const muscles = muscleFrequency(workouts, t.today)
  if (muscles.length) lines.push(`Most trained in 4 weeks: ${muscles.slice(0, 3).map((m) => `${m.muscle} (${m.sets} sets)`).join(', ')}.`)
  const missing = ['Chest', 'Back', 'Legs', 'Core'].filter((m) => !muscles.some((x) => x.muscle === m))
  if (muscles.length && missing.length) lines.push(`Not trained in 4 weeks: ${missing.join(', ')}.`)
  return lines
}

export function recoveryLines(t: Training) {
  if (t.readiness?.care) return [t.readiness.care]
  const lines: string[] = []
  if (t.checkIn && t.checkIn.sleepHours < 7) lines.push('Aim for an earlier night; most adults do best with 7 or more hours.')
  if (t.checkIn && t.checkIn.soreness >= 4) lines.push('Gentle movement and light stretching can ease soreness.')
  if (t.day?.type !== 'training') lines.push('Today is for recovery: walk, stretch, hydrate.')
  if (!lines.length) lines.push('Cool down after training and drink water through the day.')
  return lines
}
