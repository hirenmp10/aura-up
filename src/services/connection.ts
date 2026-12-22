import { useSyncExternalStore } from 'react'

// Browser connectivity is a hint. Wi-Fi without internet can still report online.
// Only retry a read-only reachability check, never a question, pantry or photo.
const listeners = new Set<() => void>()
let unreachable = false
let retry: ReturnType<typeof setTimeout> | undefined
let probe: AbortController | undefined
const connected = () => typeof navigator === 'undefined' || navigator.onLine !== false
export const connection = () => !connected() ? 'offline' : unreachable ? 'unreachable' : 'online'
function notify() { listeners.forEach(fn=>fn()) }
function clear() {
  clearTimeout(retry)
  probe?.abort()
  probe = undefined
  unreachable = false
}
function changed() { clear(); notify() }
function schedule() {
  clearTimeout(retry)
  if (listeners.size && connected() && unreachable) retry = setTimeout(check, 12000)
}
async function check() {
  if (!unreachable || !connected() || probe) return
  const controller = probe = new AbortController()
  const timeout = setTimeout(()=>controller.abort(),5000)
  try {
    const r = await fetch('/api/coach',{cache:'no-store',redirect:'manual',headers:{accept:'application/json'},signal:controller.signal})
    if (probe === controller && (r.status === 401 || r.headers.get('content-type')?.includes('application/json'))) reached()
  } catch { /* Retry only while disconnected from this service. */ }
  finally {
    clearTimeout(timeout)
    if (probe === controller) { probe = undefined; schedule() }
  }
}
export function reached() { if (unreachable) changed() }
export function networkFailure() {
  if (!listeners.size || !connected() || unreachable) return
  unreachable = true
  notify()
  schedule()
}
function subscribe(fn:()=>void) {
  if (!listeners.size) {
    window.addEventListener('online',changed)
    window.addEventListener('offline',changed)
    window.addEventListener('focus',check)
  }
  listeners.add(fn)
  return ()=>{
    listeners.delete(fn)
    if (!listeners.size) {
      clear()
      window.removeEventListener('online',changed)
      window.removeEventListener('offline',changed)
      window.removeEventListener('focus',check)
    }
  }
}
export const useConnection = () => useSyncExternalStore(subscribe,connection,connection)
