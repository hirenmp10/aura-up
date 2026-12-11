import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { weeklyReport } from '../src/engine/report'
import type { Remote } from '../src/services/sync/engine'
import { TABLES, type Row, type TableName } from '../src/services/sync/rows'
import { initial, type Data } from '../src/store/useStore'

export function sampleData(tag = 'a'): Data {
  return {
    ...initial,
    profile: { ...DEFAULT_PROFILE, name: `User ${tag}`, limitations: 'left knee', targetWeightKg: 65 },
    food: [
      { id: `${tag}-f1`, date: '2026-01-02', meal: 'Lunch', name: 'Dal', serving: '1 bowl', qty: 1.5, kcal: 285, protein: 15, carbs: 36, fat: 9 },
      { id: 'demo-f', date: '2026-01-02', meal: 'Lunch', name: 'Demo meal', serving: '1', qty: 1, kcal: 1, protein: 0, carbs: 0, fat: 0, demo: true },
    ],
    water: [{ id: `${tag}-h1`, date: '2026-01-02', ml: 250 }],
    weights: [{ date: '2026-01-02', kg: 70.5 }, { date: '2025-12-01', kg: 72, demo: true }],
    workouts: [{
      id: `${tag}-w1`, date: '2026-01-02', name: 'Push', durationMin: 40,
      exercises: [{ exerciseId: 'bench', sets: [{ weight: 40, reps: 8, done: true }, { weight: 42.5, reps: 6, done: true }] }],
      feedback: { difficulty: 3, energy: 4, fatigue: 2, satisfaction: 5, discomfort: false, discomfortNotes: '' },
    }],
    checkIns: [{ date: '2026-01-02', sleepHours: 7.5, sleepQuality: 4, energy: 4, soreness: 2, stress: 2, motivation: 4, painAreas: ['knee'], redFlag: false }],
    weekPlans: [{ weekStart: '2025-12-29', signature: `sig-${tag}`, days: [{ date: '2025-12-29', type: 'rest' }] }],
    adjustments: [{ id: `${tag}-a1`, key: `${tag}-a1`, date: '2026-01-02', kind: 'volume', title: 'One set fewer', why: 'High fatigue', setsDelta: -1, status: 'rejected', resolvedOn: '2026-01-02' }],
    exercisePrefs: { favorites: ['pushup'], avoided: ['burpee'] },
    templates: [{ id: `${tag}-t1`, name: `Template ${tag}`, items: [{ exerciseId: 'bench', sets: 3, reps: 8, weightKg: 40, restSec: 90 }] }],
    customExercises: [{ id: `custom-ex-${tag}`, name: `Move ${tag}`, muscle: 'Arms', muscles: ['biceps'], equipment: 'dumbbells', measure: 'reps' }],
    scheduled: [{ id: `${tag}-s1`, date: '2026-01-05', templateId: `${tag}-t1`, name: `Template ${tag}` }],
    measurements: [{ date: '2026-01-02', values: { waist: 80, arms: 31.5 } }],
    measureGoals: [{ part: 'waist', targetCm: 76, startCm: 80, setOn: '2026-01-02' }],
    soreness: [{ date: '2026-01-02', muscle: 'chest', level: 2 }],
    challenges: [{ weekStart: '2025-12-29', challengeId: 'checkins' }],
    nutritionPrefs: { ...initial.nutritionPrefs, allergies: ['peanut'], budgetDaily: 150 },
    menus: [{ date: '2026-01-02', meals: [{ slot: 'Lunch', name: `Lunch ${tag}`, items: [{ foodId: 'rice', servings: 1 }], locked: true }], problems: [] }],
    customFoods: [{ id: `custom-${tag}`, name: `Food ${tag}`, serving: '1', kcal: 100, protein: 5, carbs: 10, fat: 2, diet: 'vegan', allergens: [] }],
    favoriteFoods: ['idli'],
    prices: { rice: 70 },
    coach: {
      ...initial.coach,
      memory: [{ id: `${tag}-m1`, text: `Prefers mornings ${tag}`, date: '2026-01-02' }],
      conversations: [{ id: `${tag}-c1`, title: 'Hello', startedOn: '2026-01-02', messages: [{ id: `${tag}-msg1`, role: 'user', text: `Hello from ${tag}`, date: '2026-01-02' }] }],
      history: [{ id: `${tag}-r1`, date: '2026-01-02', type: 'shopping_list', title: 'Shopping list', decision: 'rejected' }],
      reports: [weeklyReport({ ...initial }, '2026-01-02')],
    },
  }
}

/** In-memory server for one user, following the same rules as the SQL functions. */
export function fakeRemote() {
  const db = new Map<string, Row>()
  const changed = new Map<string, number>()
  const deleted = new Map<string, { table: TableName; key: Row; at: number }>()
  const state = { offline: false, writes: 0, pulled: 0 }
  const check = () => { if (state.offline) throw new TypeError('Failed to fetch') }
  let clock = Date.now()
  const keysOf = (t: TableName) => TABLES.find((x) => x.name === t)!.keys as readonly string[]
  const id = (t: TableName, row: Row) => `${t}|${keysOf(t).map((k) => row[k]).join('|')}`
  const remote: Remote = {
    async pull(since) {
      check()
      const after = since ? Date.parse(since) : 0
      const rows = Object.fromEntries(TABLES.map((t) => [t.name, [...db].filter(([k]) => k.startsWith(`${t.name}|`) && changed.get(k)! > after).map(([, v]) => ({ ...v }))]))
      state.pulled = Object.values(rows).flat().length
      return { cursor: new Date(++clock).toISOString(), rows, deleted: since ? [...deleted.values()].filter((d) => d.at > after) : [] }
    },
    async apply(ops, since) {
      check()
      const after = Date.parse(since)
      for (const o of ops) {
        const key = id(o.table, o.row)
        if ((changed.get(key) ?? 0) > after || (o.op === 'upsert' && (deleted.get(key)?.at ?? 0) > after)) throw new Error('sync_conflict')
      }
      for (const o of ops) {
        const key = id(o.table, o.row)
        state.writes++
        if (o.op === 'upsert') {
          db.set(key, { ...o.row })
          changed.set(key, ++clock)
          deleted.delete(key)
        } else if (db.delete(key)) {
          changed.delete(key)
          deleted.set(key, { table: o.table, key: o.row, at: ++clock })
        }
      }
    },
  }
  return { remote, db, state }
}

export function memoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  }
}
