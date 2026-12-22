import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { todayKey } from '../../lib/date'
import { recordConsent, type GatewayStatus } from '../../services/aiGateway'
import { buildContext } from '../../services/coachContext'
import { conflicts, expiry, preferenceKind, addMemory, clearConversations, clearMemory, deleteMemory, hasAiConsent, setPersonalise, setTone, COACH_TONES, TONE_LABELS } from '../../store/coach'
import { uid, useStore } from '../../store/useStore'
import { Toggle } from '../ProfileFields'
import { Button, Chip, Sheet, inputClass } from '../ui'

export function PrivacySheet({ open, onClose, status }: { open: boolean; onClose: () => void; status: GatewayStatus }) {
  const state = useStore()
  const { coach, update } = state
  const [editing,setEditing] = useState('')
  const [note, setNote] = useState('')
  const [warning, setWarning] = useState('')
  const [armed, setArmed] = useState<'chats' | 'memory' | null>(null)

  const consent = hasAiConsent(state)
  const changeConsent = async (granted: boolean) => {
    state.setAiConsent(granted)
    setWarning('')
    if (!(await recordConsent(granted))) {
      setWarning(granted ? 'Couldn’t save your consent to the server, so the AI won’t answer yet.' : 'Sharing is off on this device, but the server couldn’t be updated. Try again when online.')
    }
  }
  /** Deleting takes two taps. */
  const confirm = (what: 'chats' | 'memory', run: () => void) => {
    if (armed !== what) return setArmed(what)
    run()
    setArmed(null)
  }

  return (
    <Sheet open={open} onClose={onClose} title="Coach settings & privacy">
      <div className="space-y-5 text-sm">
        <fieldset>
          <legend className="font-bold">Coaching style</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {COACH_TONES.map((t) => <Chip key={t} active={(coach.tone ?? 'friendly') === t} onClick={() => update((d) => setTone(d, t))}>{TONE_LABELS[t]}</Chip>)}
          </div>
          <p className="mt-2 text-xs text-fog">Changes how replies are worded, not what they say. Saved on this device.</p>
        </fieldset>
        <div>
          <Toggle label="Allow an external AI service" checked={consent} onChange={(v) => void changeConsent(v)} />
          <p className="mt-2 text-xs text-fog">
            With permission, AI is used automatically when connected. Photos and ingredient lists you submit for analysis may be shared. Open questions may be sent to an AI provider with a summary of your training, recovery and food logs. With personalisation, recent chat and saved preferences can also be sent. Keep private details out of messages and preferences. Switching off stops new requests but cannot unsend data.
            {status === 'offline' && ' No provider is connected right now, so nothing is being sent.'}
          </p>
          {warning && <p role="alert" className="mt-1 text-xs text-ember">{warning}</p>}
        </div>

        <div>
          <Toggle label="Personalise AI answers" checked={coach.personalise} onChange={(v) => update((d) => setPersonalise(d, v))} />
          <p className="mt-2 text-xs text-fog">Off excludes history and memory. Your question, date, age group, experience, limits, equipment, diet and allergies can still be sent.</p>
        </div>

        <details>
          <summary className="cursor-pointer font-bold">Preview context (excludes question and chat)</summary>
          <pre className="mt-2 max-h-56 overflow-auto rounded-2xl bg-ink p-3 text-[11px] text-fog">{open ? JSON.stringify(buildContext(state, todayKey()), null, 1) : ''}</pre>
        </details>

        <div>
          <h3 className="font-bold">Coaching memory</h3>
          {!coach.memory.length && <p className="mt-1 text-xs text-fog">Nothing saved. Add a preference here, or say “remember that I like morning workouts”.</p>}
          <ul className="mt-2 space-y-2">
            {coach.memory.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 rounded-2xl bg-raised px-3 py-2">
                <span className="min-w-0 [overflow-wrap:anywhere]">{m.text}<small className="block text-fog">{preferenceKind(m.text)} {m.expires && (m.expires <= todayKey() ? '· Expired' : '· Until '+m.expires+' (exclusive)')}</small></span>
                <button type="button" onClick={()=>{setEditing(m.id);setNote(m.text)}}>Edit</button>
                <button type="button" aria-label={`Delete memory: ${m.text}`} className="grid size-9 shrink-0 place-items-center text-fog" onClick={() => update((d) => deleteMemory(d, m.id))}><Trash2 size={15} /></button>
              </li>
            ))}
          </ul>
          {conflicts(coach.memory,note).some(x=>x.id!==editing) && <p>Saving will replace the existing {preferenceKind(note)} preference.</p>}
          {expiry(note,todayKey()) && <p>Temporary · expires {expiry(note,todayKey())}</p>}
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); update((d) => addMemory(d, note, editing || uid())); setNote(''); setEditing('') }}>
            <input aria-label="Add a preference" placeholder="e.g. I prefer short workouts" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
            <Button type="submit" variant="ghost" disabled={!note.trim()}>{editing ? 'Update' : 'Save'}</Button>
            {editing && <button type="button" onClick={()=>{setEditing('');setNote('')}}>Cancel</button>}
          </form>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="danger" disabled={!coach.memory.length} onClick={() => confirm('memory', () => update(clearMemory))}>
            {armed === 'memory' ? 'Tap again to delete' : 'Delete coaching memory'}
          </Button>
          <Button variant="danger" disabled={!coach.conversations.length} onClick={() => confirm('chats', () => update(clearConversations))}>
            {armed === 'chats' ? 'Tap again to delete' : 'Clear all conversations'}
          </Button>
        </div>
        <p className="text-xs text-fog">Conversations are kept for up to 180 days (the latest 20).</p>
      </div>
    </Sheet>
  )
}
