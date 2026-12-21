import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { conflictLabel, describeVersion } from '../src/components/SyncConflicts'
import { exportAll } from '../src/services/privacy'
import { EMPTY_STATE, pendingChanges, resolveConflict, snapshot, syncOnce, type Conflict, type SyncState } from '../src/services/sync/engine'
import { fromRows, toRows, type Row, type TableName } from '../src/services/sync/rows'
import type { Data } from '../src/store/useStore'
import { fakeRemote, sampleData } from './helpers'

/** A user who has set every preference that used to stay on one device. */
function withPreferences(tag = 'p'): Data {
  const d = sampleData(tag)
  const w = d.workouts[0]
  return {
    ...d,
    profile: {
      ...d.profile!,
      goals: { primary: 'muscle', secondary: ['mobility', 'skills'] },
      training: { modes: ['home', 'tube'], ratings: [10, 20], selected: 20, gear: ['handles'], gymDays: [], colours: { 10: 'Yellow', 20: 'Red' } },
    },
    coach: { ...d.coach, tone: 'short' },
    celebrated: ['first-workout'],
    workouts: [{
      ...w,
      notes: { bench: 'Elbows tucked felt better' },
      skippedIds: ['pushup'],
      practice: { bench: { feeling: 'Challenging', control: 'Controlled' } },
    }],
  }
}

const records = (d: Data) => toRows(d).user_records.filter((r) => r.kind === 'preference' || r.kind === 'workout_extra')

describe('preference rows', () => {
  it('writes each preference and each workout’s extras as its own record', () => {
    expect(records(withPreferences()).map((r) => r.client_id)).toEqual([
      'preference:goals', 'preference:training', 'preference:tone', 'preference:celebrated', 'workout_extra:p-w1',
    ])
    // Nothing set, nothing written: an untouched profile adds no records.
    expect(records(sampleData())).toEqual([])
  })

  it('round-trips through rows onto a device that never had them', () => {
    const mine = withPreferences()
    const other = sampleData('p')
    const restored = fromRows(toRows(mine), other)
    expect(restored.profile!.goals).toEqual(mine.profile!.goals)
    expect(restored.profile!.training!.colours).toEqual({ 10: 'Yellow', 20: 'Red' })
    expect(restored.coach.tone).toBe('short')
    expect(restored.celebrated).toEqual(['first-workout'])
    expect(restored.workouts[0]).toMatchObject({ notes: mine.workouts[0].notes, skippedIds: ['pushup'], practice: mine.workouts[0].practice })
    expect(snapshot(toRows(restored))).toEqual(snapshot(toRows(mine)))
  })

  it('treats a missing record as cleared, so another device’s removal is not undone', () => {
    const mine = withPreferences()
    const rows = toRows(mine)
    rows.user_records = rows.user_records.filter((r) => r.client_id !== 'preference:tone' && r.kind !== 'workout_extra')
    const restored = fromRows(rows, mine)
    expect(restored.coach.tone).toBeUndefined()
    expect(restored.workouts[0].notes).toBeUndefined()
    expect(restored.profile!.goals).toEqual(mine.profile!.goals)
  })

  it('keeps records written by a newer version and sends them back unchanged', () => {
    const mine = withPreferences()
    const rows = toRows(mine)
    const future = { client_id: 'reminder_rule:1', kind: 'reminder_rule', content: { at: '07:00' } }
    rows.user_records.push(future)
    const restored = fromRows(rows, mine)
    expect(restored.syncExtras).toEqual([future])
    expect(toRows(restored).user_records).toContainEqual(future)
  })

  it('names preference conflicts in words a person can compare', () => {
    const [goals, training, tone, , extra] = records(withPreferences())
    const label = (row: Row) => conflictLabel({ key: '', keys: [], table: 'user_records', mine: row, theirs: null } as Conflict)
    expect([goals, training, tone, extra].map(label)).toEqual(['Goals', 'Training modes and tubes', 'Coaching style', 'Workout notes and feedback'])
    expect(describeVersion(goals)).toBe('Main goal muscle, also mobility, skills')
    expect(describeVersion(training)).toBe('Modes: home, tube · tubes 10 lb Yellow, 20 lb Red')
    expect(describeVersion(tone)).toBe('Coaching style: short')
    expect(describeVersion(extra)).toContain('“Elbows tucked felt better”')
  })

  it('is included in the personal data export', () => {
    const exported = JSON.parse(exportAll(withPreferences())).data as Data
    expect(exported.profile!.goals!.secondary).toEqual(['mobility', 'skills'])
    expect(exported.profile!.training!.colours).toEqual({ 10: 'Yellow', 20: 'Red' })
    expect(exported.coach.tone).toBe('short')
    expect(exported.workouts[0].notes).toEqual({ bench: 'Elbows tucked felt better' })
    expect(exported.workouts[0].practice).toBeDefined()
  })
})

