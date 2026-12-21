/**
 * Resistance-tube history. A tube's rating is nominal: tension rises as it stretches and differs between
 * brands, so it is never turned into kilograms or added up across tubes. Comparisons are only made for the
 * same movement, and progression only suggests another tube the user owns. Stacking is never suggested.
 */
import { exerciseById } from '../data/exercises'
import type { WorkoutLog } from '../types'

export const parseTubeId = (id: string) => {
  const m = /^tube-(.+)-(\d+)$/.exec(id)
  return m ? { key: m[1], lb: Number(m[2]) } : null
}

/** Colours people commonly mark tubes with. The user picks; nothing is assumed from a brand. */
export const TUBE_COLOURS = ['Yellow', 'Green', 'Red', 'Blue', 'Black', 'Purple', 'Orange', 'Grey', 'Pink'] as const
export type TubeColour = (typeof TUBE_COLOURS)[number]

export interface TubeEntry { date: string; lb: number; sets: number; bestReps: number; feeling?: string }
export interface TubeMovement { key: string; name: string; entries: TubeEntry[] }

/** Real (non-sample) tube sessions, grouped by movement, oldest first. */
export function tubeHistory(workouts: WorkoutLog[]): TubeMovement[] {
  const byKey = new Map<string, TubeMovement>()
  for (const w of [...workouts].filter((x) => !x.demo).sort((a, b) => a.date.localeCompare(b.date))) {
    for (const e of w.exercises) {
      const tube = parseTubeId(e.exerciseId)
      const done = e.sets.filter((s) => s.done)
      if (!tube || !done.length) continue
      const name = exerciseById(e.exerciseId).name.replace(/^Tube /, '').replace(/ · \d+ lb$/, '')
      const movement = byKey.get(tube.key) ?? { key: tube.key, name, entries: [] }
      movement.entries.push({ date: w.date, lb: tube.lb, sets: done.length, bestReps: Math.max(...done.map((s) => s.reps)), feeling: w.practice?.[e.exerciseId]?.feeling })
      byKey.set(tube.key, movement)
    }
  }
  return [...byKey.values()].sort((a, b) => (b.entries.at(-1)!.date).localeCompare(a.entries.at(-1)!.date))
}

/** Best reps per owned rating for one movement: a like-for-like comparison, one tube at a time. */
export const byRating = (m: TubeMovement) =>
  [...new Set(m.entries.map((e) => e.lb))].sort((a, b) => a - b).map((lb) => {
    const at = m.entries.filter((e) => e.lb === lb)
    return { lb, sessions: at.length, bestReps: Math.max(...at.map((e) => e.bestReps)), last: at.at(-1)!.date }
  })

export const TOP_REPS = 15

/**
 * A cautious next step. Moving up needs two sessions in a row at the top of the rep range on the same tube,
 * none rated hard, and a heavier tube the user owns. Otherwise: keep going, or add reps.
 */
export function tubeSuggestion(m: TubeMovement, owned: number[]): string {
  const last = m.entries.at(-1)!
  const recent = m.entries.slice(-2)
  const hard = recent.some((e) => e.feeling === 'Too difficult' || e.feeling === 'Could not finish')
  if (last.feeling === 'Too difficult' || last.feeling === 'Could not finish') {
    const lighter = owned.filter((lb) => lb < last.lb).at(-1)
    return lighter ? `Last time was hard. Try the ${lighter} lb tube, or fewer reps on the ${last.lb} lb one.` : `Last time was hard. Keep the ${last.lb} lb tube and do fewer reps with full control.`
  }
  const ready = recent.length === 2 && recent.every((e) => e.lb === last.lb && e.bestReps >= TOP_REPS) && !hard
  if (ready) {
    const next = owned.filter((lb) => lb > last.lb)[0]
    return next ? `Two sessions at ${TOP_REPS}+ reps on the ${last.lb} lb tube. You could try the ${next} lb tube, starting with fewer reps.`
      : `You’re at the top of your heaviest tube. Slow the lowering or pause at the end range; don’t stack tubes.`
  }
  return last.bestReps >= TOP_REPS ? `Good set on the ${last.lb} lb tube. Repeat it once more before moving up.` : `Stay on the ${last.lb} lb tube and add a rep or two when it feels controlled.`
}
