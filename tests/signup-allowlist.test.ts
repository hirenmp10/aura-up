import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { allowlistSql, parseFriendEmails } from '../scripts/hosted/allowlist.mjs'

const dir = new URL('../supabase/migrations/', import.meta.url)
const event = (email: string) => JSON.stringify({ metadata: { name: 'before-user-created' }, user: { email } })

describe('friends-only sign-up hook (migration 14)', () => {
  const db = new PGlite()
  const hook = async (email: string) =>
    (await db.query<{ r: Record<string, unknown> }>('select public.hook_friends_only($1::jsonb) as r', [event(email)])).rows[0].r

  beforeAll(async () => {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      grant usage on schema auth, public to anon, authenticated;
    `)
    for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'))
  }, 60000)

  it('lets nobody in while the allowlist is empty', async () => {
    expect(await hook('friend@example.test')).toMatchObject({ error: { http_code: 403 } })
  })

  it('allows listed emails whatever their case or spacing, and only those', async () => {
    await db.exec(allowlistSql(parseFriendEmails('friend@example.test')))
    expect(await hook('friend@example.test')).toEqual({})
    expect(await hook('  Friend@Example.TEST ')).toEqual({})
    expect(await hook('stranger@example.test')).toMatchObject({ error: { http_code: 403, message: expect.stringContaining('invite-only') } })
    expect(await hook('')).toMatchObject({ error: { http_code: 403 } })
  })

  it('re-running the sync adds new friends and keeps everyone already listed', async () => {
    await db.exec(allowlistSql(parseFriendEmails('friend@example.test, second@example.test')))
    const rows = (await db.query<{ email: string }>('select email from public.signup_allowlist order by email')).rows
    expect(rows.map((r) => r.email)).toEqual(['friend@example.test', 'second@example.test'])
  })

  it('stores only normalised addresses', async () => {
    await expect(db.exec("insert into public.signup_allowlist (email) values ('Upper@Example.test')")).rejects.toThrow()
    await expect(db.exec("insert into public.signup_allowlist (email) values ('not-an-email')")).rejects.toThrow()
  })

  it('is invisible to the browser roles', async () => {
    await db.exec('set role authenticated')
    await expect(db.query('select * from public.signup_allowlist')).rejects.toThrow(/permission denied/)
    await expect(db.query('select public.hook_friends_only($1::jsonb)', [event('friend@example.test')])).rejects.toThrow(/permission denied/)
    await db.exec('set role anon')
    await expect(db.query('select * from public.signup_allowlist')).rejects.toThrow(/permission denied/)
    await db.exec('reset role')
  })
})

describe('friend email list parsing', () => {
  it('accepts commas, semicolons, spaces and new lines, lowercases and removes duplicates', () => {
    expect(parseFriendEmails('A@x.test, b@y.test;\n a@x.test  c@z.test\r\n')).toEqual(['a@x.test', 'b@y.test', 'c@z.test'])
  })

  it('refuses anything that is not a plain address, without echoing it', () => {
    expect(() => parseFriendEmails("x@y.test, evil'@x.test")).toThrow(/entry 2 is not a valid email address/)
    expect(() => parseFriendEmails("x@y.test, evil'@x.test")).not.toThrow(/evil/)
    expect(() => parseFriendEmails('a@b')).toThrow(/entry 1/)
  })

  it('builds add-only SQL that never deletes', () => {
    const sql = allowlistSql(['a@x.test'])
    expect(sql).toContain("('a@x.test')")
    expect(sql).toMatch(/on conflict \(email\) do nothing/)
    expect(sql).not.toMatch(/delete|truncate|drop/i)
    expect(allowlistSql([])).toBe('')
  })
})