function device(remote: ReturnType<typeof fakeRemote>, start: Data) {
  let data = start
  let base: SyncState = EMPTY_STATE
  return {
    get data() { return data },
    set data(d: Data) { data = d },
    pending: () => pendingChanges(data, base.rows),
    sync: () => syncOnce({ remote: remote.remote, getData: () => data, setData: (d) => (data = d), loadBase: () => base, saveBase: (s) => (base = s), isCurrent: () => true }),
    resolve: (c: Conflict, keep: 'mine' | 'theirs') => (base = resolveConflict(base, c, keep, data)),
  }
}

describe('preferences across two devices', () => {
  it('reach a second device, and edits there come back', async () => {
    const server = fakeRemote()
    const phone = device(server, withPreferences())
    await phone.sync()
    const laptop = device(server, { ...sampleData('p'), profile: null, workouts: [] })
    await laptop.sync()
    expect(laptop.data.coach.tone).toBe('short')
    expect(laptop.data.profile!.training!.colours![20]).toBe('Red')
    expect(laptop.data.workouts[0].notes).toEqual({ bench: 'Elbows tucked felt better' })

    laptop.data = { ...laptop.data, coach: { ...laptop.data.coach, tone: 'detailed' } }
    await laptop.sync()
    await phone.sync()
    expect(phone.data.coach.tone).toBe('detailed')
    expect(phone.pending()).toBe(0)
  })

  it('carries a cleared preference and a deleted workout’s notes to the other device', async () => {
    const server = fakeRemote()
    const phone = device(server, withPreferences())
    await phone.sync()
    const laptop = device(server, { ...sampleData('p'), profile: null, workouts: [] })
    await laptop.sync()

    phone.data = { ...phone.data, celebrated: [], workouts: [] }
    await phone.sync()
    expect([...server.db.keys()].filter((k) => k.includes('workout_extra') || k.includes('preference:celebrated'))).toEqual([])
    await laptop.sync()
    expect(laptop.data.celebrated).toEqual([])
    expect(laptop.data.workouts).toEqual([])
  })

  it('asks the user when both devices changed the same preference, and keeps the choice', async () => {
    const server = fakeRemote()
    const phone = device(server, withPreferences())
    await phone.sync()
    const laptop = device(server, { ...sampleData('p'), profile: null, workouts: [] })
    await laptop.sync()

    const colours = (d: Data, c: string) => ({ ...d, profile: { ...d.profile!, training: { ...d.profile!.training!, colours: { 10: 'Yellow', 20: c } } } })
    phone.data = colours(phone.data, 'Blue')
    laptop.data = colours(laptop.data, 'Black')
    await phone.sync()
    const conflicts = await laptop.sync()
    expect(conflicts.map(conflictLabel)).toEqual(['Training modes and tubes'])
    // Only that record waits: the tone, set on neither side, is untouched.
    expect(laptop.data.coach.tone).toBe('short')

    laptop.resolve(conflicts[0], 'mine')
    expect(await laptop.sync()).toEqual([])
    await phone.sync()
    expect(phone.data.profile!.training!.colours![20]).toBe('Black')
  })
})

