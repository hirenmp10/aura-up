import type { Data } from '../store/useStore'
import { readData, readRaw } from './owner'
import { storage } from './storage'

const MARKER = 'fitnessapp:guest-import'
const dismissedKey = (userId: string) => `fitnessapp:guest-import-dismissed:${userId}`

/** Guest data can be claimed by one account only. `ids` are the records already copied. */
interface Marker { owner: string; ids: string[] }

const readMarker = (): Marker | null => {
  try {
    return JSON.parse(readRaw(MARKER) ?? 'null')
  } catch {
    return null
  }
}

const real = <T extends { demo?: boolean }>(list: T[]) => list.filter((x) => !x.demo)

const recordIds = (d: Data) => [
  ...real(d.food).map((x) => `f:${x.id}`),
  ...real(d.water).map((x) => `h:${x.id}`),
  ...real(d.workouts).map((x) => `w:${x.id}`),
  ...real(d.weights).map((x) => `m:${x.date}`),
  ...(d.checkIns ?? []).map((x) => `c:${x.date}`),
  ...(d.weekPlans ?? []).map((x) => `p:${x.weekStart}`),
  ...(d.adjustments ?? []).map((x) => `a:${x.id}`),
  ...(d.menus ?? []).map((x) => `n:${x.date}`),
  ...(d.customFoods ?? []).map((x) => `x:${x.id}`),
  ...(d.coach?.conversations ?? []).map((x) => `v:${x.id}`),
  ...(d.coach?.memory ?? []).map((x) => `r:${x.id}`),
  ...(d.templates ?? []).map((x) => `t:${x.id}`),
  ...(d.customExercises ?? []).map((x) => `e:${x.id}`),
  ...(d.scheduled ?? []).map((x) => `s:${x.id}`),
  ...(d.measurements ?? []).map((x) => `b:${x.date}`),
  ...(d.measureGoals ?? []).map((x) => `g:${x.part}`),
  ...(d.soreness ?? []).map((x) => `o:${x.date}:${x.muscle}`),
  ...(d.challenges ?? []).map((x) => `q:${x.weekStart}`),
]

/** Guest records (demo excluded) that this account may still import, or null. */
export function pendingGuestData(userId: string): Data | null {
  const guest = readData(null)
  if (!guest?.profile) return null
  const marker = readMarker()
  if (marker && marker.owner !== userId) return null
  const done = new Set(marker?.ids)
  const data: Data = {
    ...guest,
    food: real(guest.food).filter((x) => !done.has(`f:${x.id}`)),
    water: real(guest.water).filter((x) => !done.has(`h:${x.id}`)),
    workouts: real(guest.workouts).filter((x) => !done.has(`w:${x.id}`)),
    weights: real(guest.weights).filter((x) => !done.has(`m:${x.date}`)),
    checkIns: (guest.checkIns ?? []).filter((x) => !done.has(`c:${x.date}`)),
    weekPlans: (guest.weekPlans ?? []).filter((x) => !done.has(`p:${x.weekStart}`)),
    adjustments: (guest.adjustments ?? []).filter((x) => !done.has(`a:${x.id}`)),
    menus: (guest.menus ?? []).filter((x) => !done.has(`n:${x.date}`)),
    customFoods: (guest.customFoods ?? []).filter((x) => !done.has(`x:${x.id}`)),
    coach: {
      ...guest.coach,
      conversations: guest.coach.conversations.filter((x) => !done.has(`v:${x.id}`)),
      memory: guest.coach.memory.filter((x) => !done.has(`r:${x.id}`)),
    },
    templates: (guest.templates ?? []).filter((x) => !done.has(`t:${x.id}`)),
    customExercises: (guest.customExercises ?? []).filter((x) => !done.has(`e:${x.id}`)),
    scheduled: (guest.scheduled ?? []).filter((x) => !done.has(`s:${x.id}`)),
    measurements: (guest.measurements ?? []).filter((x) => !done.has(`b:${x.date}`)),
    measureGoals: (guest.measureGoals ?? []).filter((x) => !done.has(`g:${x.part}`)),
    soreness: (guest.soreness ?? []).filter((x) => !done.has(`o:${x.date}:${x.muscle}`)),
    challenges: (guest.challenges ?? []).filter((x) => !done.has(`q:${x.weekStart}`)),
    session: null,
    rest: null,
  }
  if (marker && !recordIds(data).length) return null
  return data
}

