/**
 * The Cloudflare AI gateway (cloudflare/coach), run against a real SQLite database standing in for D1, real RS256
 * Access tokens and a mocked Workers AI binding. No Cloudflare service or AI provider is called.
 */
import { existsSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { clearAccessKeys, readAccess, userKey } from '../cloudflare/coach/access'
import { handleRequest, readProvider } from '../cloudflare/coach/handler'
import { d1Store } from '../cloudflare/coach/store'
import type { D1Database, D1PreparedStatement, GatewayEnv } from '../cloudflare/coach/types'
import { CONSENT_VERSION } from '../supabase/functions/_shared/protocol'

// ---- D1 stand-in over node:sqlite (same SQL dialect as D1) ----
function d1(): D1Database & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:')
  raw.exec(readFileSync('cloudflare/migrations/0001_coach.sql', 'utf8'))
  type Stmt = D1PreparedStatement & { exec(): Record<string, unknown>[] }
  const statement = (sql: string, values: unknown[] = []): Stmt => {
    const args = values.map((v) => (typeof v === 'boolean' ? Number(v) : v)) as (string | number | null)[]
    // D1 binds ?1, ?2 … by number. Node 22.12's node:sqlite (CI) binds only plain ? by position, so each ?N becomes ? with its value.
    if (/\?\d/.test(sql) && /\?(?!\d)/.test(sql)) throw new Error(`stand-in: mixed ? and ?N in ${sql}`)
    const order: number[] = []
    const text = sql.replace(/\?(\d+)/g, (_, n: string) => (order.push(Number(n) - 1), '?'))
    const bound = order.length ? order.map((i) => args[i]) : args
    const exec = () => raw.prepare(text).all(...bound) as Record<string, unknown>[]
    return {
      exec,
      bind: (...v) => statement(sql, v),
      first: async <T,>() => (exec()[0] as T) ?? null,
      all: async <T,>() => ({ results: exec() as T[], success: true }),
      run: async () => ({ results: exec(), success: true }),
    }
  }
  return {
    raw,
    prepare: (sql) => statement(sql),
    // Like D1: the whole batch runs as one transaction with nothing else in between.
    async batch<T>(statements: D1PreparedStatement[]) {
      raw.exec('begin')
      try {
        const out = (statements as Stmt[]).map((st) => ({ results: st.exec() as T[], success: true }))
        raw.exec('commit')
        return out
      } catch (e) {
        raw.exec('rollback')
        throw e
      }
    },
  }
}

// ---- Access tokens signed with a real RSA key ----
const TEAM = 'https://aura-test.cloudflareaccess.com'
const AUD = 'a'.repeat(64)
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
const otherPair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' }
const b64 = (data: string | Uint8Array) => Buffer.from(data).toString('base64url')
const NOW = Date.parse('2026-12-21T12:00:00Z')

async function token(claims: Record<string, unknown> = {}, opts: { kid?: string; key?: CryptoKey; alg?: string } = {}) {
  const head = b64(JSON.stringify({ alg: opts.alg ?? 'RS256', kid: opts.kid ?? 'k1' }))
  const body = b64(JSON.stringify({ iss: TEAM, aud: [AUD], email: 'friend@example.com', exp: NOW / 1000 + 600, iat: NOW / 1000, ...claims }))
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', opts.key ?? pair.privateKey, new TextEncoder().encode(`${head}.${body}`))
  return `${head}.${body}.${b64(new Uint8Array(sig))}`
}

// ---- the gateway under test ----
const GOOD = { text: 'Keep going: add one set to your squats this week.', actions: [], followUps: ['Want a lighter day?'] }
const ASK = { version: 1, question: 'How should I progress my squats?', history: [], context: { profile: { goal: 'strength' } } }

