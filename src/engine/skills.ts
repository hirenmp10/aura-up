/**
 * The calisthenics skill journey, built from the ladders in data/calisthenics. A step's goal being reached
 * in a session is recorded as that, not as mastery: moving on also needs two separate days the user rated
 * comfortable and controlled (practiceCue), and steps outside the user's limits stay out of reach.
 * Assisted sets are shown but never count towards a goal.
 */
import { exerciseById } from '../data/exercises'
import { PROGRESSIONS, STEP_GOALS } from '../data/calisthenics'
import type { WorkoutLog } from '../types'
import { isAllowed, type Constraints } from './constraints'
import { practiceCue } from './practice'

/** "3 × 12", "3 × 30 s", "3 × 10 each side" → sets and reps (or seconds). */
export function parseGoal(text?: string) {
  const m = text && /(\d+) × (\d+)/.exec(text)
  return m ? { sets: Number(m[1]), reps: Number(m[2]) } : null
}

export type StepState = 'goal' | 'practising' | 'not started' | 'restricted'

export interface StepView {
  id: string; name: string; unit: string; goal?: string; state: StepState
  sessions: number; best: number; assistedSessions: number; last?: string; goalOn?: string; reason?: string
}

export interface Ladder { id: string; title: string; note?: string; steps: StepView[]; current: number; next?: StepView; review: boolean }

const NOTES: Record<string, string> = {
  overhead: 'Handstand preparation starts here. Wall and freestanding handstands aren’t included yet; learn them with a coach.',
  core: 'Ends with the tuck L-sit. Full L-sits come later and aren’t included yet.',
}
const TITLES: Record<string, string> = { overhead: 'Overhead press · handstand prep', core: 'Core control · L-sit' }

export function skillJourney(workouts: WorkoutLog[], today: string, c: Constraints): Ladder[] {
  const real = workouts.filter((w) => !w.demo && w.date <= today).sort((a, b) => a.date.localeCompare(b.date))
  return Object.entries(PROGRESSIONS).map(([id, { title, steps }]) => {
    const views = steps.map((stepId): StepView => {
      const e = exerciseById(stepId)
      const goal = parseGoal(STEP_GOALS[stepId])
      let sessions = 0, assistedSessions = 0, best = 0
      let last: string | undefined, goalOn: string | undefined
      for (const w of real) {
        const sets = w.exercises.filter((x) => x.exerciseId === stepId).flatMap((x) => x.sets.filter((s) => s.done && s.reps > 0))
        if (!sets.length) continue
        if (w.practice?.[stepId]?.assistance) { assistedSessions++; continue }
        sessions++
        last = w.date
        best = Math.max(best, ...sets.map((s) => s.reps))
        if (!goalOn && goal && sets.filter((s) => s.reps >= goal.reps).length >= goal.sets) goalOn = w.date
      }
      const allowed = isAllowed(e, c)
      const state: StepState = !allowed && !sessions ? 'restricted' : goalOn ? 'goal' : sessions ? 'practising' : 'not started'
      return {
        id: stepId, name: e.name, unit: e.measure === 'sec' ? 's' : e.measure === 'min' ? 'min' : 'reps', goal: STEP_GOALS[stepId], state,
        sessions, best, assistedSessions, last, goalOn, ...(!allowed && { reason: 'Outside your current level, equipment or limits' }),
      }
    })
    // The current step is the hardest one practised unassisted; before any practice, the first one that fits.
    const practised = views.map((v, i) => (v.sessions ? i : -1)).filter((i) => i >= 0)
    const current = practised.length ? Math.max(...practised) : Math.max(0, views.findIndex((v) => v.state !== 'restricted'))
    const next = views[current + 1]
    const review = !!next && views[current].state === 'goal' && next.state !== 'restricted' && practiceCue(real, today, views[current].id)
    return { id, title: TITLES[id] ?? title, ...(NOTES[id] && { note: NOTES[id] }), steps: views, current, next, review }
  })
}