describe('migration 15 on a database that already holds synced records', () => {
  const ALICE = '00000000-0000-0000-0000-00000000000a'
  const BOB = '00000000-0000-0000-0000-00000000000b'
  const NEW = '20261221000015'
  const dir = new URL('../supabase/migrations/', import.meta.url)
  const db = new PGlite()
  const as = (user: string) => db.exec(`reset role; select set_config('test.uid', '${user}', false); set role authenticated;`)
  const cursor = async () => (await db.query<{ c: string }>('select public.sync_cursor()::text as c')).rows[0].c
  const apply = async (ops: { op: 'upsert' | 'delete'; table: TableName; row: Row }[], since?: string) =>
    db.query('select public.sync_apply($1::jsonb, $2::timestamptz)', [JSON.stringify(ops), since ?? await cursor()])
  const upsert = (row: Row) => ({ op: 'upsert' as const, table: 'user_records' as const, row })
  const mine = async () => (await db.query<{ client_id: string; content: Row }>('select client_id, content from public.user_records order by client_id')).rows

  beforeAll(async () => {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      grant usage on schema auth, public to anon, authenticated;
      insert into auth.users values ('${ALICE}'), ('${BOB}');
    `)
    const files = readdirSync(dir).sort()
    for (const f of files.filter((f) => f < NEW)) await db.exec(readFileSync(new URL(f, dir), 'utf8'))
    // Records an earlier version of the app synced.
    await as(ALICE)
    const before = toRows(sampleData('old')).user_records
    await apply(before.map(upsert))
    await expect(apply([upsert(records(withPreferences())[0])])).rejects.toThrow(/user_records_kind_check/)
    await db.exec('reset role')
    for (const f of files.filter((f) => f >= NEW)) await db.exec(readFileSync(new URL(f, dir), 'utf8'))
  }, 60000)

  it('keeps every earlier record, unchanged', async () => {
    await as(ALICE)
    expect(await mine()).toEqual(toRows(sampleData('old')).user_records.map(({ client_id, content }) => ({ client_id, content })).sort((a, b) => String(a.client_id).localeCompare(String(b.client_id))))
  })

  it('accepts every preference record the app writes, repeatedly, without duplicates', async () => {
    await as(ALICE)
    const rows = records(withPreferences('old'))
    await apply(rows.map(upsert))
    await apply(rows.map(upsert))
    const stored = (await mine()).filter((r) => /^(preference|workout_extra):/.test(r.client_id))
    expect(stored).toEqual(rows.map(({ client_id, content }) => ({ client_id, content })).sort((a, b) => String(a.client_id).localeCompare(String(b.client_id))))
  })

  it('refuses unknown kinds, and new kinds that do not name themselves', async () => {
    await as(ALICE)
    await expect(apply([upsert({ client_id: 'x:1', kind: 'anything', content: {} })])).rejects.toThrow(/user_records_kind_check/)
    await expect(apply([upsert({ client_id: 'goals', kind: 'preference', content: {} })])).rejects.toThrow(/user_records_new_kind_id/)
    await expect(apply([upsert({ client_id: 'preference:tone', kind: 'workout_extra', content: {} })])).rejects.toThrow(/user_records_new_kind_id/)
  })

  it('refuses to overwrite a preference changed since the device last looked', async () => {
    await as(ALICE)
    const stale = await cursor()
    await apply([upsert({ client_id: 'preference:tone', kind: 'preference', content: { tone: 'friendly' } })])
    await expect(apply([upsert({ client_id: 'preference:tone', kind: 'preference', content: { tone: 'short' } })], stale)).rejects.toThrow(/sync_conflict/)
    expect((await mine()).find((r) => r.client_id === 'preference:tone')!.content).toEqual({ tone: 'friendly' })
  })

  it('records a cleared preference so other devices remove it too', async () => {
    await as(ALICE)
    const stale = await cursor()
    await apply([{ op: 'delete', table: 'user_records', row: { client_id: 'preference:celebrated' } }])
    const gone = await db.query<{ row_key: Row }>("select row_key from public.sync_deletions where table_name = 'user_records' and deleted_at > $1::timestamptz", [stale])
    expect(gone.rows.map((r) => r.row_key)).toEqual([{ client_id: 'preference:celebrated' }])
  })

  it('keeps each account’s preferences to itself', async () => {
    await as(BOB)
    expect(await mine()).toEqual([])
    await apply([upsert({ client_id: 'preference:tone', kind: 'preference', content: { tone: 'detailed' } })])
    expect((await mine()).map((r) => r.content)).toEqual([{ tone: 'detailed' }])
    // Bob writing the same client id never touches Alice's record.
    await as(ALICE)
    expect((await mine()).find((r) => r.client_id === 'preference:tone')!.content).toEqual({ tone: 'friendly' })
    await expect(db.query(`insert into public.user_records (user_id, client_id, kind, content) values ('${BOB}', 'preference:goals', 'preference', '{}')`)).rejects.toThrow(/row-level security/)
    await db.exec(`update public.user_records set content = '{"tone":"short"}' where user_id = '${BOB}'`)
    await as(BOB)
    expect((await mine()).map((r) => r.content)).toEqual([{ tone: 'detailed' }])
  })

  it('removes an account’s preferences when the account is deleted, and nobody else’s', async () => {
    await db.exec(`reset role; delete from auth.users where id = '${ALICE}'`)
    expect((await db.query(`select 1 from public.user_records where user_id = '${ALICE}'`)).rows).toEqual([])
    expect((await db.query(`select 1 from public.user_records where user_id = '${BOB}'`)).rows).toHaveLength(1)
  })

  it('is closed to signed-out callers', async () => {
    await db.exec('reset role; set role anon')
    await expect(db.query('select * from public.user_records')).rejects.toThrow(/permission denied/)
  })
})