function setup(over: Record<string, unknown> = {}, ai: (model: string, inputs: Record<string, unknown>, options?: Record<string, unknown>) => Promise<unknown> = async () => ({ response: GOOD, usage: { total_tokens: 900 } })) {
  const db = d1()
  const calls = { ai: 0, inputs: [] as Record<string, unknown>[], options: [] as (Record<string, unknown> | undefined)[], certs: 0 }
  const env: GatewayEnv = {
    DB: db,
    AI: { run: async (model, inputs, options) => { calls.ai++; calls.inputs.push(inputs); calls.options.push(options); return ai(model, inputs, options) } },
    AI_ENABLED: 'true', AI_PROVIDER: 'workers-ai',
    ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, BETA_EMAILS: 'friend@example.com, other@example.com',
    APP_ORIGIN: 'https://aura-up.pages.dev',
    ...over,
  }
  let now = NOW
  const fetchFn = (async (url: string) => {
    if (url === `${TEAM}/cdn-cgi/access/certs`) { calls.certs++; return new Response(JSON.stringify({ keys: [jwk] })) }
    return new Response('no', { status: 404 })
  }) as typeof fetch
  const logs: unknown[] = []
  const call = async (path: string, init: { method?: string; body?: unknown; jwt?: string | null; headers?: Record<string, string> } = {}) => {
    const method = init.method ?? (init.body ? 'POST' : 'GET')
    // Browsers add Origin to every request that is not GET or HEAD, same-origin ones included.
    const headers: Record<string, string> = { 'content-type': 'application/json', ...(method !== 'GET' && { origin: 'https://aura-up.pages.dev' }), ...init.headers }
    const jwt = init.jwt === undefined ? await token() : init.jwt
    if (jwt) headers['cf-access-jwt-assertion'] = jwt
    const res = await handleRequest(new Request(`https://aura-up.pages.dev${path}`, {
      method, headers, ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
    }), env, { fetch: fetchFn, clock: () => now, log: (e) => logs.push(e) })
    return { status: res.status, body: await res.json().catch(() => null) }
  }
  const agree = (jwt?: string) => call('/api/consent', { body: { version: CONSENT_VERSION, granted: true }, jwt })
  return { db, env, calls, call, agree, logs, advance: (ms: number) => { now += ms } }
}

beforeEach(() => clearAccessKeys())