const union = <T,>(mine: T[], incoming: T[], key: (x: T) => string) => {
  const have = new Set(mine.map(key))
  return [...mine, ...incoming.filter((x) => !have.has(key(x)))]
}

/** Pure merge: existing account data always wins over guest data. */
export function mergeGuest(account: Data, guest: Data): Data {
  const byDate = <T extends { date: string }>(l: T[]) => l.sort((a, b) => a.date.localeCompare(b.date))
  return {
    ...account,
    profile: account.profile ?? guest.profile,
    targets: account.profile ? account.targets : guest.targets,
    activePlanId: account.profile ? account.activePlanId : guest.activePlanId,
    food: union(account.food, guest.food, (x) => x.id),
    water: union(account.water, guest.water, (x) => x.id),
    workouts: byDate(union(account.workouts, guest.workouts, (x) => x.id)),
    weights: byDate(union(account.weights, guest.weights, (x) => x.date)),
    checkIns: byDate(union(account.checkIns, guest.checkIns ?? [], (x) => x.date)),
    weekPlans: union(account.weekPlans, guest.weekPlans ?? [], (x) => x.weekStart).sort((a, b) => a.weekStart.localeCompare(b.weekStart)),
    adjustments: union(account.adjustments, guest.adjustments ?? [], (x) => x.id),
    exercisePrefs: account.profile ? account.exercisePrefs : (guest.exercisePrefs ?? account.exercisePrefs),
    // Allergies must never be lost in a merge, so both sets apply.
    nutritionPrefs: account.profile
      ? { ...account.nutritionPrefs, allergies: [...new Set([...account.nutritionPrefs.allergies, ...(guest.nutritionPrefs?.allergies ?? [])])] }
      : (guest.nutritionPrefs ?? account.nutritionPrefs),
    menus: byDate(union(account.menus, guest.menus ?? [], (x) => x.date)),
    customFoods: union(account.customFoods, guest.customFoods ?? [], (x) => x.id),
    favoriteFoods: [...new Set([...account.favoriteFoods, ...(guest.favoriteFoods ?? [])])],
    prices: { ...guest.prices, ...account.prices },
    shopping: account.profile ? account.shopping : (guest.shopping ?? account.shopping),
    templates: union(account.templates, guest.templates ?? [], (x) => x.id),
    customExercises: union(account.customExercises, guest.customExercises ?? [], (x) => x.id),
    scheduled: byDate(union(account.scheduled, guest.scheduled ?? [], (x) => x.id)),
    measurements: byDate(union(account.measurements, guest.measurements ?? [], (x) => x.date)),
    measureGoals: union(account.measureGoals, guest.measureGoals ?? [], (x) => x.part),
    soreness: byDate(union(account.soreness, guest.soreness ?? [], (x) => `${x.date}:${x.muscle}`)),
    challenges: union(account.challenges, guest.challenges ?? [], (x) => x.weekStart),
    // Consent is never carried over: the account keeps its own choice.
    coach: {
      ...account.coach,
      conversations: union(account.coach.conversations, guest.coach?.conversations ?? [], (x) => x.id),
      memory: union(account.coach.memory, guest.coach?.memory ?? [], (x) => x.id),
      history: union(account.coach.history, guest.coach?.history ?? [], (x) => x.id),
      reports: union(account.coach.reports, guest.coach?.reports ?? [], (x) => x.weekStart),
    },
  }
}

/** Marks guest records as copied. The guest copy itself is left untouched. */
export function markImported(userId: string, imported: Data) {
  const previous = readMarker()?.ids ?? []
  storage.setItem(MARKER, JSON.stringify({ owner: userId, ids: [...new Set([...previous, ...recordIds(imported)])] }))
}

export const isImportDismissed = (userId: string) => readRaw(dismissedKey(userId)) === '1'
export const dismissImport = (userId: string) => void storage.setItem(dismissedKey(userId), '1')
