/**
 * Private-beta protection (migration 16): the owner's emergency AI switch and the one-send-per-request guard.
 * Mock providers and a disposable in-memory Postgres only; no real AI request.
 */
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { handle, readConfig, type Deps } from '../supabase/functions/_shared/gateway'

const ID = '33333333-3333-4333-8333-333333333333'
const REQUEST = { version: 1, question: 'How should I think about my training?', history: [], context: {} }
const GOOD = { text: 'Keep going.', actions: [], followUps: [] }
const config = readConfig({ AI_ENABLED: 'true', AI_SIMULATED: 'true', AI_PROVIDER: 'mock', AI_API_KEY: 'test-not-a-key', AI_MODEL: 'mock-model' })!

function setup(over: Partial<Deps> = {}) {
  const calls = { provider: 0, reserve: 0, tokens: [] as number[] }
  const seen = new Set<string>()
  const deps: Deps = {
    config,
    provider: { complete: async () => { calls.provider++; return { output: GOOD, tokens: 10 } } },
    authenticate: async (t) => (t === 'a' ? 'user-a' : null),
    hasConsent: async () => true,
    reserve: async () => { calls.reserve++; return 'ok' },
    recordTokens: async (_, n) => { calls.tokens.push(n) },
    beginRequest: async (u, id) => { const k = `${u}:${id}`; if (seen.has(k)) return 'duplicate'; seen.add(k); return 'new' },
    aiPaused: async () => false,
    allowedOrigin: 'http://localhost:5173', sleep: async () => {},
    ...over,
  }
  const call = async (method: 'GET' | 'POST', body?: unknown) => {
    const res = await handle(new Request('http://x/coach', { method, headers: { authorization: 'Bearer a' }, body: body === undefined ? undefined : JSON.stringify(body) }), deps)
    return { status: res.status, body: await res.json() }
  }
  return { calls, call }
}

describe('emergency AI switch', () => {
  it('while paused, the gateway reports not configured and no question reaches the provider', async () => {
    const { calls, call } = setup({ aiPaused: async () => true })
    expect((await call('GET')).body).toMatchObject({ configured: false, paused: true })
    expect(await call('POST', REQUEST)).toEqual({ status: 503, body: { error: 'paused' } })
    expect(calls).toMatchObject({ provider: 0, reserve: 0 })
  })
  it('an unreadable switch counts as paused (fails closed)', async () => {
    const { calls, call } = setup({ aiPaused: async () => { throw new Error('db down') } })
    expect((await call('POST', REQUEST)).body).toEqual({ error: 'paused' })
    expect(calls.provider).toBe(0)
  })
  it('switched on, answers as before', async () => {
    const { calls, call } = setup()
    expect((await call('GET')).body).toEqual({ configured: true, provider: 'mock', model: 'mock-model', endpoint: 'simulated', simulated: true })
    expect((await call('POST', REQUEST)).status).toBe(200)
    expect(calls.provider).toBe(1)
  })
})

describe('one provider call per request id', () => {
  it('a re-sent request id is refused before the provider, and its held tokens are released', async () => {
    const { calls, call } = setup()
    expect((await call('POST', { ...REQUEST, requestId: ID })).status).toBe(200)
    expect(await call('POST', { ...REQUEST, requestId: ID })).toEqual({ status: 409, body: { error: 'duplicate' } })
    expect(calls.provider).toBe(1)
    expect(calls.tokens).toEqual([10, 0])
  })
  it('falls back to the older stop check if the new one fails (migration not yet applied)', async () => {
    const { calls, call } = setup({ beginRequest: async () => { throw new Error('function missing') }, markRequest: async () => true })
    expect(await call('POST', { ...REQUEST, requestId: ID })).toEqual({ status: 499, body: { error: 'cancelled' } })
    expect(calls.provider).toBe(0)
  })
})

