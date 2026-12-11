import { Bell, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { dueReminders, KINDS, type ReminderKind, type ReminderPrefs } from '../engine/reminders'
import { todayKey } from '../lib/date'
import { useStore, type Data } from '../store/useStore'
import { Toggle } from './ProfileFields'
import { useNow } from './RestTimer'
import { Button, Card, SectionTitle } from './ui'

const change = (patch: (p: ReminderPrefs) => Partial<ReminderPrefs>) =>
  useStore.getState().update((d: Data) => ({ reminders: { ...d.reminders, ...patch(d.reminders) } }))

const canNotify = () => typeof Notification !== 'undefined'

async function show(kind: ReminderKind) {
  const options = { body: KINDS[kind].text, tag: `fitnessapp-${kind}`, icon: '/icons/icon-192.png' }
  try {
    // Mobile browsers only allow notifications through the service worker.
    const registration = await navigator.serviceWorker?.getRegistration()
    if (registration) await registration.showNotification('FitnessApp', options)
    else new Notification('FitnessApp', options)
  } catch {
    /* the in-app reminder is still shown */
  }
}

/** In-app reminder, plus a system notification if the user turned that on. */
export function ReminderBanner() {
  const now = useNow(60000)
  const state = useStore()
  const due = dueReminders(state, new Date(Math.max(now, Date.now())))
  const kind = due[0]
  const today = todayKey()
  const notify = !!kind && state.reminders.notify && state.reminders.notified[kind] !== today

  useEffect(() => {
    if (!notify || !canNotify() || Notification.permission !== 'granted') return
    change((p) => ({ notified: { ...p.notified, [kind]: today } }))
    void show(kind)
  }, [notify, kind, today])

  if (!kind) return null
  return (
    <div className="mb-5 flex items-center gap-3 rounded-2xl border border-line bg-panel px-4 py-3 text-sm" data-testid="reminder">
      <Bell size={17} className="shrink-0 text-lime" />
      <Link to={KINDS[kind].to} className="flex-1 font-bold">{KINDS[kind].text}</Link>
      <button type="button" aria-label="Dismiss reminder for today" onClick={() => change((p) => ({ dismissed: { ...p.dismissed, [kind]: today } }))} className="grid size-8 shrink-0 place-items-center text-fog">
        <X size={16} />
      </button>
    </div>
  )
}

export function ReminderSettings() {
  const prefs = useStore((s) => s.reminders)
  const [permission, setPermission] = useState(() => (canNotify() ? Notification.permission : 'denied'))
  const time = 'rounded-xl bg-raised px-2 py-2 text-sm'
  const anyOn = Object.values(prefs.items).some((i) => i.on)

  // Permission is only requested from this tap, never on page load.
  const setNotify = async (on: boolean) => {
    if (!on) return change(() => ({ notify: false }))
    const result = await Notification.requestPermission()
    setPermission(result)
    change(() => ({ notify: result === 'granted' }))
  }

  return (
    <Card className="mt-4">
      <SectionTitle
        title="Reminders"
        action={anyOn && <Button variant="ghost" className="!min-h-9" onClick={() => change((p) => ({ notify: false, items: Object.fromEntries(Object.entries(p.items).map(([k, v]) => [k, { ...v, on: false }])) as ReminderPrefs['items'] }))}>Turn all off</Button>}
      />
      <p className="mb-3 text-sm text-fog">Reminders appear while FitnessApp is open. There are no background push notifications: nothing arrives when the app is closed.</p>
      <ul className="space-y-2">
        {(Object.keys(KINDS) as ReminderKind[]).map((k) => (
          <li key={k} className="flex items-center gap-3">
            <div className="flex-1">
              <Toggle label={KINDS[k].label} checked={prefs.items[k].on} onChange={(on) => change((p) => ({ items: { ...p.items, [k]: { ...p.items[k], on } } }))} />
            </div>
            <input type="time" aria-label={`${KINDS[k].label} time`} className={time} value={prefs.items[k].time} disabled={!prefs.items[k].on}
              onChange={(e) => e.target.value && change((p) => ({ items: { ...p.items, [k]: { ...p.items[k], time: e.target.value } }, dismissed: { ...p.dismissed, [k]: undefined } }))} />
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-bold">Quiet from</span>
        <input type="time" aria-label="Quiet hours start" className={time} value={prefs.quietFrom} onChange={(e) => e.target.value && change(() => ({ quietFrom: e.target.value }))} />
        <span className="font-bold">to</span>
        <input type="time" aria-label="Quiet hours end" className={time} value={prefs.quietTo} onChange={(e) => e.target.value && change(() => ({ quietTo: e.target.value }))} />
      </div>
      {canNotify() && (
        <div className="mt-4">
          <Toggle label="Also show a system notification (while the app is open)" checked={prefs.notify && permission === 'granted'} onChange={(on) => void setNotify(on)} />
          {permission === 'denied' && <p className="mt-1 text-xs text-fog">Notifications are blocked in your browser’s site settings.</p>}
        </div>
      )}
    </Card>
  )
}
