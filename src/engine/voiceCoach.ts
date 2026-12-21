/**
 * What the voice coach says during the timed workout: how to get into position before a set, the movement as the
 * set starts, then the exercise's form cues one by one while you work. All of it comes from the app's own written
 * guide (cues, start/move/finish, the common mistake); nothing is generated.
 */
import { writtenDemo } from '../components/ExerciseDemo'
import type { LibraryExercise } from '../data/exercises'

export interface CoachLines {
  /** Said during get-ready and rest, before the set: where to start. */
  setup: string
  /** Said as the set starts. */
  go: string
  /** Said one at a time during the set. */
  cues: string[]
}

const sentence = (s: string) => {
  const t = s.trim().replace(/[.\s]+$/, '')
  return t ? `${t}.` : ''
}

const GENERIC = ['Move slowly and with control', 'Keep breathing, out on the effort', 'Stay tall and keep your core braced']

export function coachLines(ex: Pick<LibraryExercise, 'id' | 'name' | 'cues' | 'mistake'>): CoachLines {
  const written = writtenDemo(ex.id)
  const cues = (ex.cues?.length ? ex.cues : GENERIC).map(sentence).filter(Boolean)
  if (ex.mistake) cues.push(sentence(`Avoid ${ex.mistake.charAt(0).toLowerCase()}${ex.mistake.slice(1)}`))
  return {
    setup: written ? `Starting position: ${sentence(written.start.charAt(0).toLowerCase() + written.start.slice(1))}` : sentence(cues[0] ?? ''),
    go: written ? sentence(written.movement) : '',
    cues: written ? cues : cues.slice(1),
  }
}

/** First cue this many seconds into a set, then one every CUE_EVERY seconds. */
export const FIRST_CUE = 5
export const CUE_EVERY = 9
/** Quiet for the last seconds of a timed set: the countdown beeps then. */
const QUIET_END = 4

/**
 * The cue to say at whole second `elapsed` of a set, or null. `duration` is null for a rep set that waits for Done.
 * Cues repeat from the start once all have been said; a long hold also hears "Halfway".
 */
export function cueAt(elapsed: number, duration: number | null, lines: CoachLines): string | null {
  if (duration !== null) {
    if (duration - elapsed <= QUIET_END) return null
    if (duration >= 30 && elapsed === Math.floor(duration / 2)) return 'Halfway. Keep it up.'
    if (duration >= 30 && Math.abs(elapsed - Math.floor(duration / 2)) < 3) return null
  }
  if (!lines.cues.length || elapsed < FIRST_CUE || (elapsed - FIRST_CUE) % CUE_EVERY !== 0) return null
  return lines.cues[((elapsed - FIRST_CUE) / CUE_EVERY) % lines.cues.length]
}
