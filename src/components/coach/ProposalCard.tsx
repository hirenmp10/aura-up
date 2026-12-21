import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { exerciseById } from '../../data/exercises'
import { todayKey } from '../../lib/date'
import { decide, propose, refineWorkout, replacementsFor, saveNamedTube, type Proposal, type WorkoutEdit } from '../../services/coachActions'
import type { ChatMessage } from '../../store/coach'
import { uid, useStore } from '../../store/useStore'
import { Button } from '../ui'

const small = '!min-h-9 !px-3 text-xs'
const unit = (m: 'reps' | 'sec' | 'min') => (m === 'reps' ? 'reps' : m === 'sec' ? 's' : 'min')
const rest = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : `${s} s`)

/** One suggested change: a preview, and nothing happens until the user confirms. */
export function ProposalCard({ conversationId, message, index }: { conversationId: string; message: ChatMessage; index: number }) {
  const state = useStore()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  /** edits made on this card; each is re-checked by refineWorkout and nothing is saved until confirmed */
  const [edits, setEdits] = useState<WorkoutEdit[]>([])
  const [explain, setExplain] = useState(false)
  const [swapping, setSwapping] = useState<string | null>(null)
  const item = message.proposals![index]
  const today = todayKey()
  const box = 'mt-3 rounded-2xl border border-line bg-raised/50 p-3'

  if (item.decision) {
    const record = [...state.coach.history].reverse().find((h) => h.type === item.action.type)
    // The tube the user named, if the suggestion used it and it still isn't in Profile.
    const named = item.stated?.tube
    const pounds = 'pounds' in item.action ? item.action.pounds : undefined
    const offer = named && named.pounds === pounds && !state.profile?.training?.ratings.includes(named.pounds) ? named : undefined
    return (
      <div className={`${box} text-xs text-fog`}>
        <p>{item.decision === 'accepted' ? '✓ Confirmed' : 'Declined'}{record ? `: ${record.title}` : ''}</p>
        {offer && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span>The {offer.pounds} lb tube isn’t in your Profile.</span>
            <Button variant="ghost" className={small} onClick={() => useStore.getState().update((d) => saveNamedTube(d, offer.pounds, offer.handles === 'yes'))}>Save {offer.pounds} lb tube to Profile</Button>
          </div>
        )}
      </div>
    )
  }
  if (message.date !== today) return <p className={`${box} text-xs text-fog`}>This suggestion has expired. Ask again for a fresh one.</p>

  const result = refineWorkout(item.action, edits, state, today, item.stated)
  const choose = (decision: 'accepted' | 'rejected', start = false) => {
    const outcome = decide(useStore.getState(), conversationId, message.id, index, decision, today, uid, decision === 'accepted' ? edits : [])
    setError(outcome.error ?? '')
    if (outcome.error) return
    useStore.getState().update(() => outcome.patch)
    if (start && 'session' in result && result.session) {
      const store = useStore.getState()
      if (!store.session) store.startPlanned(result.session)
      navigate('/session')
    }
  }
  /** Tries an edit first: one that fails its checks is reported and not kept. */
  const edit = (next: WorkoutEdit) => {
    const tried = refineWorkout(item.action, [...edits, next], useStore.getState(), today, item.stated)
    if ('rejected' in tried) { setError(tried.rejected); return }
    setError('')
    setSwapping(null)
    setEdits([...edits, next])
  }

  if ('rejected' in result) {
    // An edit that stopped fitting (for example after a check-in) is undone rather than hiding the card.
    const base = propose(item.action, state, today, item.stated)
    return (
      <div className={box} data-testid="proposal">
        <p className="text-fog">Can’t do that: {result.rejected}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {edits.length > 0 && !('rejected' in base) && <Button variant="ghost" className={small} onClick={() => setEdits([])}>Undo my changes</Button>}
          <Button variant="ghost" className={small} onClick={() => choose('rejected')}>Dismiss</Button>
        </div>
        {error && <p role="alert" className="mt-2 text-xs text-ember">{error}</p>}
      </div>
    )
  }

  return (
    <div className={box} data-testid="proposal">
      {result.session ? <WorkoutDetails result={result} explain={explain} swapping={swapping} setSwapping={setSwapping} onSwap={(from, to) => edit({ kind: 'swap', from, to })} /> : (
        <>
          <p className="font-bold">{result.title}</p>
          <ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto text-fog">
            {result.lines.map((line, i) => <li key={i}>{line}</li>)}
          </ul>
        </>
      )}
      {result.warnings.map((w) => <p key={w} className="mt-1 text-xs text-ember">{w}</p>)}
      {result.saveTube && <p className="mt-1 text-xs text-fog">After you decide, you can save the {result.saveTube.pounds} lb tube to Profile separately.</p>}
      {result.session && (
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Change this workout">
          <Button variant="ghost" className={small} onClick={() => edit({ kind: 'easier' })}>Easier</Button>
          <Button variant="ghost" className={small} onClick={() => edit({ kind: 'harder' })}>Harder</Button>
          {[15, 20, 30, 45].filter((m) => m < result.session!.minutes).slice(-2).map((m) => (
            <Button key={m} variant="ghost" className={small} onClick={() => edit({ kind: 'shorten', minutes: m })}>{m} min</Button>
          ))}
          <Button variant="ghost" className={small} aria-pressed={explain} onClick={() => setExplain(!explain)}>{explain ? 'Hide reasons' : 'Explain'}</Button>
          {edits.length > 0 && <Button variant="ghost" className={small} onClick={() => { setEdits([]); setError('') }}>Undo changes</Button>}
        </div>
      )}
      {result.apply && (
        <div className="mt-3 flex flex-wrap gap-2">
          {result.session && !state.session && <Button className="!min-h-9 !px-4" onClick={() => choose('accepted', true)}>Save and start</Button>}
          <Button variant={result.session && !state.session ? 'ghost' : 'primary'} className="!min-h-9 !px-4" onClick={() => choose('accepted')}>{result.confirmLabel}</Button>
          <Button variant="ghost" className="!min-h-9 !px-4" onClick={() => choose('rejected')}>Not now</Button>
        </div>
      )}
      {result.session && <p className="mt-2 text-xs text-fog">Changes here are a preview. Today’s plan only changes when you choose {result.confirmLabel?.toLowerCase()}.</p>}
      {error && <p role="alert" className="mt-2 text-xs text-ember">{error}</p>}
    </div>
  )
}

