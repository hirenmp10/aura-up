import { Download, HardDrive, Smartphone, Upload } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { storage } from '../services/storage'
import { askToPersist, daysSinceBackup, downloadBackup, parseBackup, persistence, realRecords, restoreBackup, type BackupSummary, type Persistence } from '../services/backup'
import { installState, isAppleMobile, isInstalled, promptInstall } from '../services/install'
import { useStore, type Data } from '../store/useStore'
import { Button, Card, SectionTitle, Sheet } from './ui'
import { CLOUDFLARE } from '../services/cloudflareGateway'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Shown only in guest mode: where the records live, how they can be lost, and how to keep a copy. */
export function GuestData() {
  const records = useStore((s) => realRecords(s))
  const [days, setDays] = useState(daysSinceBackup)
  const [kept, setKept] = useState<Persistence | null>(null)
  const [message, setMessage] = useState('')
  const canPrompt = useSyncExternalStore(installState.subscribe, installState.canPrompt, () => false)
  const installed = isInstalled()
  const { hash } = useLocation()

  useEffect(() => { void persistence().then(setKept) }, [])
  useEffect(() => { if (hash === '#backup') document.getElementById('backup')?.scrollIntoView({ block: 'start' }) }, [hash])

  const backup = () => {
    downloadBackup()
    setDays(daysSinceBackup())
    setMessage('Backup downloaded. Keep the file somewhere safe, such as your cloud drive or email.')
  }

  const backupLine = days === null ? 'You haven’t downloaded a backup from this browser yet.' : days === 0 ? 'Last backup: today.' : `Last backup: ${plural(days, 'day')} ago.`
  return (
    <Card className="mt-4" id="backup">
      <SectionTitle title={CLOUDFLARE ? 'Your data on this device' : 'Guest mode'} />
      <p className="mb-3 text-sm">Your records are saved <b>only in this browser, on this device</b>. {CLOUDFLARE ? 'Signing in doesn’t sync them between devices.' : 'There’s no account and nothing syncs.'}</p>
      <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-fog">
        <li>Clearing this site’s data, clearing your browsing data or storage, or using a private window <b className="text-chalk">removes your records</b>. Uninstalling the app can too.</li>
        <li>On iPhone and iPad, Safari can delete a website’s data if you haven’t used it for 7 days. Adding Aura-Up to your Home Screen avoids that.</li>
        {CLOUDFLARE
          ? <li>The Coach answers with rules built into the app. Open questions go to the AI Coach only if you allow it under Coach → Privacy.</li>
          : <li>The Coach answers with rules built into the app, on this device. Nothing is sent to an AI service.</li>}
        <li>Another phone or browser starts empty. To move your records, download a backup here and restore it there.</li>
      </ul>

      <h3 className="mb-1 text-sm font-bold">Backup</h3>
      <p role="status" className={`mb-3 text-sm ${records && (days === null || days > 14) ? 'text-ember' : 'text-fog'}`}>
        {backupLine}{records ? ` This device holds ${plural(records, 'record')}.` : ''}
      </p>
      <div className="mb-4 flex flex-wrap gap-2">
        <Button onClick={backup}><Download size={15} /> Download backup</Button>
        <RestoreBackup onRestored={() => setMessage('Backup restored on this device.')} />
      </div>
      <p className="mb-4 text-xs text-fog">Progress photos aren’t in the backup. They stay on this device only.</p>

      <h3 className="mb-1 flex items-center gap-2 text-sm font-bold"><HardDrive size={15} /> Storage</h3>
      {kept === 'persisted' && <p className="mb-4 text-sm text-fog">This browser has agreed to keep Aura-Up’s data when space runs low. Clearing it yourself still removes it.</p>}
      {kept === 'best-effort' && (
        <div className="mb-4">
          <p className="mb-2 text-sm text-fog">This browser may clear Aura-Up’s data if the device runs low on space.</p>
          <Button variant="ghost" onClick={() => void askToPersist().then((k) => { setKept(k); if (k !== 'persisted') setMessage('The browser didn’t agree this time. Installing the app and using it regularly makes this more likely; backups protect you either way.') })}>Ask the browser to keep my data</Button>
        </div>
      )}
      {kept === 'unsupported' && <p className="mb-4 text-sm text-fog">This browser can’t promise to keep data. Download backups regularly.</p>}

      {!installed && (
        <>
          <h3 className="mb-1 flex items-center gap-2 text-sm font-bold"><Smartphone size={15} /> Install the app</h3>
          {canPrompt ? <Button variant="ghost" onClick={() => void promptInstall()}>Install Aura-Up</Button>
            : isAppleMobile() ? <p className="text-sm text-fog">In Safari, tap the Share button, then <b className="text-chalk">Add to Home Screen</b>.</p>
              : <p className="text-sm text-fog">Use your browser’s menu and choose <b className="text-chalk">Install app</b> or <b className="text-chalk">Add to Home screen</b>.</p>}
        </>
      )}

      {message && <p role="status" className="mt-3 text-sm text-fog">{message}</p>}
    </Card>
  )
}

