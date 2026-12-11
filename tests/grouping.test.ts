/** One grouped workout followed from the builder through save, sync, a real database, reload and history. */
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { conflictLabel, describeVersion } from '../src/components/SyncConflicts'
import { groupLabels, keepGroups, newItem, saveTemplate, sessionFromLog, sessionFromTemplate, templateFromLog } from '../src/engine/workouts'
import { openOwner } from '../src/services/owner'
import { EMPTY_STATE, snapshot, syncOnce, type Remote, type SyncState } from '../src/services/sync/engine'
import { TABLES, toRows, type Row, type Tables } from '../src/services/sync/rows'
import { completedLog } from '../src/store/recovery'
import { initial, useStore, type Data } from '../src/store/useStore'
import type { WorkoutLog, WorkoutTemplate } from '../src/types'
import { fakeRemote, sampleData } from './helpers'

// A circuit of three (one of them timed), then a single exercise, then a superset.
const template: WorkoutTemplate = {
  id: 't', name: 'Mixed', items: [
    newItem('bench'), { ...newItem('plank'), linked: true }, { ...newItem('pushup'), linked: true },
    newItem('curl'),
    newItem('lat-pull'), { ...newItem('db-row'), linked: true },
  ],
}
const LABELS = ['Circuit A', 'Circuit A', 'Circuit A', '', 'Superset B', 'Superset B']
const ORDER = template.items.map((x) => x.exerciseId)
const shape = (w: WorkoutLog) => ({ order: w.exercises.map((e) => e.exerciseId), labels: groupLabels(w.exercises), plank: w.exercises.find((e) => e.exerciseId === 'plank')?.sets.map((s) => s.reps) })
const EXPECTED = { order: ORDER, labels: LABELS, plank: [30, 30, 30] }

function finished(id = 's1') {
  const session = sessionFromTemplate(template, id, Date.now() - 600_000)
  session.exercises.forEach((e) => e.sets.forEach((s) => (s.done = true)))
  return completedLog(session, Date.now(), 'x')!
}

function device(remote: Remote, start: Data) {
  let data = start
  let state: SyncState = EMPTY_STATE
  return {
    get data() { return data },
    get state() { return state },
    set: (patch: Partial<Data>) => { data = { ...data, ...patch } },
    sync: () => syncOnce({ remote, getData: () => data, setData: (d) => { data = d }, loadBase: () => state, saveBase: (s) => { state = s }, isCurrent: () => true }),
  }
}

beforeEach(() => {
  localStorage.clear()
  openOwner(null)
  useStore.setState(initial)
})

describe('grouped workouts on the device', () => {
  it('keeps order and groups from the builder through finishing and reloading', async () => {
    useStore.setState({ profile: sampleData().profile, ...saveTemplate(useStore.getState(), template) })
    const session = sessionFromTemplate(useStore.getState().templates[0], 's1', Date.now() - 600_000)
    session.exercises.forEach((e) => e.sets.forEach((s) => (s.done = true)))
    useStore.setState({ session })
    useStore.getState().finishWorkout()
    const stored = localStorage.getItem('fitnessapp:v1')!
    useStore.setState(initial)
    localStorage.setItem('fitnessapp:v1', stored)
    await useStore.persist.rehydrate()
    expect(shape(useStore.getState().workouts[0])).toEqual(EXPECTED)
  })

  it('does not attach a group to the wrong exercise when its first one is skipped or removed', () => {
    const session = sessionFromTemplate(template, 's', Date.now())
    session.exercises.forEach((e, i) => e.sets.forEach((s) => (s.done = i !== 4)))
    const log = completedLog(session, Date.now(), 'x')!
    expect(groupLabels(log.exercises)).toEqual(['Circuit A', 'Circuit A', 'Circuit A', '', ''])
    expect(groupLabels(keepGroups(template.items, (_, i) => i !== 0))).toEqual(['Superset A', 'Superset A', '', 'Superset B', 'Superset B'])
    expect(groupLabels(keepGroups(template.items, (_, i) => i !== 1))).toEqual(['Superset A', 'Superset A', '', 'Superset B', 'Superset B'])
  })

  it('keeps groups when a past workout is repeated or saved as a template', () => {
    const log = finished()
    expect(groupLabels(sessionFromLog(log, 'r', 0).exercises)).toEqual(LABELS)
    expect(groupLabels(templateFromLog(log, 'n').items)).toEqual(LABELS)
  })

  it('reads older ungrouped workouts as before', () => {
    const old = sampleData().workouts[0]
    expect(groupLabels(old.exercises)).toEqual([''])
    expect(toRows(sampleData()).exercise_sets.every((r) => !('linked' in r))).toBe(true)
  })
})

