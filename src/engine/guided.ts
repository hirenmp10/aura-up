/**
 * Timed (follow-along) mode for a workout: the session becomes a list of steps — get ready, work, rest — that a
 * player counts down one after another. Holds and cardio are always timed. Rep sets are timed only when the user
 * picks a tempo; otherwise the player waits for them to tap Done. Pure functions, so the player stays simple.
 */
import { exerciseById } from '../data/exercises'
import type { Session } from '../types'

export type StepKind = 'ready' | 'work' | 'rest'

export interface Step {
  kind: StepKind
  /** exercise index in the session */
  ex: number
  /** set index within the exercise */
  set: number
  /** seconds to count down, or null for a rep set the user ends by tapping Done */
  seconds: number | null
  /** the amount to do: reps, seconds or minutes, as the set says */
  target: number
}

export interface GuidedOptions {
  /** countdown before the first set of each exercise */
  readySec: number
  /** rest after a set when the exercise sets none */
  restSec: number
  /** seconds per rep to time rep sets, or null to finish them with Done */
  tempo: number | null
}

export const GUIDED_DEFAULTS: GuidedOptions = { readySec: 10, restSec: 30, tempo: null }
export const TEMPOS = [null, 2, 3, 4] as const

const clampSec = (n: number) => Math.max(1, Math.min(3600, Math.round(n)))

/** Steps for every unfinished set of every exercise that isn't skipped, in order. */
export function buildSteps(session: Session, opts: GuidedOptions): Step[] {
  const steps: Step[] = []
  const work = session.exercises
    .map((item, ex) => ({ item, ex }))
    .filter(({ item }) => !item.skipped && item.sets.some((s) => !s.done))
  work.forEach(({ item, ex }, n) => {
    const measure = exerciseById(item.exerciseId).measure
    const open = item.sets.map((s, set) => ({ s, set })).filter(({ s }) => !s.done)
    // Exercises linked into a superset run back to back, so only the first of the group gets a ready countdown.
    if (!item.linked && opts.readySec > 0) steps.push({ kind: 'ready', ex, set: open[0].set, seconds: clampSec(opts.readySec), target: 0 })
    open.forEach(({ s, set }, i) => {
      const seconds = measure === 'sec' ? clampSec(s.reps) : measure === 'min' ? clampSec(s.reps * 60) : opts.tempo ? clampSec(s.reps * opts.tempo) : null
      steps.push({ kind: 'work', ex, set, seconds, target: s.reps })
      const lastOverall = n === work.length - 1 && i === open.length - 1
      const nextLinked = i === open.length - 1 && session.exercises[ex + 1]?.linked
      const rest = item.restSec ?? opts.restSec
      if (!lastOverall && !nextLinked && rest > 0) steps.push({ kind: 'rest', ex, set, seconds: clampSec(rest), target: 0 })
    })
  })
  return steps
}

/** The work step that comes after `index`, for "Next up" while resting or getting ready. */
export function nextWork(steps: Step[], index: number): Step | null {
  for (let i = index + 1; i < steps.length; i++) if (steps[i].kind === 'work') return steps[i]
  return null
}

/** Total planned time in seconds, counting untimed rep sets at 3 seconds a rep. */
export function plannedSeconds(steps: Step[]) {
  return steps.reduce((a, s) => a + (s.seconds ?? s.target * 3), 0)
}