/**
 * Picks a backup file, checks it and asks before replacing this device's data.
 * Used in the Guest mode card and on the welcome screen, so a new phone can restore before onboarding.
 */
export function RestoreBackup({ onRestored, link = false }: { onRestored?: () => void; link?: boolean }) {
  const records = useStore((s) => realRecords(s))
  const [restore, setRestore] = useState<{ data: Data; summary: BackupSummary } | null>(null)
  const [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)

  const choose = async (f: File | undefined) => {
    setError('')
    if (!f) return
    const parsed = parseBackup(await f.text())
    if (!parsed.ok) return setError(parsed.error)
    if (!parsed.data.profile) return setError('This backup has no profile in it, so there’s nothing to restore.')
    setRestore({ data: parsed.data, summary: parsed.summary })
  }
  const confirm = () => {
    if (!restore) return
    restoreBackup(restore.data)
    setRestore(null)
    onRestored?.()
  }

  return (
    <>
      {link
        ? <button type="button" className="block w-full text-center text-sm font-bold text-lime underline underline-offset-4" onClick={() => file.current?.click()}>Restore from a backup</button>
        : <Button variant="ghost" onClick={() => file.current?.click()}><Upload size={15} /> Restore from backup</Button>}
      <input ref={file} type="file" accept="application/json,.json" className="hidden" aria-label="Backup file" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = '' }} />
      {error && <p role="alert" className="mt-2 w-full text-sm text-ember">{error}</p>}
      <Sheet open={!!restore} onClose={() => setRestore(null)} title="Restore this backup?">
        {restore && (
          <>
            <p className="mb-2 text-fog">The file holds {plural(restore.summary.workouts, 'workout')}, {plural(restore.summary.food, 'food entry', 'food entries')}, {plural(restore.summary.water, 'water entry', 'water entries')} and {plural(restore.summary.weights, 'weigh-in')}{restore.summary.exportedAt ? `, saved on ${new Date(restore.summary.exportedAt).toLocaleDateString()}` : ''}.</p>
            <p className="mb-5 text-sm text-ember">It <b>replaces</b> everything on this device{records ? `, including ${plural(records, 'record')} not in the file` : ''}. Download a backup of this device first if you might want it back.</p>
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setRestore(null)}>Cancel</Button>
              <Button variant="danger" className="flex-1" onClick={confirm}>Replace and restore</Button>
            </div>
          </>
        )}
      </Sheet>
    </>
  )
}

const SNOOZE = 'fitnessapp:backup-reminder-snoozed'

/** A guest with records and no recent backup is reminded on Home; "Later" hides it for a week. */
export function BackupReminder() {
  const user = useAuth((s) => s.user)
  const records = useStore((s) => realRecords(s))
  const [snoozed, setSnoozed] = useState(() => {
    const until = storage.getItem(SNOOZE) as string | null
    return !!until && Date.now() < Number(until)
  })
  const days = daysSinceBackup()
  if (user || snoozed || records < 3 || (days !== null && days <= 14)) return null
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-ember/50 bg-panel px-4 py-3 text-sm">
      <span className="min-w-0 flex-1">Your {plural(records, 'record')} are saved only in this browser. {days === null ? 'You haven’t made a backup yet.' : `Last backup ${plural(days, 'day')} ago.`}</span>
      <Link to="/profile#backup" className="font-bold text-lime">Back up</Link>
      <button type="button" className="text-fog" onClick={() => { storage.setItem(SNOOZE, String(Date.now() + 7 * 86_400_000)); setSnoozed(true) }}>Later</button>
    </div>
  )
}
