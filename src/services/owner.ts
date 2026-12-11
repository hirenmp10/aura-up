import { initial, upgradeData, useStore, type Data } from '../store/useStore'
import { STORAGE_KEY, storage } from './storage'

/**
 * Each owner has a separate storage key. Guest data stays under the original key,
 * so nothing saved before accounts existed is moved or lost.
 */
export const dataKey = (userId: string | null) => (userId ? `${STORAGE_KEY}:user:${userId}` : STORAGE_KEY)

export const readRaw = (key: string) => storage.getItem(key) as string | null

export function readData(userId: string | null): Data | null {
  const raw = readRaw(dataKey(userId))
  if (!raw) return null
  try {
    return upgradeData(JSON.parse(raw).state)
  } catch {
    // keep the unreadable copy rather than overwriting it
    storage.setItem(`${dataKey(userId)}:unreadable`, raw)
    return null
  }
}

/**
 * Reloads the store when another tab saves, so a stale tab can't overwrite newer data
 * or finish the same workout again.
 */
export function followOtherTabs(target: Pick<Window, 'addEventListener'> = window) {
  target.addEventListener('storage', (e) => {
    const key = useStore.persist.getOptions().name
    if ((e as StorageEvent).key === key && (e as StorageEvent).newValue) void useStore.persist.rehydrate()
  })
}

/** Swaps the in-memory store to another owner. State is fully replaced, never merged. */
export function openOwner(userId: string | null) {
  const data = readData(userId) ?? initial
  useStore.persist.setOptions({ name: dataKey(userId) })
  useStore.setState({ ...data })
}
