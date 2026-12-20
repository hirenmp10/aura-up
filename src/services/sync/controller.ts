import { create } from 'zustand'
import { CONSENT_VERSION } from '../../../supabase/functions/_shared/protocol'
import { setConsent } from '../../store/coach'
import { useStore } from '../../store/useStore'
import { readRaw } from '../owner'
import { storage } from '../storage'
import { supabase } from '../supabase'
import { EMPTY_STATE, pendingChanges, resolveConflict, syncOnce, type Conflict, type SyncState } from './engine'
import { supabaseRemote } from './supabaseRemote'

export const useSync = create<{ state: 'idle' | 'syncing' | 'synced' | 'error'; pending: number; conflicts: Conflict[] }>(() => ({ state: 'idle', pending: 0, conflicts: [] }))

const baseKey = (userId: string) => `fitnessapp:sync:${userId}`
export const loadBase = (userId: string): SyncState => {
  try {
    const saved = JSON.parse(readRaw(baseKey(userId)) ?? 'null')
    if (!saved) return EMPTY_STATE
    // Older versions stored only the rows; the next sync then downloads everything once.
    return saved.v === 2 ? saved : { ...EMPTY_STATE, rows: saved }
  } catch {
    return EMPTY_STATE
  }
}
const saveBase = (userId: string, s: SyncState) => void storage.setItem(baseKey(userId), JSON.stringify({ v: 2, ...s }))
export const clearBase = (userId: string) => void storage.removeItem(baseKey(userId))

let current: string | null = null
let running: Promise<boolean> | null = null
let teardown = () => {}

const refreshPending = () => {
  if (current) useSync.setState({ pending: pendingChanges(useStore.getState(), loadBase(current).rows) })
}

/** Runs one sync. Resolves false on failure; local changes stay queued. */
export function syncNow(): Promise<boolean> {
  const userId = current
  if (!userId || !supabase) return Promise.resolve(false)
  if (running) return running
  useSync.setState({ state: 'syncing' })
  running = syncOnce({
    remote: supabaseRemote(supabase, userId),
    getData: () => useStore.getState(),
    setData: (d) => useStore.setState(d),
    loadBase: () => loadBase(userId),
    saveBase: (s) => saveBase(userId, s),
    isCurrent: () => current === userId,
  })
    .then((conflicts) => {
      if (current === userId) useSync.setState({ state: 'synced', conflicts })
      return true
    })
    .catch(() => {
      // Deliberately not logging the error: it can echo health data from the payload.
      if (current === userId) useSync.setState({ state: 'error' })
      return false
    })
    .finally(() => {
      running = null
      if (current === userId) refreshPending()
    })
  return running
}

/** Carries out the user's choice for a record that was edited in two places. */
export async function resolve(conflict: Conflict, keep: 'mine' | 'theirs') {
  const userId = current
  if (!userId) return
  await running
  saveBase(userId, resolveConflict(loadBase(userId), conflict, keep, useStore.getState()))
  useSync.setState((s) => ({ conflicts: s.conflicts.filter((c) => c.key !== conflict.key) }))
  await syncNow()
}

export function startSync(userId: string) {
  stopSync()
  current = userId
  let timer: ReturnType<typeof setTimeout> | undefined
  const schedule = () => {
    refreshPending()
    clearTimeout(timer)
    if (useSync.getState().pending) timer = setTimeout(syncNow, 1500)
  }
  const unsubscribe = useStore.subscribe(schedule)
  const retry = setInterval(() => useSync.getState().pending && syncNow(), 30000)
  const onOnline = () => void syncNow()
  window.addEventListener('online', onOnline)
  teardown = () => {
    unsubscribe()
    clearTimeout(timer)
    clearInterval(retry)
    window.removeEventListener('online', onOnline)
  }
  refreshPending()
  void restoreConsent(userId)
}

/**
 * The server's newest consent record is the user's choice; this device follows it after a sign-in.
 * Without it, a sign-out and sign-in showed the Coach switch as off while the server still had it on.
 * A failed read changes nothing. Older consent versions are not carried forward.
 */
export async function restoreConsent(userId: string) {
  try {
    const { data, error } = await supabase!.from('ai_consent_records').select('version, granted').eq('user_id', userId).order('id', { ascending: false }).limit(1)
    if (error || current !== userId || !data?.length) return
    const granted = data[0].version === CONSENT_VERSION && data[0].granted === true
    const s = useStore.getState()
    if ((s.aiConsent && s.coach.consentVersion === CONSENT_VERSION) !== granted) useStore.setState(setConsent(s, granted))
  } catch {
    // offline: keep the local switch
  }
}

export function stopSync() {
  teardown()
  teardown = () => {}
  current = null
  running = null
  useSync.setState({ state: 'idle', pending: 0, conflicts: [] })
}
