import { useState } from 'react'
import { useStore } from '../../store/useStore'
import type { Adjustment } from '../../engine/types'
import { Button, Card, NumberInput, SectionTitle } from '../ui'

export function Adjustments() {
  const adjustments = useStore((s) => s.adjustments)
  const [history, setHistory] = useState(false)
  const pending = adjustments.filter((a) => a.status === 'pending')
  const decided = adjustments.filter((a) => a.status !== 'pending').reverse()

  return (
    <Card>
      <SectionTitle title="Recommendations" action={decided.length > 0 && (
        <button type="button" aria-expanded={history} onClick={() => setHistory(!history)} className="text-sm font-bold text-lime">{history ? 'Hide history' : 'History'}</button>
      )} />
      {!pending.length && <p className="text-sm text-fog">No changes suggested. Log workouts with feedback and I’ll adjust when the evidence supports it.</p>}
      <ul className="space-y-3">{pending.map((a) => <Suggestion key={a.id} a={a} />)}</ul>
      {history && (
        <ul className="mt-4 divide-y divide-line border-t border-line">
          {decided.map((a) => (
            <li key={a.id} className="flex justify-between gap-3 py-2 text-sm">
              <span>{a.title}{a.status === 'modified' && ` (changed to ${a.weightKg !== undefined ? `${a.weightKg} kg` : `${a.reps} reps`})`}</span>
              <span className="shrink-0 capitalize text-fog">{a.status}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function Suggestion({ a }: { a: Adjustment }) {
  const resolve = useStore((s) => s.resolveAdjustment)
  const editable = a.kind === 'overload' || a.kind === 'deload'
  const suggested = a.weightKg ?? a.reps ?? 0
  const [value, setValue] = useState(suggested)
  const [editing, setEditing] = useState(false)
  const advice = a.kind === 'recovery'

  return (
    <li className="rounded-2xl border border-line p-4">
      <p className="font-bold">{a.title}</p>
      <p className="mt-1 text-sm text-fog">{a.why}</p>
      {editing && (
        <div className="mt-3 flex items-center gap-2">
          <NumberInput label={a.weightKg !== undefined ? 'Weight in kg' : 'Reps'} value={value} onChange={setValue} max={Math.round(suggested * 1.1 * 2) / 2} />
          <span className="text-sm text-fog">{a.weightKg !== undefined ? 'kg' : 'reps'}</span>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button className="!min-h-9" onClick={() => resolve(a.id, 'accepted', editing && value !== suggested ? value : undefined)}>{advice ? 'Got it' : editing ? 'Apply mine' : 'Accept'}</Button>
        {editable && <Button variant="ghost" className="!min-h-9" onClick={() => setEditing(!editing)}>{editing ? 'Cancel edit' : 'Modify'}</Button>}
        <Button variant="ghost" className="!min-h-9" onClick={() => resolve(a.id, 'rejected')}>{advice ? 'Dismiss' : 'Reject'}</Button>
      </div>
    </li>
  )
}
