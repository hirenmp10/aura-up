import type { StateStorage } from 'zustand/middleware'

/**
 * Persistence boundary. The store only talks to this interface, so a future
 * Supabase adapter (same three async-capable methods) can replace localStorage
 * without touching any UI code.
 */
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
    } catch (err) {
      console.warn('FitnessApp: could not save data', err)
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
