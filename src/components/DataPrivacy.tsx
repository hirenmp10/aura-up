import { Download, Trash2 } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { deleteAccount, logout, logoutOtherDevices, reloadFromServer, useAuth } from '../auth/useAuth'
import { addDays, todayKey } from '../lib/date'
import { recordConsent } from '../services/aiGateway'
import { deleteHistory, exportAll, HISTORY, type HistoryKind } from '../services/privacy'
import { useSync } from '../services/sync/controller'
import { clearConversations, clearMemory, hasAiConsent, setConsent } from '../store/coach'
import { useStore } from '../store/useStore'
import { Toggle } from './ProfileFields'
import { Button, Card, SectionTitle, Sheet } from './ui'

const RANGES = [{ days: 0, label: 'All time' }, { days: 30, label: 'Older than 30 days' }, { days: 90, label: 'Older than 90 days' }, { days: 365, label: 'Older than a year' }]
const input = 'w-full rounded-xl bg-raised px-3 py-3'

export function DataPrivacy() {
  const user = useAuth((s) => s.user)
  const { pending, conflicts } = useSync()
  const update = useStore((s) => s.update)
  const consent = useStore(hasAiConsent)
  const memories = useStore((s) => s.coach.memory.length)
  const chats = useStore((s) => s.coach.conversations.length)
  const navigate = useNavigate()
  const [sheet, setSheet] = useState<'history' | 'delete' | null>(null)
  const [kinds, setKinds] = useState<HistoryKind[]>([])
  const [range, setRange] = useState(0)
  const [armed, setArmed] = useState(false)
  const [password, setPassword] = useState('')
  const [typed, setTyped] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const close = useCallback(() => { setSheet(null); setArmed(false); setPassword(''); setTyped(''); setError('') }, [])

  const download = () => {
    const url = URL.createObjectURL(new Blob([exportAll(useStore.getState(), user?.email)], { type: 'application/json' }))
    Object.assign(document.createElement('a'), { href: url, download: `aura-up-${todayKey()}.json` }).click()
    URL.revokeObjectURL(url)
  }
  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await action()
      setMessage(done)
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
      return false
    } finally {
      setBusy(false)
    }
  }
  const removeHistory = () => {
    if (!armed) return setArmed(true)
    update((d) => deleteHistory(d, kinds, range ? addDays(todayKey(), -range) : undefined))
    close()
    setKinds([])
    setMessage('History deleted.')
  }
  const withdraw = () => {
    update((d) => setConsent(d, false))
    void run(async () => {
      if (user && !(await recordConsent(false))) throw new Error('This device has stopped sending, but the server couldn’t be told. Try again when online.')
    }, 'AI consent withdrawn.')
  }

  return (
    <Card className="mt-4">
      <SectionTitle title="Privacy" />
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" onClick={download}><Download size={15} /> Export my data</Button>
        <Button variant="ghost" onClick={() => setSheet('history')}><Trash2 size={15} /> Delete history</Button>
        {consent && <Button variant="ghost" onClick={withdraw}>Withdraw AI consent</Button>}
        {chats > 0 && <Button variant="ghost" onClick={() => { update(clearConversations); setMessage('Conversations deleted.') }}>Delete conversations</Button>}
        {memories > 0 && <Button variant="ghost" onClick={() => { update(clearMemory); setMessage('Coaching memory deleted.') }}>Delete coaching memory</Button>}
      </div>
      <p className="mt-2 text-xs text-fog">If a screen fails, Aura-Up keeps a short error note on this device only: the screen, the error type and the time, with emails, links, ids and numbers removed. Nothing is sent; you can copy a note to share it.</p>
      <p className="mt-2 text-xs text-fog">The export doesn’t include progress photos. They are stored only on this device and are managed under Progress, Measurements.</p>

      {user && (
        <>
          <h3 className="mb-2 mt-5 text-sm font-bold">This device and sessions</h3>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" disabled={busy || pending > 0 || conflicts.length > 0} onClick={() => void run(reloadFromServer, 'Local copy replaced from your account.')}>Clear local cache</Button>
            <Button variant="ghost" disabled={busy} onClick={() => void run(logoutOtherDevices, 'Other devices will be signed out.')}>Log out other devices</Button>
            <Button variant="ghost" disabled={busy || pending > 0} onClick={() => void run(async () => { await logout(true, 'global'); navigate('/auth/login', { replace: true }) }, '')}>Log out everywhere</Button>
            <Button variant="danger" onClick={() => setSheet('delete')}>Delete account</Button>
          </div>
          {pending > 0 && <p className="mt-2 text-xs text-fog">Clearing the cache and logging out everywhere wait until your changes have synced.</p>}
        </>
      )}
      {message && <p role="status" className="mt-3 text-sm text-fog">{message}</p>}
      {error && !sheet && <p role="alert" className="mt-3 text-sm text-ember">{error}</p>}

      <Sheet open={sheet === 'history'} onClose={close} title="Delete history">
        <div className="mb-3 space-y-1">
          {(Object.keys(HISTORY) as HistoryKind[]).map((k) => (
            <Toggle key={k} label={HISTORY[k]} checked={kinds.includes(k)} onChange={(on) => { setArmed(false); setKinds(on ? [...kinds, k] : kinds.filter((x) => x !== k)) }} />
          ))}
        </div>
        <select aria-label="Time range" className={`${input} mb-3`} value={range} onChange={(e) => { setArmed(false); setRange(Number(e.target.value)) }}>
          {RANGES.map((r) => <option key={r.days} value={r.days}>{r.label}</option>)}
        </select>
        <p className="mb-4 text-xs text-fog">This can’t be undone{user ? ', and also removes the records from your account' : ''}. Export first if you want a copy. Progress photos aren’t affected; delete them on the Measurements screen.</p>
        <Button variant="danger" className="w-full" disabled={!kinds.length} onClick={removeHistory}>{armed ? 'Tap again to delete' : 'Delete selected'}</Button>
      </Sheet>

      <Sheet open={sheet === 'delete'} onClose={close} title="Delete account">
        <p className="mb-4 text-fog">This permanently deletes your account and everything stored in it, and your progress photos on this device. Export your data first if you want a copy; the export doesn’t include photos.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              await deleteAccount(password)
              navigate('/auth/login', { replace: true })
            }, 'Account deleted.')
          }}
          className="space-y-3"
        >
          <input className={input} type="password" autoComplete="current-password" aria-label="Your password" placeholder="Your password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <input className={input} aria-label="Type DELETE to confirm" placeholder="Type DELETE to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} />
          {error && <p role="alert" className="text-sm text-ember">{error}</p>}
          <Button variant="danger" className="w-full" type="submit" disabled={busy || !password || typed !== 'DELETE'}>{busy ? 'Deleting…' : 'Delete my account'}</Button>
        </form>
      </Sheet>
    </Card>
  )
}
