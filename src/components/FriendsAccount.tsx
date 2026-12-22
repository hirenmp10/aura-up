import { LogOut, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { deleteServerRecords, refreshAccount, setAiEnabled, signOut, useCloudAccount, type SignOutScope } from '../services/cloudflareGateway'
import { useStore } from '../store/useStore'
import { Toggle } from './ProfileFields'
import { Button, Card, ProgressBar, SectionTitle, Sheet } from './ui'

/**
 * The account card on the friends-only Cloudflare site. Sign-in is Sign in with Google, so there is no password
 * here: only who is signed in, the AI allowance, sign-out (this device or everywhere), deleting the server's records
 * and, for the owner, the switch that pauses the AI for everyone and the one that signs everyone out.
 */
export function FriendsAccount() {
  const { me, problem, loading } = useCloudAccount()
  const [sheet, setSheet] = useState<'delete' | 'pause' | 'everyone' | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const close = useCallback(() => setSheet(null), [])

  useEffect(() => { void refreshAccount() }, [])

  const removeRecords = async () => {
    setBusy(true)
    setError('')
    const r = await deleteServerRecords()
    setBusy(false)
    if (!r.ok) return setError('The server couldn’t be reached. Nothing was deleted; try again when online.')
    // The server no longer holds consent, so sharing is switched off here too.
    useStore.getState().setAiConsent(false)
    setSheet(null)
    setMessage('Your AI records on the server were deleted, and AI sharing is off on this device.')
  }
  const leave = async (scope: SignOutScope) => {
    setBusy(true)
    setError('')
    const r = await signOut(scope)
    setBusy(false)
    if (!r.ok && r.problem !== 'signed_out') {
      setSheet(null)
      setError(r.problem === 'offline' ? 'You’re offline. Signing out needs a connection, so you’re still signed in.' : 'Couldn’t sign out. Try again.')
    }
  }
  const switchAi = async (enabled: boolean) => {
    setBusy(true)
    setError('')
    const r = await setAiEnabled(enabled, enabled ? undefined : 'Paused by the owner')
    setBusy(false)
    setSheet(null)
    if (!r.ok) setError('Couldn’t change the AI switch. Try again.')
    else setMessage(enabled ? 'The AI Coach is on again for everyone.' : 'The AI Coach is paused for everyone. The app’s own coach keeps answering.')
  }

  if (!me) {
    return (
      <Card className="mt-4" id="friends-account">
        <SectionTitle title="Account" />
        <p role="status" className="mb-3 text-sm text-fog">
          {problem === 'signed_out' ? 'You’re signed out. Your data on this device is safe; sign in again with Google to use the AI Coach.'
            : problem === 'offline' ? 'You’re offline. Everything on this device still works; the AI Coach needs a connection.'
            : loading ? 'Checking your sign-in…' : 'Couldn’t check your sign-in.'}
        </p>
        <div className="flex flex-wrap gap-2">
          {problem === 'signed_out' ? <Button onClick={() => location.reload()}>Sign in again</Button> : <Button variant="ghost" disabled={loading} onClick={() => void refreshAccount()}><RefreshCw size={15} /> Try again</Button>}
        </div>
      </Card>
    )
  }

  const { usage, ai } = me
  const aiLine = !ai.configured ? 'The AI Coach isn’t switched on for this site yet. The app’s own coach answers meanwhile.'
    : ai.paused ? 'The AI Coach is paused by the owner. The app’s own coach answers meanwhile.'
    : `AI Coach: ${usage.today} of ${usage.perDay} questions used today (resets at midnight UTC).`
  return (
    <Card className="mt-4" id="friends-account">
      <SectionTitle title="Account" />
      <p className="font-bold break-all">{me.email}</p>
      <p className="mb-3 flex items-start gap-2 text-sm text-fog"><ShieldCheck size={17} className="shrink-0 text-lime" /> Friends-only beta. You signed in with this Google account.</p>
      <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-fog">
        <li>Your workouts, meals, photos and progress stay in this browser, on this device. Download a backup below to move them.</li>
        <li>The AI Coach only sees what you allow under Coach → Privacy. The Coach server keeps consent, request IDs, usage and sign-in details. Optional scale sync stores encrypted reports separately. Erase them in Measurements before deleting local records.</li>
        <li>Signing out removes this site’s offline copy from this browser. Your records stay on the device until you delete them under Privacy.</li>
      </ul>
      <p role="status" className="mb-2 text-sm">{aiLine}</p>
      {ai.configured && !ai.paused && <div className="mb-4"><ProgressBar value={usage.today} max={Math.max(1, usage.perDay)} /></div>}
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" disabled={busy} onClick={() => void leave('this_device')}><LogOut size={15} /> Sign out</Button>
        <Button variant="ghost" disabled={busy} onClick={() => void leave('everywhere')}><LogOut size={15} /> Sign out everywhere</Button>
        <Button variant="ghost" onClick={() => setSheet('delete')}><Trash2 size={15} /> Delete my AI records</Button>
      </div>

      {me.owner && (
        <div className="mt-5 rounded-2xl bg-ink p-3">
          <h3 className="mb-1 text-sm font-bold">Owner controls</h3>
          {usage.perDayTotal !== undefined && <p className="mb-2 text-xs text-fog">Everyone today: {usage.everyoneToday ?? 0} of {usage.perDayTotal} AI questions.</p>}
          <Toggle label="AI Coach for everyone" checked={ai.configured && !ai.paused} onChange={(on) => on ? void switchAi(true) : setSheet('pause')} />
          <p className="mt-1 text-xs text-fog">The emergency switch. Off stops every AI request on the next question; nothing else changes.</p>
          <Button variant="ghost" className="mt-3" onClick={() => setSheet('everyone')}><LogOut size={15} /> Sign everyone out</Button>
          <p className="mt-1 text-xs text-fog">Ends every session, yours included. To remove someone for good, take them off the invite list.</p>
        </div>
      )}
      {message && <p role="status" className="mt-3 text-sm text-fog">{message}</p>}
      {error && !sheet && <p role="alert" className="mt-3 text-sm text-ember">{error}</p>}

      <Sheet open={sheet === 'delete'} onClose={close} title="Delete my AI records">
        <p className="mb-3 text-fog">This deletes what the server holds about you: your consent records and request ids. It also switches AI sharing off on this device.</p>
        <p className="mb-5 text-sm text-fog">This month’s usage counts stay until the month ends, so daily limits stay fair. Your workouts and other data on this device are not touched; delete them under Privacy.</p>
        {error && <p role="alert" className="mb-3 text-sm text-ember">{error}</p>}
        <div className="flex gap-2">
          <Button variant="ghost" className="flex-1" onClick={close}>Cancel</Button>
          <Button variant="danger" className="flex-1" disabled={busy} onClick={() => void removeRecords()}>{busy ? 'Deleting…' : 'Delete'}</Button>
        </div>
      </Sheet>
      <Sheet open={sheet === 'everyone'} onClose={close} title="Sign everyone out?">
        <p className="mb-5 text-fog">Every friend, and you, will need to sign in with Google again. Nobody’s data on their own device is touched.</p>
        <div className="flex gap-2">
          <Button variant="ghost" className="flex-1" onClick={close}>Cancel</Button>
          <Button variant="danger" className="flex-1" disabled={busy} onClick={() => void leave('everyone')}>Sign everyone out</Button>
        </div>
      </Sheet>
      <Sheet open={sheet === 'pause'} onClose={close} title="Pause the AI for everyone?">
        <p className="mb-5 text-fog">Every friend’s Coach switches to the app’s own answers from their next question until you turn it back on.</p>
        <div className="flex gap-2">
          <Button variant="ghost" className="flex-1" onClick={close}>Cancel</Button>
          <Button variant="danger" className="flex-1" disabled={busy} onClick={() => void switchAi(false)}>Pause AI</Button>
        </div>
      </Sheet>
    </Card>
  )
}
