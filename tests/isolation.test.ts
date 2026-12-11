import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { EXERCISES } from '../src/data/exercises'
import { dataKey, openOwner } from '../src/services/owner'
import { TABLES, toRows } from '../src/services/sync/rows'
import { useStore } from '../src/store/useStore'
import { sampleData } from './helpers'

const ALICE = '00000000-0000-0000-0000-00000000000a'
const BOB = '00000000-0000-0000-0000-00000000000b'

describe('local storage isolation', () => {
  beforeEach(() => localStorage.clear())

  it('keeps each owner’s data separate when switching accounts', () => {
    openOwner(ALICE)
    useStore.setState(sampleData('alice'))
    openOwner(BOB)
    expect(useStore.getState().profile).toBeNull()
    expect(useStore.getState().food).toEqual([])
    useStore.getState().addWater('2026-01-02', 250)
    openOwner(null)
    expect(useStore.getState().water).toEqual([])
    openOwner(ALICE)
    expect(useStore.getState().profile!.name).toBe('User alice')
    expect(localStorage.getItem(dataKey(BOB))).not.toContain('alice')
  })
})

// Runs the real migrations in an in-process Postgres with a minimal stand-in for Supabase's auth schema.
describe('database row level security', () => {
  const db = new PGlite()

  const as = async (user: string | null) => {
    await db.exec(`reset role; select set_config('test.uid', '${user ?? ''}', false); set role ${user ? 'authenticated' : 'anon'};`)
  }
  const insert = async (table: string, row: Record<string, unknown>) => {
    const cols = Object.keys(row)
    await db.query(`insert into public.${table} (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')})`, Object.values(row))
  }

  beforeAll(async () => {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      grant usage on schema auth, public to anon, authenticated;
      insert into auth.users values ('${ALICE}'), ('${BOB}');
    `)
    const dir = new URL('../supabase/migrations/', import.meta.url)
    for (const file of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(file, dir), 'utf8'))

    await as(ALICE)
    const rows = toRows(sampleData('alice'))
    // Every row the app syncs must satisfy the schema.
    for (const t of TABLES) for (const row of rows[t.name]) await insert(t.name, { ...row, user_id: ALICE })
  }, 60000)

  it('has RLS enabled on every public table', async () => {
    await db.exec('reset role')
    const res = await db.query(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`)
    expect(res.rows).toEqual([])
  })

  it('lets owners read their rows and hides them from others', async () => {
    for (const t of TABLES) {
      await as(ALICE)
      expect((await db.query(`select * from public.${t.name}`)).rows.length, t.name).toBeGreaterThan(0)
      await as(BOB)
      expect((await db.query(`select * from public.${t.name}`)).rows.length, t.name).toBe(0)
    }
  })

  it('blocks writing, changing or deleting another user’s rows', async () => {
    await as(BOB)
    await expect(insert('hydration_logs', { user_id: ALICE, client_id: 'x', logged_on: '2026-01-01', amount_ml: 100 })).rejects.toThrow(/row-level security/)
    expect((await db.query('update public.nutrition_logs set name = $1', ['hacked'])).affectedRows).toBe(0)
    expect((await db.query('delete from public.workout_sessions')).affectedRows).toBe(0)
    await expect(insert('exercise_sets', { user_id: BOB, client_id: 's', session_client_id: 'alice-w1', exercise_key: 'bench', exercise_order: 0, set_number: 0, weight_kg: 1, reps: 1 })).rejects.toThrow(/foreign key/)
  })

  it('denies anonymous access to private data but allows the exercise library', async () => {
    await as(null)
    await expect(db.query('select * from public.profiles')).rejects.toThrow(/permission denied/)
    expect((await db.query('select * from public.exercises')).rows).toHaveLength(EXERCISES.length)
    await expect(db.query('delete from public.exercises')).rejects.toThrow(/permission denied/)
  })

  it('does not let clients forge AI output', async () => {
    await as(ALICE)
    await expect(insert('ai_recommendations', { user_id: ALICE, category: 'training', content: 'x', model: 'x' })).rejects.toThrow(/permission denied/)
  })
})