describe('database: ai_settings and ai_begin_request_once (disposable in-memory Postgres)', () => {
  const ALICE = '00000000-0000-0000-0000-00000000000a'
  let db: PGlite
  const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<{ r: T }>(sql, params)).rows[0]?.r
  afterAll(async () => { await db.close() })
  beforeAll(async () => {
    db = new PGlite()
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      grant usage on schema auth, public to anon, authenticated, service_role;
      insert into auth.users values ('${ALICE}');
    `)
    const dir = new URL('../supabase/migrations/', import.meta.url)
    for (const file of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(file, dir), 'utf8'))
  }, 60000)

  it('starts switched on, with exactly one settings row', async () => {
    expect(await one<boolean>('select enabled as r from public.ai_settings')).toBe(true)
    await expect(db.exec("insert into public.ai_settings (id) values (false)")).rejects.toThrow()
    expect(await one<number>('select count(*)::int as r from public.ai_settings')).toBe(1)
  })
  it('the browser roles can neither read nor change it; the server role can read it', async () => {
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`)
      await expect(db.query('select enabled from public.ai_settings')).rejects.toThrow(/permission denied/)
      await expect(db.query('update public.ai_settings set enabled = false')).rejects.toThrow(/permission denied/)
      await db.exec('reset role')
    }
    await db.exec('set role service_role')
    await expect(db.query('update public.ai_settings set enabled = false')).rejects.toThrow(/permission denied/)
    await db.exec('reset role')
    // RLS has no policy for service_role here; Supabase's service_role bypasses RLS, which the plain role here does not.
  })
  it('the owner switch records when it changed', async () => {
    const before = await one<string>('select updated_at::text as r from public.ai_settings')
    await new Promise((r) => setTimeout(r, 5))
    await db.exec("update public.ai_settings set enabled = false, reason = 'cost check'")
    expect(await one<boolean>('select enabled as r from public.ai_settings')).toBe(false)
    expect(await one<string>('select updated_at::text as r from public.ai_settings')).not.toBe(before)
    await db.exec('update public.ai_settings set enabled = true, reason = null')
  })
  it('reports new, duplicate and stopped-first request ids', async () => {
    const begin = (id: string) => one<string>('select public.ai_begin_request_once($1, $2) as r', [ALICE, id])
    expect(await begin(ID)).toBe('new')
    expect(await begin(ID)).toBe('duplicate')
    const early = '44444444-4444-4444-8444-444444444444'
    await db.query('select public.ai_cancel_request($1, $2)', [ALICE, early])
    expect(await begin(early)).toBe('cancelled')
  })
  it('the request check is server-only', async () => {
    await db.exec(`select set_config('test.uid', '${ALICE}', false); set role authenticated`)
    await expect(db.query('select public.ai_begin_request_once($1, $2)', [ALICE, ID])).rejects.toThrow(/permission denied/)
    await db.exec('reset role')
  })
})

describe('operator log without personal information', () => {
  const secretQuestion = { ...REQUEST, question: 'How should I think about my training? I am ana@example.com' }
  it('a provider failure is logged with its status code only', async () => {
    const { ProviderError } = await import('../supabase/functions/_shared/gateway')
    const events: unknown[] = []
    const { call } = setup({ log: (e) => events.push(e), provider: { complete: async () => { throw new ProviderError('provider request failed (401)', false) } } })
    expect((await call('POST', secretQuestion)).status).toBe(502)
    expect(events).toEqual([{ error: 'provider_error', status: 502, provider: 'mock', model: 'mock-model', detail: 'provider request failed (401)' }])
    expect(JSON.stringify(events)).not.toMatch(/user-a|ana|example|training/)
  })
  it('an unexpected exception logs its class name, not its message', async () => {
    const events: { detail?: string }[] = []
    const { call } = setup({ log: (e) => events.push(e), reserve: async () => { throw new TypeError('row for ana@example.com user-a') } })
    expect((await call('POST', secretQuestion)).status).toBe(500)
    expect(events).toEqual([{ error: 'server_error', status: 500, provider: 'mock', model: 'mock-model', detail: 'TypeError' }])
  })
  it('the person’s own errors are not logged, and a broken logger never changes the answer', async () => {
    const events: unknown[] = []
    const quiet = setup({ log: (e) => events.push(e), hasConsent: async () => false })
    expect((await quiet.call('POST', REQUEST)).status).toBe(403)
    expect(events).toEqual([])
    const broken = setup({ log: () => { throw new Error('log sink down') }, provider: { complete: async () => ({ output: { nonsense: true }, tokens: 1 }) } })
    expect((await broken.call('POST', REQUEST)).body).toEqual({ error: 'invalid_response' })
  })
})

describe('operator log: limits', () => {
  it('logs the shared budget running out, but not one person reaching their own limit', async () => {
    const events: unknown[] = []
    for (const reservation of ['minute', 'day', 'user_budget'] as const) {
      const { call } = setup({ log: (e) => events.push(e), reserve: async () => reservation })
      expect((await call('POST', REQUEST)).status).toBe(429)
    }
    expect(events).toEqual([])
    const { call } = setup({ log: (e) => events.push(e), reserve: async () => 'total_budget' })
    expect((await call('POST', REQUEST)).body).toEqual({ error: 'quota_exceeded' })
    expect(events).toEqual([{ error: 'quota_exceeded', status: 429, provider: 'mock', model: 'mock-model', detail: 'total_budget' }])
  })
})
