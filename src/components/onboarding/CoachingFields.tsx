import { exerciseById } from '../../data/exercises'
import { COACH_TONES, TONE_LABELS, type CoachTone } from '../../store/coach'
import type { ExercisePrefs } from '../../engine/types'
import { Chip } from '../ui'

/** Common movements people have strong feelings about. Everything here is optional. */
export const PREFERENCE_EXERCISES = ['pushup', 'pullup', 'bw-squat', 'lunge', 'plank', 'burpee', 'climber', 'run']

type Feeling = 'favorite' | 'avoid' | null
const feelingOf = (prefs: ExercisePrefs, id: string): Feeling => (prefs.favorites.includes(id) ? 'favorite' : prefs.avoided.includes(id) ? 'avoid' : null)
export function setFeeling(prefs: ExercisePrefs, id: string, f: Feeling): ExercisePrefs {
  return {
    favorites: [...prefs.favorites.filter((x) => x !== id), ...(f === 'favorite' ? [id] : [])],
    avoided: [...prefs.avoided.filter((x) => x !== id), ...(f === 'avoid' ? [id] : [])],
  }
}

export function CoachingFields({ prefs, onPrefs, tone, onTone }: {
  prefs: ExercisePrefs; onPrefs: (p: ExercisePrefs) => void; tone: CoachTone; onTone: (t: CoachTone) => void
}) {
  return (
    <div className="space-y-6">
      <div role="group" aria-label="Exercises you like or want to skip">
        <p className="mb-2 text-xs font-bold uppercase tracking-wider text-fog">Exercises (optional)</p>
        <ul className="space-y-2">
          {PREFERENCE_EXERCISES.map((id) => {
            const f = feelingOf(prefs, id)
            const name = exerciseById(id).name
            return (
              <li key={id} className="flex items-center justify-between gap-2 rounded-2xl bg-panel px-3 py-2">
                <span className="text-sm font-bold">{name}</span>
                <span className="flex gap-1.5">
                  <Chip active={f === 'favorite'} onClick={() => onPrefs(setFeeling(prefs, id, f === 'favorite' ? null : 'favorite'))}><span aria-label={`Like ${name}`}>Like</span></Chip>
                  <Chip active={f === 'avoid'} onClick={() => onPrefs(setFeeling(prefs, id, f === 'avoid' ? null : 'avoid'))}><span aria-label={`Skip ${name}`}>Skip</span></Chip>
                </span>
              </li>
            )
          })}
        </ul>
        <p className="mt-2 text-xs text-fog">Skipped exercises are left out of plans and swaps. Change this any time from an exercise’s page.</p>
      </div>
      <div role="group" aria-label="Coaching style">
        <p className="mb-2 text-xs font-bold uppercase tracking-wider text-fog">Coaching style</p>
        <div className="flex flex-wrap gap-2">
          {COACH_TONES.map((t) => <Chip key={t} active={tone === t} onClick={() => onTone(t)}>{TONE_LABELS[t]}</Chip>)}
        </div>
        <p className="mt-2 text-xs text-fog">Changes how Coach words its replies, not what it recommends.</p>
      </div>
    </div>
  )
}
