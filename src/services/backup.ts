/**
 * Backup and restore of this device's records as a JSON file.
 *
 * In guest mode the browser holds the only copy, so a backup file is the only way to move data to another
 * device or get it back after the browser's storage is cleared. Restore replaces this device's records (it
 * never merges), only in guest mode, and only after the file has been read and checked.
 */
import { todayKey } from '../lib/date'
import { initial, upgradeData, useStore, type Data } from '../store/useStore'
import { exportAll } from './privacy'
import { storage } from './storage'

const LAST_BACKUP = 'fitnessapp:last-backup'
/** Far larger than a year of daily logging; refuses anything that isn't a plausible backup. */
export const MAX_BACKUP_BYTES = 25 * 1024 * 1024
/** Records that carry a date; each must be an object with a string date, or the file is refused. */
const DATED = ['food', 'water', 'weights', 'workouts', 'checkIns', 'measurements', 'soreness'] as const

export function lastBackup(): string | null {
  return (storage.getItem(LAST_BACKUP) as string | null) ?? null
}

/** Days since the last backup from this browser, or null if there has never been one. */
export function daysSinceBackup(today = todayKey()): number | null {
  const at = lastBackup()
  if (!at) return null
  return Math.max(0, Math.round((Date.parse(`${today}T12:00:00`) - Date.parse(`${at.slice(0, 10)}T12:00:00`)) / 86_400_000))
}

/** Records the person created (demo data excluded): what a lost browser would cost them. */
export function realRecords(d: Pick<Data, 'workouts' | 'food' | 'water' | 'weights'>) {
  return [d.workouts, d.food, d.water, d.weights].reduce((n, list) => n + list.filter((x) => !(x as { demo?: boolean }).demo).length, 0)
}

/** Downloads a backup file and remembers when, so the app can remind guests who haven't made one. */
export function downloadBackup(email?: string) {
  const url = URL.createObjectURL(new Blob([exportAll(useStore.getState(), email)], { type: 'application/json' }))
  Object.assign(document.createElement('a'), { href: url, download: `aura-up-${todayKey()}.json` }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  storage.setItem(LAST_BACKUP, new Date().toISOString())
}

export interface BackupSummary { workouts: number; food: number; water: number; weights: number; exportedAt: string | null }
export type ParsedBackup = { ok: true; data: Data; summary: BackupSummary } | { ok: false; error: string }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Reads and checks a backup file. Nothing is changed here. */
export function parseBackup(text: string): ParsedBackup {
  if (text.length > MAX_BACKUP_BYTES) return { ok: false, error: 'This file is too large to be an Aura-Up backup.' }
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    return { ok: false, error: 'This file isn’t an Aura-Up backup (it isn’t readable JSON).' }
  }
  if (!isObject(file) || file.app !== 'Aura-Up' || !isObject(file.data)) return { ok: false, error: 'This file isn’t an Aura-Up backup.' }
  const raw = file.data
  const data: Partial<Data> = {}
  for (const key of Object.keys(initial) as (keyof Data)[]) {
    if (!(key in raw) || raw[key] === undefined) continue
    const want = initial[key], got = raw[key]
    const fits = Array.isArray(want) ? Array.isArray(got)
      : want === null ? got === null || isObject(got)
        : isObject(want) ? isObject(got)
          : typeof got === typeof want
    if (!fits) return { ok: false, error: `The backup’s “${key}” section is damaged, so nothing was restored.` }
    ;(data as Record<string, unknown>)[key] = got
  }
  for (const key of DATED) {
    const list = data[key] as unknown[] | undefined
    if (list?.some((x) => !isObject(x) || typeof x.date !== 'string')) return { ok: false, error: `The backup’s “${key}” records are damaged, so nothing was restored.` }
  }
  const upgraded = upgradeData(data)
  const count = (list: { demo?: boolean }[]) => list.filter((x) => !x.demo).length
  return {
    ok: true,
    data: upgraded,
    summary: {
      workouts: count(upgraded.workouts), food: count(upgraded.food), water: count(upgraded.water), weights: count(upgraded.weights),
      exportedAt: typeof file.exportedAt === 'string' ? file.exportedAt : null,
    },
  }
}

/**
 * Replaces this device's records with the backup. A workout in progress is not restored: its timers
 * belong to the device and moment it was started on.
 */
export function restoreBackup(data: Data) {
  useStore.setState({ ...data, session: null, rest: null })
}

export type Persistence = 'persisted' | 'best-effort' | 'unsupported'

/** Whether the browser has agreed not to clear Aura-Up's storage when space runs low. */
export async function persistence(): Promise<Persistence> {
  if (!navigator.storage?.persisted) return 'unsupported'
  return (await navigator.storage.persisted()) ? 'persisted' : 'best-effort'
}

/** Asks the browser to keep Aura-Up's storage. Some browsers decide silently, some ask the person. */
export async function askToPersist(): Promise<Persistence> {
  if (!navigator.storage?.persist) return 'unsupported'
  return (await navigator.storage.persist()) ? 'persisted' : 'best-effort'
}
