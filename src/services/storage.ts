import type { StateStorage } from 'zustand/middleware'

/**
 * Persistence boundary. The store only talks to this interface, so a future
 * Supabase adapter (same three async-capable methods) can replace localStorage
 * without touching any UI code.
 */
/**
 * Whether the last save to this browser failed (storage full, blocked or unavailable).
 * A failed save is shown to the person, because guest records exist nowhere else.
 */
let saveFailed = false
const listeners = new Set<() => void>()
const setSaveFailed = (failed: boolean) => {
  if (failed === saveFailed) return
  saveFailed = failed
  listeners.forEach((fn) => fn())
}
export const saveHealth = {
  subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } },
  failed: () => saveFailed,
}

export const localAdapter: StateStorage = {
  getItem: (key) => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  setItem: (key, value) => {
    try {
      localStorage.setItem(key, value)
      setSaveFailed(false)
    } catch (err) {
      setSaveFailed(true)
      console.warn('Aura-Up: could not save data', err)
    }
  },
  removeItem: (key) => {
    try {
      localStorage.removeItem(key)
    } catch {
      /* storage unavailable */
    }
  },
}

export const storage: StateStorage = localAdapter
export const STORAGE_KEY = 'fitnessapp:v1'
