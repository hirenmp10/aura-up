import { CloudOff, LogOut, RefreshCw } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { logout, useAuth } from '../auth/useAuth'
import { friendlyError } from '../auth/validation'
import { dismissImport, isImportDismissed, markImported, mergeGuest, pendingGuestData } from '../services/guestImport'
import { supabase } from '../services/supabase'
import { syncNow, useSync } from '../services/sync/controller'
import { useStore } from '../store/useStore'
import { Toggle } from './ProfileFields'
import { SyncConflicts } from './SyncConflicts'
import { Button, Card, SectionTitle, Sheet } from './ui'

export function syncLabel(state: string, pending: number) {
  if (state === 'syncing') return 'Syncing…'
  if (state === 'error') return pending ? `Sync failed · ${pending} change${pending === 1 ? '' : 's'} saved on this device` : 'Can’t reach the server'
  return pending ? `${pending} change${pending === 1 ? '' : 's'} waiting to sync` : 'All changes synced'
}

export function AccountCard() {
  const user = useAuth((s) => s.user)
  const { state, pending } = useSync()
  const [open, setOpen] = useState(false)
  const [remove, setRemove] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const close = useCallback(() => setOpen(false), [])
  const canImport = user ? pendingGuestData(user.id) : null

  if (!user) {
    return (
      <Card className="mt-4">
        <SectionTitle title="Account" />
        <p className="mb-4 flex items-start gap-2 text-sm text-fog">
          <CloudOff size={18} className="shrink-0" />
          {supabase ? 'You’re in guest mode. Create an account to back up and sync your data.' : 'Guest mode. Cloud accounts aren’t configured for this install.'}
        </p>
        {supabase && <Button onClick={() => navigate('/auth/login')}>Log in or sign up</Button>}
      </Card>
    )
  }

  const confirmLogout = async () => {
    setBusy(true)
    setError('')
    try {
      await logout(remove && pending === 0)
      navigate('/auth/login', { replace: true })
    } catch (e) {
      setError(friendlyError(e))
      setBusy(false)
    }
  }

  return (
    <Card className="mt-4">
      <SectionTitle title="Account" />
      <p className="font-bold">{user.email}</p>
      <p role="status" className="mb-4 text-sm text-fog">{syncLabel(state, pending)}</p>
      <SyncConflicts />
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" disabled={state === 'syncing'} onClick={() => void syncNow()}><RefreshCw size={15} /> Sync now</Button>
        {canImport && <Button variant="ghost" onClick={() => importInto(user.id)}>Import guest data</Button>}
        <Button variant="danger" onClick={() => { setRemove(false); setError(''); setOpen(true) }}><LogOut size={15} /> Log out</Button>
      </div>
      <Sheet open={open} onClose={close} title="Log out?">
        {pending > 0
          ? <p className="mb-4 text-ember">{pending} change{pending === 1 ? ' has' : 's have'} not synced yet. They stay on this device and sync the next time you log in.</p>
          : <div className="mb-4"><Toggle label="Also remove my data from this device" checked={remove} onChange={setRemove} />{remove && <p className="mt-2 text-xs text-fog">This includes your progress photos. They exist only here, so they can’t be restored by logging in again.</p>}</div>}
        {error && <p role="alert" className="mb-3 text-sm text-ember">{error}</p>}
        <div className="flex gap-2">
          <Button variant="ghost" className="flex-1" onClick={close}>Cancel</Button>
          <Button variant="danger" className="flex-1" disabled={busy} onClick={confirmLogout}>{busy ? 'Logging out…' : 'Log out'}</Button>
        </div>
      </Sheet>
    </Card>
  )
}

function importInto(userId: string) {
  const guest = pendingGuestData(userId)
  if (!guest) return
  useStore.setState(mergeGuest(useStore.getState(), guest))
  markImported(userId, guest)
}

/** Explicit, one-time offer to copy guest data into the signed-in account. */
export function ImportPrompt({ onDone }: { onDone?: () => void }) {
  const userId = useAuth((s) => s.user!.id)
  const [guest] = useState(() => (isImportDismissed(userId) ? null : pendingGuestData(userId)))
  const [open, setOpen] = useState(!!guest)
  const finish = useCallback(() => { setOpen(false); onDone?.() }, [onDone])
  const skip = useCallback(() => { dismissImport(userId); finish() }, [userId, finish])
  if (!guest) return null
  return (
    <Sheet open={open} onClose={skip} title="Import guest data?">
      <p className="mb-3 text-fog">This device has guest data you can copy into your account:</p>
      <ul className="mb-4 grid grid-cols-2 gap-2 text-sm font-bold">
        <li>{guest.workouts.length} workouts</li><li>{guest.food.length} food entries</li>
        <li>{guest.water.length} water entries</li><li>{guest.weights.length} weigh-ins</li>
      </ul>
      <p className="mb-5 text-xs text-fog">Demo data is not copied. Your guest copy stays on this device. Only import it if it’s yours.</p>
      <div className="flex gap-2">
        <Button variant="ghost" className="flex-1" onClick={skip}>Not now</Button>
        <Button className="flex-1" onClick={() => { importInto(userId); finish() }}>Import</Button>
      </div>
    </Sheet>
  )
}
