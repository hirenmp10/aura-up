import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { EXERCISES } from '../src/data/exercises'
import { snapshot } from '../src/services/sync/engine'
import { TABLES, toRows, type Row, type TableName } from '../src/services/sync/rows'
import { sampleData } from './helpers'

const ALICE = '00000000-0000-0000-0000-00000000000a'
const BOB = '00000000-0000-0000-0000-00000000000b'
const dir = new URL('../supabase/migrations/', import.meta.url)
const sql = (file: string) => readFileSync(new URL(file, dir), 'utf8')
const NEW = '20261211000008'

describe('upgrading an existing database and syncing through SQL', () => {
  const db = new PGlite()
  const as = (user: string) => db.exec(`reset role; select set_config('test.uid', '${user}', false); set role authenticated;`)
  const cursor = async () => (await db.query<{ c: string }>('select public.sync_cursor()::text as c')).rows[0].c
  const apply = (ops: { op: 'upsert' | 'delete'; table: TableName; row: Row }[], since: string) =>
    db.query('select public.sync_apply($1::jsonb, $2::timestamptz)', [JSON.stringify(ops), since])
  const water = (id: string, ml: number) => ({ op: 'upsert' as const, table: 'hydration_logs' as const, row: { client_id: id, logged_on: '2026-02-01', amount_ml: ml } })
  const amounts = async () => (await db.query<{ client_id: string; amount_ml: number }>('select client_id, amount_ml from public.hydration_logs order by client_id')).rows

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
    for (const f of files.filter((f) => f < NEW)) await db.exec(sql(f))
    // Data written before the upgrade.
    await as(ALICE)
    const rows = toRows(sampleData('old'))
    // user_records did not exist before the upgrade.
    for (const t of TABLES.filter((x) => x.name !== 'user_records')) {
      for (const row of rows[t.name]) {
        const full: Row = { ...row, user_id: ALICE }
        const cols = Object.keys(full)
        await db.query(`insert into public.${t.name} (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')})`, Object.values(full))
      }
    }
    await db.exec('reset role')
    await db.exec(`
      insert into public.exercise_media (exercise_id, view, source, video_url, verification_status, verified_by, verified_at)
      select id, 'side', 'professional', 'https://example.test/old.mp4', 'verified', 'old reviewer', now()
      from public.exercises where key = 'bw-squat'
    `)
    for (const f of files.filter((f) => f >= NEW)) await db.exec(sql(f))
  }, 60000)

  it('migration 13 requires a separate review after changing media identity and isolates the other view', async () => {
    await db.exec('reset role')
    const review = "verification_status='verified', verified_by='reviewer', verified_at=now()"
    const status = async (view: string) => (await db.query(
      'select verification_status, verified_by, verified_at from public.exercise_media where view=$1', [view],
    )).rows[0]
    const reset = { verification_status: 'unverified', verified_by: null, verified_at: null }
    expect(await status('side')).toEqual(reset) // upgraded legacy row
    await expect(db.exec(`update public.exercise_media set ${review}`)).rejects.toThrow(/exercise_media_review_complete/)
    await db.exec(`
      insert into public.exercise_media (exercise_id, view, source, video_url, asset_sha256, license, verification_status, verified_by, verified_at)
      select id, 'front', 'ai_generated', 'https://example.test/front.mp4', repeat('a',64), 'front', 'verified', 'reviewer', now()
      from public.exercises where key='bw-squat';
      update public.exercise_media set asset_sha256=repeat('b',64), license='side', ${review} where view='side';
    `)
    expect(await status('front')).toEqual(reset)
    expect(await status('side')).toEqual(reset)
    await db.exec(`update public.exercise_media set ${review}`)
    const front = await status('front')
    expect(front).toMatchObject({ verification_status: 'verified', verified_by: 'reviewer' })
    for (const change of ["video_url='https://example.test/replacement.mp4'", "asset_sha256=repeat('c',64)", "source='community'", "license='new terms'"]) {
      await db.exec(`update public.exercise_media set ${change}, ${review} where view='side'`)
      expect(await status('side')).toEqual(reset)
      expect(await status('front')).toEqual(front)
      await db.exec(`update public.exercise_media set ${review} where view='side'`)
      expect(await status('side')).toMatchObject({ verification_status: 'verified', verified_by: 'reviewer' })
    }
    await as(ALICE)
    await expect(db.exec(`update public.exercise_media set ${review}`)).rejects.toThrow(/permission denied/)
  })

  it('knows every built-in exercise by the same ID as the app and the media manifest', async () => {
    await as(ALICE)
    const seeded = new Set((await db.query<{ key: string }>('select key from public.exercises')).rows.map((r) => r.key))
    expect(EXERCISES.map((e) => e.id).filter((id) => !seeded.has(id))).toEqual([])
  })

  it('keeps every existing record through the upgrade', async () => {
    await as(ALICE)
    for (const [name, rows] of Object.entries(toRows(sampleData('old'))).filter(([n]) => n !== 'user_records')) {
      const res = await db.query<{ n: number }>(`select count(*)::int as n from public.${name}`)
      expect(res.rows[0].n, name).toBe(rows.length)
    }
  })

  it('can write every row the app produces, repeatedly, without duplicates', async () => {
    await as(ALICE)
    const data = sampleData('old')
    const ops = TABLES.flatMap((t) => toRows(data)[t.name].map((row) => ({ op: 'upsert' as const, table: t.name, row })))
    await apply(ops, await cursor())
    await apply(ops, await cursor())
    expect((await db.query<{ n: number }>('select count(*)::int as n from public.exercise_sets')).rows[0].n).toBe(2)
    expect(Object.keys(snapshot(toRows(data))).length).toBe(ops.length)
  })

  it('stores workouts that use custom exercises, privately', async () => {
    await as(ALICE)
    const set = { client_id: 'cx:0:0', session_client_id: 'old-w1', exercise_key: 'custom-ex-abc', exercise_order: 5, set_number: 0, weight_kg: 10, reps: 8 }
    await apply([{ op: 'upsert', table: 'exercise_sets', row: set }], await cursor())
    expect((await db.query('select 1 from public.user_records')).rows.length).toBeGreaterThan(5)
    await as(BOB)
    expect((await db.query('select 1 from public.user_records')).rows).toEqual([])
    await expect(db.query(`insert into public.user_records (user_id, client_id, kind, content) values ('${ALICE}', 'x', 'template', '{}')`)).rejects.toThrow(/row-level security/)
  })

  it('stores resistance-tube and calisthenics sets with their own exercise keys', async () => {
    await as(ALICE)
    const sets = ['tube-curl-15', 'tube-squat-30', 'bw-squat'].map((exercise_key, i) => ({ client_id: `tube:0:${i}`, session_client_id: 'old-w1', exercise_key, exercise_order: 10 + i, set_number: 0, weight_kg: 0, reps: 12 }))
    await apply(sets.map((row) => ({ op: 'upsert' as const, table: 'exercise_sets', row })), await cursor())
    const keys = (await db.query<{ exercise_key: string }>(`select exercise_key from public.exercise_sets where client_id like 'tube:%' order by exercise_order`)).rows
    expect(keys.map((r) => r.exercise_key)).toEqual(['tube-curl-15', 'tube-squat-30', 'bw-squat'])
    await expect(apply([{ op: 'upsert', table: 'exercise_sets', row: { ...sets[0], client_id: 'tube:bad', exercise_key: 'tube curl; drop' } }], await cursor())).rejects.toThrow()
  })

  it('applies a batch completely or not at all', async () => {
    await as(ALICE)
    const before = await amounts()
    await expect(apply([water('t1', 100), water('t2', -999999)], await cursor())).rejects.toThrow()
    expect(await amounts()).toEqual(before)
  })

  it('refuses to overwrite a row changed since the device last looked', async () => {
    await as(ALICE)
    const stale = await cursor()
    await apply([water('c1', 100)], await cursor())
    await expect(apply([water('c1', 200)], stale)).rejects.toThrow(/sync_conflict/)
    await expect(apply([{ op: 'delete', table: 'hydration_logs', row: { client_id: 'c1' } }], stale)).rejects.toThrow(/sync_conflict/)
    expect((await amounts()).find((r) => r.client_id === 'c1')!.amount_ml).toBe(100)
    await apply([water('c1', 200)], await cursor())
  })

  it('records deletions so other devices learn of them, and will not resurrect them', async () => {
    await as(ALICE)
    await apply([water('d1', 100)], await cursor())
    const stale = await cursor()
    await apply([{ op: 'delete', table: 'hydration_logs', row: { client_id: 'd1' } }], await cursor())
    const gone = await db.query<{ row_key: Row }>("select row_key from public.sync_deletions where table_name = 'hydration_logs' and deleted_at > $1::timestamptz", [stale])
    expect(gone.rows.map((r) => r.row_key)).toEqual([{ client_id: 'd1' }])
    await expect(apply([water('d1', 100)], stale)).rejects.toThrow(/sync_conflict/)
    await apply([water('d1', 100)], await cursor())
    expect((await db.query("select 1 from public.sync_deletions where row_key = '{\"client_id\":\"d1\"}'")).rows).toEqual([])
  })

  it('cannot be used to touch another account, or an unlisted table', async () => {
    await as(BOB)
    await apply([{ op: 'upsert', table: 'hydration_logs', row: { client_id: 'c1', logged_on: '2026-02-01', amount_ml: 5, user_id: ALICE } }], await cursor())
    await apply([{ op: 'delete', table: 'hydration_logs', row: { client_id: 'c1', user_id: ALICE } }], await cursor())
    for (const table of ['ai_usage_counters', 'ai_consent_records', 'exercise_media'] as unknown as TableName[]) {
      await expect(apply([{ op: 'delete', table, row: {} }], await cursor())).rejects.toThrow(/cannot be synced/)
    }
    expect((await db.query('select 1 from public.sync_deletions where user_id = $1', [ALICE])).rows).toEqual([])
    await as(ALICE)
    expect((await amounts()).find((r) => r.client_id === 'c1')!.amount_ml).toBe(200)
  })

  it('removes everything an account owns when it is deleted, and nothing else', async () => {
    await as(BOB)
    await apply([water('bob-1', 250)], await cursor())
    await db.exec(`reset role; delete from auth.users where id = '${ALICE}'`)
    const tables = await db.query<{ t: string }>("select table_name as t from information_schema.columns where table_schema = 'public' and column_name = 'user_id'")
    expect(tables.rows.length).toBeGreaterThan(20)
    for (const { t } of tables.rows) {
      expect((await db.query(`select 1 from public.${t} where user_id = '${ALICE}'`)).rows, t).toEqual([])
    }
    expect((await db.query(`select 1 from public.hydration_logs where user_id = '${BOB}'`)).rows).toHaveLength(1)
  })

  it('is closed to signed-out callers', async () => {
    await db.exec('reset role; set role anon')
    await expect(db.query('select public.sync_cursor()')).rejects.toThrow(/permission denied/)
    await expect(db.query("select public.sync_apply('[]'::jsonb, now())")).rejects.toThrow(/permission denied/)
  })
})