describe('cloudflare gateway: who may use it', () => {
  it('refuses everything until Access, the allow-list, the app origin and the database are set', async () => {
    for (const missing of ['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'BETA_EMAILS', 'APP_ORIGIN', 'DB']) {
      const t = setup({ [missing]: undefined })
      expect((await t.call('/api/coach', { body: ASK })).status, missing).toBe(503)
      expect(t.calls.ai).toBe(0)
    }
    expect(readAccess({ ACCESS_TEAM_DOMAIN: 'https://evil.example.com', ACCESS_AUD: AUD, BETA_EMAILS: 'a@b.co' })).toBeNull()
  })

  it('accepts only a valid Access token for an allowed email', async () => {
    const t = setup()
    await t.agree()
    expect((await t.call('/api/coach', { body: ASK })).status).toBe(200)
    const refused = [
      null,
      'not-a-jwt',
      await token({ aud: ['b'.repeat(64)] }),
      await token({ iss: 'https://other.cloudflareaccess.com' }),
      await token({ exp: NOW / 1000 - 1 }),
      await token({ nbf: NOW / 1000 + 3600 }),
      await token({ email: 'stranger@example.com' }),
      await token({ email: undefined }),
      await token({}, { key: otherPair.privateKey }),
      await token({}, { kid: 'unknown' }),
      await token({}, { alg: 'HS256' }),
    ]
    for (const jwt of refused) expect((await t.call('/api/coach', { body: ASK, jwt })).status, String(jwt).slice(0, 30)).toBe(401)
    expect(t.calls.ai).toBe(1)
  })

  it('accepts any of several Access audience tags (production and preview apps), and only those', async () => {
    const PREVIEW = 'b'.repeat(64)
    const t = setup({ ACCESS_AUD: `${AUD}, ${PREVIEW}` })
    expect((await t.call('/api/me', { jwt: await token({ aud: [PREVIEW] }) })).status).toBe(200)
    expect((await t.call('/api/me', { jwt: await token({ aud: 'c'.repeat(64) }) })).status).toBe(401)
    expect(readAccess({ ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: `${AUD},not-a-tag`, BETA_EMAILS: 'a@b.co' })).toBeNull()
  })

  it('ignores an Authorization header from the browser: only the Access header counts', async () => {
    const t = setup()
    await t.agree()
    const res = await t.call('/api/coach', { body: ASK, jwt: null, headers: { authorization: `Bearer ${await token()}` } })
    expect(res.status).toBe(401)
    expect(t.calls.ai).toBe(0)
  })

  it('refuses calls from another website', async () => {
    const t = setup()
    await t.agree()
    expect((await t.call('/api/coach', { body: ASK, headers: { origin: 'https://evil.example' } })).status).toBe(403)
    expect((await t.call('/api/coach', { body: ASK, headers: { origin: 'https://aura-up.pages.dev' } })).status).toBe(200)
  })

  it('caches Access keys instead of fetching them on every request', async () => {
    const t = setup()
    await t.agree()
    for (let i = 0; i < 3; i++) await t.call('/api/coach', { body: ASK })
    expect(t.calls.certs).toBe(1)
  })

  it('serves only /api/coach and /api/consent', async () => {
    expect((await setup().call('/api/other')).status).toBe(404)
  })
})

describe('cloudflare gateway: consent and privacy', () => {
  it('needs consent to the current terms before anything reaches the model; withdrawing stops it again', async () => {
    const t = setup()
    expect((await t.call('/api/coach', { body: ASK })).body).toEqual({ error: 'no_consent' })
    expect((await t.call('/api/consent', { body: { version: CONSENT_VERSION - 1 || 99, granted: true } })).status).toBe(400)
    expect((await t.agree()).body).toEqual({ result: 'saved' })
    expect((await t.agree()).body).toEqual({ result: 'unchanged' })
    expect((await t.call('/api/consent')).body).toEqual({ current: CONSENT_VERSION, latest: { version: CONSENT_VERSION, granted: true } })
    expect((await t.call('/api/coach', { body: ASK })).status).toBe(200)
    await t.call('/api/consent', { body: { version: CONSENT_VERSION, granted: false } })
    expect((await t.call('/api/coach', { body: ASK })).body).toEqual({ error: 'no_consent' })
    expect(t.calls.ai).toBe(1)
  })

  it('stores no email, question, answer or context, only a hashed user key and counts', async () => {
    const t = setup()
    await t.agree()
    await t.call('/api/coach', { body: { ...ASK, requestId: '11111111-1111-4111-8111-111111111111' } })
    const dump = JSON.stringify(['ai_consent', 'ai_usage', 'ai_requests', 'ai_settings'].map((table) => t.db.raw.prepare(`select * from ${table}`).all()))
    for (const secret of ['friend@example.com', 'squats', 'strength', 'Keep going']) expect(dump).not.toContain(secret)
    expect(dump).toContain(await userKey('Friend@Example.com'))
  })

  it('sends the model only the question, history and the context the app chose to share', async () => {
    const t = setup()
    await t.agree()
    await t.call('/api/coach', { body: ASK })
    const sent = JSON.stringify(t.calls.inputs[0])
    expect(sent).toContain('How should I progress my squats?')
    expect(sent).not.toContain('friend@example.com')
  })

  it('answers safety topics with the fixed reply and never calls the model', async () => {
    const t = setup()
    await t.agree()
    const res = await t.call('/api/coach', { body: { ...ASK, question: 'I have chest pain when I run, should I keep going?' } })
    expect(res.status).toBe(200)
    expect(res.body.safety).toBeTruthy()
    expect(t.calls.ai).toBe(0)
  })
})

describe('cloudflare gateway: limits and spending', () => {
  it('stops each user at the daily limit (10 by default)', async () => {
    const t = setup({ AI_PER_MINUTE: '60' })
    await t.agree()
    const codes = []
    for (let i = 0; i < 12; i++) codes.push((await t.call('/api/coach', { body: ASK })).status)
    expect(codes.filter((c) => c === 200)).toHaveLength(10)
    expect((await t.call('/api/coach', { body: ASK })).body).toEqual({ error: 'quota_exceeded' })
    expect(t.calls.ai).toBe(10)
  })

  it('applies the per-minute limit and lets it recover after a minute', async () => {
    const t = setup({ AI_PER_MINUTE: '2' })
    await t.agree()
    expect((await t.call('/api/coach', { body: ASK })).status).toBe(200)
    expect((await t.call('/api/coach', { body: ASK })).status).toBe(200)
    expect((await t.call('/api/coach', { body: ASK })).body).toEqual({ error: 'rate_limited' })
    t.advance(61_000)
    expect((await t.call('/api/coach', { body: ASK })).status).toBe(200)
  })

  it('caps all users together per day, so one day cannot use the whole free allowance', async () => {
    const t = setup({ AI_PER_DAY_TOTAL: '3', AI_PER_MINUTE: '60' })
    const other = await token({ email: 'other@example.com' })
    await t.agree()
    await t.agree(other)
    expect((await t.call('/api/coach', { body: ASK })).status).toBe(200)
    expect((await t.call('/api/coach', { body: ASK })).status).toBe(200)
    expect((await t.call('/api/coach', { body: ASK, jwt: other })).status).toBe(200)
    expect((await t.call('/api/coach', { body: ASK, jwt: other })).body).toEqual({ error: 'quota_exceeded' })
    expect(t.logs).toContainEqual(expect.objectContaining({ error: 'quota_exceeded', detail: 'total_budget' }))
  })

  it('stops at the monthly token budget and records the real usage, not the held amount', async () => {
    // As in Supabase: a request is allowed while the month's usage so far is under the budget (0, then 900).
    const t = setup({ AI_MONTHLY_TOKENS_PER_USER: '1500', AI_PER_MINUTE: '60' })
    await t.agree()
    expect((await t.call('/api/coach', { body: ASK })).status).toBe(200)
    expect(t.db.raw.prepare('select tokens from ai_usage').get()).toEqual({ tokens: 900 })
    expect((await t.call('/api/coach', { body: ASK })).status).toBe(200)
    expect((await t.call('/api/coach', { body: ASK })).body).toEqual({ error: 'quota_exceeded' })
  })

  it('never overshoots a limit when requests arrive together', async () => {
    const db = d1()
    const store = d1Store(db, () => NOW)
    const limits = { perMinute: 60, perDay: 3, monthlyTokensPerUser: 1e9, monthlyTokensTotal: 1e9, maxOutputTokens: 100, timeoutMs: 1, retries: 0, cancelPollMs: 100, perDayTotal: 1000 }
    const results = await Promise.all(Array.from({ length: 10 }, () => store.reserve('u'.repeat(64), limits, 100)))
    expect(results.filter((r) => r === 'ok')).toHaveLength(3)
    expect(results.filter((r) => r === 'day')).toHaveLength(7)
  })

  it('the owner switch pauses the AI without a redeploy', async () => {
    const t = setup()
    await t.agree()
    t.db.raw.exec('update ai_settings set enabled = 0')
    expect((await t.call('/api/coach', { body: ASK })).body).toEqual({ error: 'paused' })
    expect((await t.call('/api/coach')).body).toMatchObject({ configured: false, paused: true })
    expect(t.calls.ai).toBe(0)
  })

  it('a re-sent request id never reaches the model twice, and Stop before the start prevents the call', async () => {
    const t = setup()
    await t.agree()
    const id = '22222222-2222-4222-8222-222222222222'
    expect((await t.call('/api/coach', { body: { ...ASK, requestId: id } })).status).toBe(200)
    expect((await t.call('/api/coach', { body: { ...ASK, requestId: id } })).body).toEqual({ error: 'duplicate' })
    const stopped = '33333333-3333-4333-8333-333333333333'
    expect((await t.call('/api/coach', { body: { version: 1, cancel: stopped } })).body).toEqual({ cancelled: true })
    expect((await t.call('/api/coach', { body: { ...ASK, requestId: stopped } })).body).toEqual({ error: 'cancelled' })
    expect(t.calls.ai).toBe(1)
  })
})

describe('cloudflare gateway: Workers AI', () => {
  it('reports itself as Workers AI with the configured model and no invented provider evidence', async () => {
    const t = setup()
    await t.agree()
    expect((await t.call('/api/coach')).body).toEqual({ configured: true, provider: 'workers-ai', model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', endpoint: 'official', simulated: false })
    const res = await t.call('/api/coach', { body: ASK })
    expect(res.body).toMatchObject({ ...GOOD, meta: { provider: 'workers-ai', simulated: false, evidence: {} } })
    expect(t.calls.inputs[0]).toMatchObject({ max_tokens: 900, response_format: { type: 'json_schema' } })
  })

  it('accepts the answer as a JSON string too', async () => {
    const t = setup({}, async () => ({ response: JSON.stringify(GOOD) }))
    await t.agree()
    expect((await t.call('/api/coach', { body: ASK })).body).toMatchObject(GOOD)
  })

  it('treats "JSON Mode couldn\'t be met" and malformed answers as unusable, so the app answers offline', async () => {
    const t = setup({ AI_PER_MINUTE: '60' }, async () => { throw new Error("AiError: JSON Mode couldn't be met") })
    await t.agree()
    expect((await t.call('/api/coach', { body: ASK })).body).toEqual({ error: 'invalid_response' })
    const u = setup({}, async () => ({ response: { text: 42 } }))
    await u.agree()
    expect((await u.call('/api/coach', { body: ASK })).body).toEqual({ error: 'invalid_response' })
  })

  it('does not retry when the daily free allowance is used up, and retries a capacity error once', async () => {
    const t = setup({}, async () => { throw new Error('AiError: 4006: you have used up your daily free allocation of 10,000 neurons') })
    await t.agree()
    expect((await t.call('/api/coach', { body: ASK })).body).toEqual({ error: 'provider_error' })
    expect(t.calls.ai).toBe(1)
    expect(JSON.stringify(t.logs)).not.toContain('neurons')
    let n = 0
    const u = setup({}, async () => { if (n++ === 0) throw new Error('AiError: 3040: Capacity temporarily exceeded'); return { response: GOOD } })
    await u.agree()
    expect((await u.call('/api/coach', { body: ASK })).status).toBe(200)
    expect(u.calls.ai).toBe(2)
  })

  it('stays off for a model without documented JSON Mode, without the binding, or when AI is off', () => {
    const base = { DB: d1(), AI: { run: async () => ({}) }, AI_ENABLED: 'true', AI_PROVIDER: 'workers-ai' } as GatewayEnv
    expect(readProvider({ ...base, AI_MODEL: '@cf/some/other-model' }, fetch).provider).toBeNull()
    expect(readProvider({ ...base, AI: undefined }, fetch).provider).toBeNull()
    expect(readProvider({ ...base, AI_ENABLED: 'false' }, fetch).provider).toBeNull()
    expect(readProvider({ ...base, AI_PROVIDER: 'ollama', AI_API_KEY: 'x', AI_MODEL: 'm' }, fetch).provider).toBeNull()
  })

  it('can use Groq instead, with its key only on the server', () => {
    const { config, provider } = readProvider({ DB: d1(), AI_ENABLED: 'true', AI_PROVIDER: 'groq', AI_API_KEY: 'test-not-a-key', AI_MODEL: 'openai/gpt-oss-120b' }, fetch)
    expect(provider).not.toBeNull()
    expect(config).toMatchObject({ provider: 'groq', endpoint: { kind: 'official', host: 'api.groq.com' }, limits: { perDay: 10, maxOutputTokens: 900 } })
  })
})

describe('cloudflare gateway: deployment safety', () => {
  it('lives outside functions/, so the guest deploy (run from the repository root) never uploads it', () => {
    expect(existsSync('functions')).toBe(false)
    expect(existsSync('cloudflare/functions/api/[[path]].ts')).toBe(true)
  })
  it('the migration can run twice', () => {
    const db = d1()
    expect(() => db.raw.exec(readFileSync('cloudflare/migrations/0001_coach.sql', 'utf8'))).not.toThrow()
    expect(db.raw.prepare('select count(*) as n from ai_settings').get()).toEqual({ n: 1 })
  })
})

describe('cloudflare gateway: account, privacy controls and owner switch', () => {
  const A = { email: 'friend@example.com' }
  const B = { email: 'other@example.com' }

  it('refuses a state-changing request that does not say which page sent it', async () => {
    const t = setup()
    for (const path of ['/api/consent', '/api/coach', '/api/me', '/api/admin/ai']) {
      expect((await t.call(path, { method: path === '/api/me' ? 'DELETE' : 'POST', body: path === '/api/me' ? undefined : {}, headers: { origin: '' } })).status).toBe(403)
    }
    expect(t.calls.ai).toBe(0)
  })

  it('tells a signed-in person who they are, their consent and today\'s usage, and nobody else\'s', async () => {
    const t = setup()
    expect((await t.call('/api/me', { jwt: null })).status).toBe(401)
    expect((await t.call('/api/me', { jwt: await token({ email: 'stranger@example.com' }) })).status).toBe(401)
    await t.agree(await token(A))
    await t.call('/api/coach', { body: ASK, jwt: await token(A) })
    const me = (await t.call('/api/me', { jwt: await token(A) })).body
    expect(me).toEqual({
      email: 'friend@example.com', owner: false,
      consent: { current: CONSENT_VERSION, latest: { version: CONSENT_VERSION, granted: true } },
      usage: { today: 1, perDay: 10 },
      ai: { configured: true, paused: false, provider: 'workers-ai', model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast' },
    })
    const other = (await t.call('/api/me', { jwt: await token(B) })).body
    expect(other).toMatchObject({ email: 'other@example.com', consent: { latest: null }, usage: { today: 0 } })
    expect(JSON.stringify(other)).not.toContain('everyoneToday')
  })

  it('one person cannot stop or see another person\'s request', async () => {
    const t = setup()
    await t.agree(await token(A))
    const id = '44444444-4444-4444-8444-444444444444'
    // B "stops" A's request id: only B's own record is touched, so A's request still runs.
    expect((await t.call('/api/coach', { body: { version: 1, cancel: id }, jwt: await token(B) })).body).toEqual({ cancelled: true })
    expect((await t.call('/api/coach', { body: { ...ASK, requestId: id }, jwt: await token(A) })).status).toBe(200)
    expect(t.calls.ai).toBe(1)
  })

  it('deletes what the server holds about one person, but this month\'s counters stay so limits still hold', async () => {
    const t = setup({ AI_PER_DAY: '2' })
    await t.agree(await token(A))
    await t.agree(await token(B))
    await t.call('/api/coach', { body: { ...ASK, requestId: '55555555-5555-4555-8555-555555555555' }, jwt: await token(A) })
    await t.call('/api/coach', { body: ASK, jwt: await token(A) })
    const keyA = await userKey(A.email)
    t.db.raw.prepare("insert into ai_usage (user_key, day, requests, tokens) values (?, '2026-10-01', 3, 500)").run(keyA)
    expect((await t.call('/api/me', { method: 'DELETE', jwt: await token(A) })).body).toEqual({ deleted: true })
    const left = (table: string) => t.db.raw.prepare(`select count(*) as n from ${table} where user_key = ?`).get(keyA) as { n: number }
    expect(left('ai_consent').n).toBe(0)
    expect(left('ai_requests').n).toBe(0)
    expect(t.db.raw.prepare('select day from ai_usage where user_key = ?').all(keyA)).toEqual([{ day: '2026-12-21' }])
    // No consent any more, and even after agreeing again today's limit is still used up.
    expect((await t.call('/api/coach', { body: ASK, jwt: await token(A) })).body).toEqual({ error: 'no_consent' })
    await t.agree(await token(A))
    expect((await t.call('/api/coach', { body: ASK, jwt: await token(A) })).body).toEqual({ error: 'quota_exceeded' })
    // B is untouched.
    expect((await t.call('/api/me', { jwt: await token(B) })).body).toMatchObject({ consent: { latest: { granted: true } } })
  })

  it('only an owner can pause the AI for everyone, and it takes effect on the next question', async () => {
    const t = setup({ OWNER_EMAILS: 'boss@example.com' })
    const boss = await token({ email: 'boss@example.com' })
    await t.agree(await token(A))
    expect((await t.call('/api/admin/ai', { body: { enabled: false }, jwt: await token(A) })).status).toBe(403)
    expect((await t.call('/api/admin/ai', { body: { enabled: 'no' }, jwt: boss })).status).toBe(400)
    expect((await t.call('/api/admin/ai', { method: 'GET', jwt: boss })).status).toBe(405)
    expect((await t.call('/api/admin/ai', { body: { enabled: false, reason: 'Testing' }, jwt: boss })).body).toEqual({ enabled: false })
    expect((await t.call('/api/coach', { body: ASK, jwt: await token(A) })).body).toEqual({ error: 'paused' })
    expect((await t.call('/api/me', { jwt: boss })).body).toMatchObject({ owner: true, ai: { paused: true }, usage: { everyoneToday: 0, perDayTotal: 40 } })
    expect((await t.call('/api/admin/ai', { body: { enabled: true }, jwt: boss })).body).toEqual({ enabled: true })
    expect((await t.call('/api/coach', { body: ASK, jwt: await token(A) })).status).toBe(200)
    expect(t.calls.ai).toBe(1)
    expect(JSON.stringify(t.logs)).not.toContain('boss@')
  })

  it('cleans up old request ids and counters', async () => {
    const t = setup()
    const key = await userKey(A.email)
    t.db.raw.prepare("insert into ai_usage (user_key, day, requests) values (?, '2026-09-01', 1)").run(key)
    t.db.raw.prepare('insert into ai_requests (user_key, request_id, created_at) values (?, ?, ?)').run(key, 'old', NOW - 2 * 86_400_000)
    await t.call('/api/me', { jwt: await token(A) })
    expect(t.db.raw.prepare('select count(*) as n from ai_usage').get()).toEqual({ n: 0 })
    expect(t.db.raw.prepare('select count(*) as n from ai_requests').get()).toEqual({ n: 0 })
  })
})

describe('cloudflare gateway: Workers AI through AI Gateway', () => {
  const raw = (body: unknown, init: ResponseInit & { headers?: Record<string, string> } = {}) => new Response(JSON.stringify(body), { status: 200, ...init })

  it('passes the gateway id, skips its cache and returns the gateway log id as the only evidence', async () => {
    const t = setup({ AI_GATEWAY_ID: 'default' }, async () => raw({ result: { response: GOOD, usage: { total_tokens: 800 } }, success: true }, { headers: { 'cf-aig-log-id': '019a7b3e-5f2c-7c41-9d3e-2b8f6a1c4e07' } }))
    await t.agree()
    const res = await t.call('/api/coach', { body: ASK })
    expect(res.body).toMatchObject({ ...GOOD, meta: { provider: 'workers-ai', evidence: { requestId: '019a7b3e-5f2c-7c41-9d3e-2b8f6a1c4e07' } } })
    expect(res.body.meta.evidence.responseModel).toBeUndefined()
    expect(t.calls.options[0]).toMatchObject({ gateway: { id: 'default', skipCache: true }, returnRawResponse: true })
    expect((t.db.raw.prepare('select tokens from ai_usage').get() as { tokens: number }).tokens).toBe(800)
  })

  it('treats an error from the gateway like any provider error, and a used-up allowance is not retried', async () => {
    const t = setup({ AI_GATEWAY_ID: 'default' }, async () => raw({ errors: [{ message: 'daily free allocation', code: 4006 }], success: false }, { status: 429 }))
    await t.agree()
    expect((await t.call('/api/coach', { body: ASK })).body).toEqual({ error: 'provider_error' })
    expect(t.calls.ai).toBe(1)
  })

  it('ignores a malformed gateway id and calls Workers AI directly', async () => {
    const t = setup({ AI_GATEWAY_ID: 'Not A Gateway!' })
    await t.agree()
    expect((await t.call('/api/coach', { body: ASK })).body).toMatchObject({ meta: { evidence: {} } })
    expect(t.calls.options[0]).toBeUndefined()
  })
})
