import { useEffect, useState, useSyncExternalStore } from 'react'
import { downloadBackup } from '../services/backup'
import { saveHealth } from '../services/storage'

const subscribe = (fn: () => void) => {
  window.addEventListener('online', fn)
  window.addEventListener('offline', fn)
  return () => {
    window.removeEventListener('online', fn)
    window.removeEventListener('offline', fn)
  }
}

/** Offline indicator and "new version" prompt. The service worker only exists in production builds. */
export function AppStatus() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true)
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)
  const saveFailed = useSyncExternalStore(saveHealth.subscribe, saveHealth.failed, () => false)

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    // Only reload when the user chose to update, not when the first worker takes control.
    const hadController = !!navigator.serviceWorker.controller
    let reloading = false
    const onChange = () => {
      if (hadController && !reloading) {
        reloading = true
        location.reload()
      }
    }
    navigator.serviceWorker.addEventListener('controllerchange', onChange)
    let timer: ReturnType<typeof setInterval> | undefined
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting)
      reg.addEventListener('updatefound', () => {
        const next = reg.installing
        next?.addEventListener('statechange', () => {
          if (next.state === 'installed' && navigator.serviceWorker.controller) setWaiting(next)
        })
      })
      timer = setInterval(() => void reg.update().catch(() => {}), 3600_000)
    }).catch(() => {
      /* the app works without it */
    })
    return () => {
      clearInterval(timer)
      navigator.serviceWorker.removeEventListener('controllerchange', onChange)
    }
  }, [])

  if (online && !waiting && !saveFailed) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex flex-col items-center gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))]">
      {saveFailed && (
        <p role="alert" className="pointer-events-auto flex max-w-md flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-2xl bg-ember px-4 py-2 text-center text-xs font-bold text-ink shadow-lg">
          This browser couldn’t save your latest changes: its storage is full or blocked. They’ll be lost if you close Aura-Up.
          <button type="button" className="underline underline-offset-4" onClick={() => downloadBackup()}>Download a backup now</button>
        </p>
      )}
      {!online && (
        <p role="status" data-testid="offline" className="rounded-full border border-line bg-raised px-4 py-1.5 text-xs font-bold shadow-lg">
          Offline · changes are saved on this device
        </p>
      )}
      {waiting && (
        <p role="status" className="pointer-events-auto flex items-center gap-3 rounded-full bg-lime px-4 py-2 text-xs font-bold text-ink shadow-lg">
          A new version is ready.
          <button type="button" className="underline underline-offset-4" onClick={() => waiting.postMessage('update')}>Update</button>
          <button type="button" aria-label="Dismiss update notice" onClick={() => setWaiting(null)}>Later</button>
        </p>
      )}
    </div>
  )
}