describe('grouped workouts through mock sync', () => {
  it('reaches a second device with the same order and groups', async () => {
    const { remote } = fakeRemote()
    const a = device(remote, { ...sampleData('a'), workouts: [finished()] })
    const b = device(remote, initial)
    await a.sync()
    await b.sync()
    expect(shape(b.data.workouts[0])).toEqual(EXPECTED)
  })

  it('does not treat sets synced before this change as edited', async () => {
    const { remote, state } = fakeRemote()
    const a = device(remote, sampleData('a'))
    await a.sync()
    const writes = state.writes
    // The comparison text for an ungrouped set is exactly what earlier versions saved.
    const saved = Object.entries(a.state.rows).find(([k]) => k.startsWith('exercise_sets|'))![1]
    expect(saved).not.toContain('linked')
    expect(await a.sync()).toEqual([])
    expect(state.writes).toBe(writes)
  })
})

describe('choosing between two versions of a saved workout', () => {
  it('names the record and shows what differs instead of its internal ID', async () => {
    const { remote } = fakeRemote()
    const a = device(remote, { ...sampleData('a'), templates: [template] })
    const b = device(remote, initial)
    await a.sync()
    await b.sync()
    const edit = (d: typeof a, seconds: number) => d.set({ templates: [{ ...template, items: template.items.map((x) => (x.exerciseId === 'plank' ? { ...x, reps: seconds } : x)) }] })
    edit(a, 9)
    await a.sync()
    edit(b, 7)
    const [conflict] = await b.sync()
    expect(conflictLabel(conflict)).toBe('Saved workout')
    expect(describeVersion(conflict.mine)).toContain(`+ Plank ${template.items[1].sets}×7 sec`)
    expect(describeVersion(conflict.theirs)).toContain('9 sec')
    expect(describeVersion(conflict.theirs)).not.toContain('tpl-')
  })
})

describe('grouped workouts through the real migrations (disposable in-memory Postgres)', () => {
  const db = new PGlite()
  const USER = '00000000-0000-0000-0000-00000000000c'
  const dir = new URL('../supabase/migrations/', import.meta.url)
  const NEW = '20261211000010'
  const old = sampleData('old')

  beforeAll(async () => {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      grant usage on schema auth, public to anon, authenticated;
      insert into auth.users values ('${USER}');
    `)
    const files = readdirSync(dir).sort()
    for (const f of files.filter((f) => f < NEW)) await db.exec(readFileSync(new URL(f, dir), 'utf8'))
    await db.exec(`select set_config('test.uid', '${USER}', false); set role authenticated;`)
    // A workout saved before migration ten.
    const rows = toRows(old)
    for (const name of ['workout_sessions', 'exercise_sets'] as const) {
      for (const row of rows[name]) {
        const full: Row = { ...row, user_id: USER }
        const cols = Object.keys(full)
        await db.query(`insert into public.${name} (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')})`, Object.values(full))
      }
    }
    await db.exec('reset role')
    for (const f of files.filter((f) => f >= NEW)) await db.exec(readFileSync(new URL(f, dir), 'utf8'))
    await db.exec('set role authenticated')
  }, 60000)

  const remote: Remote = {
    async pull() {
      const cursor = (await db.query<{ c: string }>('select public.sync_cursor()::text as c')).rows[0].c
      const rows: Partial<Tables> = {}
      for (const t of TABLES) rows[t.name] = (await db.query<{ r: Row }>(`select to_jsonb(x) as r from public.${t.name} x where user_id = '${USER}'`)).rows.map((x) => x.r)
      return { cursor: new Date(cursor).toISOString(), rows, deleted: [] }
    },
    async apply(ops) {
      const since = (await db.query<{ c: string }>('select clock_timestamp()::text as c')).rows[0].c
      await db.query('select public.sync_apply($1::jsonb, $2::timestamptz)', [JSON.stringify(ops), since])
    },
  }

  it('leaves the older workout readable and unchanged', async () => {
    const rows = (await remote.pull(null)).rows
    const sets = Object.keys(snapshot(toRows(old))).filter((k) => k.startsWith('exercise_sets|'))
    for (const key of sets) expect(snapshot(rows)[key]).toBe(snapshot(toRows(old))[key])
  })

  it('stores a grouped workout and returns it to a new device intact', async () => {
    const a = device(remote, { ...sampleData('old'), workouts: [...old.workouts, finished()] })
    await a.sync()
    const flags = await db.query<{ n: number }>("select count(*)::int as n from public.exercise_sets where session_client_id = 's1' and linked")
    expect(flags.rows[0].n).toBe(9)
    const b = device(remote, initial)
    await b.sync()
    expect(shape(b.data.workouts.find((w) => w.id === 's1')!)).toEqual(EXPECTED)
    expect(groupLabels(b.data.workouts.find((w) => w.id === 'old-w1')!.exercises)).toEqual([''])
  })
})
