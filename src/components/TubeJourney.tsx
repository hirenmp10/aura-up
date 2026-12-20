import { readModes } from '../engine/modes'
import { byRating, tubeHistory, tubeSuggestion } from '../engine/tubes'
import { dayLabel } from '../lib/date'
import { useStore } from '../store/useStore'
import { Card, SectionTitle } from './ui'

/** Tube progress per movement, compared only like for like: one movement, one tube at a time. */
export function TubeJourney() {
  const workouts = useStore((s) => s.workouts)
  const kit = readModes(useStore((s) => s.profile?.training))
  const history = tubeHistory(workouts)
  if (!history.length && !kit?.modes.includes('tube')) return null
  const owned = kit?.ratings ?? []
  const label = (lb: number) => `${lb} lb${kit?.colours?.[lb] ? ` (${kit.colours[lb]})` : ''}`
  return (
    <Card>
      <SectionTitle title="Resistance tubes" />
      <p className="mb-3 text-xs text-fog">Ratings are nominal: tension grows as a tube stretches and differs between brands, so these aren’t kilograms and aren’t compared with weights.</p>
      {!history.length ? <p className="text-sm text-fog">No tube sets logged yet. Tube exercises you complete will show here, per movement and per tube.</p> : (
        <ul className="space-y-3">
          {history.slice(0, 6).map((m) => {
            const last = m.entries.at(-1)!
            return (
              <li key={m.key} className="rounded-2xl bg-raised/60 p-3 text-sm" data-testid="tube-movement">
                <p className="font-bold">{m.name}</p>
                <p className="text-xs text-fog">Last: {dayLabel(last.date)} · {label(last.lb)} · {last.sets} sets, best {last.bestReps} reps{last.feeling ? ` · ${last.feeling.toLowerCase()}` : ''}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {byRating(m).map((r) => <span key={r.lb} className="rounded-full border border-line px-2.5 py-1 text-xs">{label(r.lb)}: best {r.bestReps} reps · {r.sessions}×</span>)}
                </div>
                <p className="mt-2 text-xs">{tubeSuggestion(m, owned)}</p>
              </li>
            )
          })}
        </ul>
      )}
      {kit?.modes.includes('tube') && !kit.gear.some((g) => g === 'door' || g === 'fixed') && <p className="mt-3 text-xs text-fog">No anchor saved, so anchored moves (rows to an anchor, face pulls, chops) are left out. Add a rated anchor in Profile if you have one.</p>}
    </Card>
  )
}
