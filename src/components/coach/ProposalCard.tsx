import { useState } from 'react'
import { todayKey } from '../../lib/date'
import { decide, propose } from '../../services/coachActions'
import type { ChatMessage } from '../../store/coach'
import { uid, useStore } from '../../store/useStore'
import { Button } from '../ui'

/** One suggested change: a preview, and nothing happens until the user confirms. */
export function ProposalCard({ conversationId, message, index }: { conversationId: string; message: ChatMessage; index: number }) {
  const state = useStore()
  const [error, setError] = useState('')
  const item = message.proposals![index]
  const today = todayKey()
  const box = 'mt-3 rounded-2xl border border-line bg-raised/50 p-3'

  if (item.decision) {
    const record = [...state.coach.history].reverse().find((h) => h.type === item.action.type)
    return <p className={`${box} text-xs text-fog`}>{item.decision === 'accepted' ? '✓ Confirmed' : 'Declined'}{record ? `: ${record.title}` : ''}</p>
  }
  if (message.date !== today) return <p className={`${box} text-xs text-fog`}>This suggestion has expired. Ask again for a fresh one.</p>

  const result = propose(item.action, state, today)
  const choose = (decision: 'accepted' | 'rejected') => {
    const outcome = decide(useStore.getState(), conversationId, message.id, index, decision, today, uid)
    setError(outcome.error ?? '')
    if (!outcome.error) useStore.getState().update(() => outcome.patch)
  }

  return (
    <div className={box} data-testid="proposal">
      {'rejected' in result ? (
        <>
          <p className="text-fog">Can’t do that: {result.rejected}</p>
          <Button variant="ghost" className="mt-2 !min-h-9 !px-4" onClick={() => choose('rejected')}>Dismiss</Button>
        </>
      ) : (
        <>
          <p className="font-bold">{result.title}</p>
          <ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto text-fog">
            {result.lines.map((line, i) => <li key={i}>{line}</li>)}
          </ul>
          {result.warnings.map((w) => <p key={w} className="mt-1 text-xs text-ember">{w}</p>)}
          {result.apply && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button className="!min-h-9 !px-4" onClick={() => choose('accepted')}>{result.confirmLabel}</Button>
              <Button variant="ghost" className="!min-h-9 !px-4" onClick={() => choose('rejected')}>Not now</Button>
            </div>
          )}
        </>
      )}
      {error && <p role="alert" className="mt-2 text-xs text-ember">{error}</p>}
    </div>
  )
}