function WorkoutDetails({ result, explain, swapping, setSwapping, onSwap }: {
  result: Proposal; explain: boolean; swapping: string | null; setSwapping: (id: string | null) => void; onSwap: (from: string, to: string) => void
}) {
  const s = result.session!
  const equipment = [...new Set(s.exercises.map((p) => exerciseById(p.exerciseId).equipment))]
  return (
    <div data-testid="workout-card">
      <p className="font-bold">{result.title}</p>
      <dl className="mt-1 space-y-0.5 text-xs text-fog">
        <dt className="sr-only">Duration</dt><dd>About {s.minutes} min · {s.exercises.length} exercises</dd>
        <dt className="sr-only">Equipment</dt><dd>Equipment: {equipment.join(', ')}</dd>
        <dt className="sr-only">Muscles</dt><dd>Muscles: {s.muscles.join(', ')}</dd>
      </dl>
      <ol className="mt-2 space-y-1.5">
        {s.exercises.map((p) => {
          const e = exerciseById(p.exerciseId)
          const options = swapping === p.exerciseId ? replacementsFor(result, p.exerciseId) : []
          return (
            <li key={p.exerciseId} className="rounded-xl bg-panel/60 px-2.5 py-1.5">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{p.linked && <span className="text-lime">↳ </span>}{e.name}</p>
                  <p className="text-xs text-fog">{p.sets} × {p.reps} {unit(e.measure)}{p.weightKg ? ` @ ${p.weightKg} kg` : ''} · rest {rest(p.restSec)}</p>
                  {explain && <p className="mt-0.5 text-xs">{p.why}</p>}
                </div>
                <button type="button" className="min-h-9 shrink-0 rounded-lg px-2 text-xs font-bold text-lime" aria-expanded={swapping === p.exerciseId}
                  onClick={() => setSwapping(swapping === p.exerciseId ? null : p.exerciseId)}>Replace</button>
              </div>
              {swapping === p.exerciseId && (
                options.length ? (
                  <div className="mt-1 flex flex-wrap gap-1.5" aria-label={`Replacements for ${e.name}`}>
                    {options.map((o) => <Button key={o.id} variant="ghost" className={small} onClick={() => onSwap(p.exerciseId, o.id)}>{o.name}</Button>)}
                  </div>
                ) : <p className="mt-1 text-xs text-fog">No safe alternative fits your equipment and limits.</p>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
