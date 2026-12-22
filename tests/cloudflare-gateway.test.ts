/**
 * The Cloudflare AI gateway (cloudflare/coach), run against a real SQLite database standing in for D1, Google-shaped
 * RS256 ID tokens signed with a test key (served as Google's key set) and a mocked Workers AI binding.
 * No Cloudflare, Google or AI provider service is called.
 */
import { existsSync, readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { GOOGLE_CERTS, clearGoogleKeys, readAuth, userKeyFor } from '../cloudflare/coach/auth'
import { handleRequest, readProvider } from '../cloudflare/coach/handler'
import { d1Store } from '../cloudflare/coach/store'
import type { GatewayEnv } from '../cloudflare/coach/types'
import { CONSENT_VERSION } from '../supabase/functions/_shared/protocol'
import { d1 } from './d1-stand-in'

// ---- Google ID tokens signed with a real RSA key ----
const CLIENT = '123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com'
const NONCE = 'n'.repeat(43)
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
const otherPair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }
const b64 = (data: string | Uint8Array) => Buffer.from(data).toString('base64url')
const NOW = Date.parse('2026-12-21T12:00:00Z')
/** Google's stable account id for a test email (a real `sub` is a number; any stable string works here). */
const subOf = (email: unknown) => `g-${String(email ?? 'none').toLowerCase()}`
const keyOf = (email: string) => userKeyFor(subOf(email))

async function token(claims: Record<string, unknown> = {}, opts: { kid?: string; key?: CryptoKey; alg?: string } = {}) {
  const head = b64(JSON.stringify({ alg: opts.alg ?? 'RS256', kid: opts.kid ?? 'k1', typ: 'JWT' }))
  const email = 'email' in claims ? claims.email : 'friend@example.com'
  const body = b64(JSON.stringify({
    iss: 'https://accounts.google.com', aud: CLIENT, sub: subOf(email), email, email_verified: true, nonce: NONCE,
    iat: NOW / 1000, exp: NOW / 1000 + 3600, jti: crypto.randomUUID(), ...claims,
  }))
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
    GOOGLE_CLIENT_ID: CLIENT, BETA_EMAILS: 'friend@example.com, other@example.com',
    APP_ORIGIN: 'https://aura-up.pages.dev',
    ...over,
  }
  let now = NOW
  const fetchFn = (async (url: string) => {
    if (url === GOOGLE_CERTS) { calls.certs++; return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'cache-control': 'public, max-age=21600' } }) }
    return new Response('no', { status: 404 })
  }) as typeof fetch
  const logs: unknown[] = []
  const raw = async (path: string, init: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {}) => {
    const method = init.method ?? (init.body ? 'POST' : 'GET')
    // Browsers add Origin to every request that is not GET or HEAD, same-origin ones included.
    const headers: Record<string, string> = { 'content-type': 'application/json', ...(method !== 'GET' && { origin: 'https://aura-up.pages.dev' }), ...(init.cookie && { cookie: init.cookie }), ...init.headers }
    const res = await handleRequest(new Request(`https://aura-up.pages.dev${path}`, {
      method, headers, ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
    }), env, { fetch: fetchFn, clock: () => now, log: (e) => logs.push(e) })
    return { status: res.status, body: await res.json().catch(() => null), cookies: res.headers.getSetCookie() }
  }
  /** Signs in the way the sign-in page does (nonce cookie + Google credential); the session cookie, or null if refused. */
  const signIn = async (credential: string, nonce = NONCE) => {
    const res = await raw('/api/auth/google', { body: { credential }, cookie: `__Host-aura_nonce=${nonce}` })
    const set = res.cookies.find((c) => c.startsWith('__Host-aura_session=') && !c.includes('Max-Age=0'))
    return { ...res, session: set ? set.split(';')[0] : null }
  }
  const sessions = new Map<string, string | null>()
  /** `jwt` is the Google credential this person signs in with (once; the session is reused), null for nobody. */
  const call = async (path: string, init: { method?: string; body?: unknown; jwt?: string | null; headers?: Record<string, string> } = {}) => {
    const jwt = init.jwt === undefined ? await token() : init.jwt
    if (jwt && !sessions.has(jwt)) sessions.set(jwt, (await signIn(jwt)).session)
    const session = jwt ? sessions.get(jwt) ?? undefined : undefined
    const { status, body } = await raw(path, { ...init, cookie: session })
    return { status, body }
  }
  const agree = (jwt?: string) => call('/api/consent', { body: { version: CONSENT_VERSION, granted: true }, jwt })
  return { db, env, calls, call, raw, signIn, agree, logs, advance: (ms: number) => { now += ms } }
}

beforeEach(() => clearGoogleKeys())

describe('cloudflare gateway: who may use it', () => {
  it('refuses everything until the Google client ID, the invite list, the app origin and the database are set', async () => {
    for (const missing of ['GOOGLE_CLIENT_ID', 'BETA_EMAILS', 'APP_ORIGIN', 'DB']) {
      const t = setup({ [missing]: undefined })
      expect((await t.call('/api/coach', { body: ASK })).status, missing).toBe(503)
      expect((await t.raw('/api/auth/google', { body: { credential: await token() }, cookie: `__Host-aura_nonce=${NONCE}` })).status, missing).toBe(503)
      expect(t.calls.ai).toBe(0)
    }
    expect(readAuth({ GOOGLE_CLIENT_ID: 'evil.example.com', BETA_EMAILS: 'a@b.co' })).toBeNull()
    expect(readAuth({ GOOGLE_CLIENT_ID: CLIENT, BETA_EMAILS: 'not-an-email' })).toBeNull()
    expect(readAuth({ GOOGLE_CLIENT_ID: CLIENT, BETA_EMAILS: '', OWNER_EMAILS: 'boss@example.com' })?.allowed).toEqual(new Set(['boss@example.com']))
  })

  it('signs in only a valid Google ID token for an invited, verified email, with this browser\'s nonce', async () => {
    const t = setup()
    const good = await t.signIn(await token())
    expect(good.status).toBe(200)
    expect(good.session).toMatch(/^__Host-aura_session=[A-Za-z0-9_-]{43}$/)
    const set = good.cookies.find((c) => c.startsWith('__Host-aura_session='))!
    for (const attr of ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Lax', `Max-Age=${7 * 86400}`]) expect(set).toContain(attr)
    expect(good.cookies).toContain('__Host-aura_nonce=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0')
    const refused: [string, number, string][] = [
      ['not-a-jwt', 401, 'invalid_credential'],
      [await token({ aud: '999-other.apps.googleusercontent.com' }), 401, 'invalid_credential'],
      [await token({ iss: 'https://evil.example.com' }), 401, 'invalid_credential'],
      [await token({ exp: NOW / 1000 - 400 }), 401, 'invalid_credential'],
      [await token({ iat: NOW / 1000 + 3600, exp: NOW / 1000 + 7200 }), 401, 'invalid_credential'],
      [await token({ iat: NOW / 1000 - 7200, exp: NOW / 1000 + 600 }), 401, 'invalid_credential'],
      [await token({ nonce: 'x'.repeat(43) }), 401, 'invalid_credential'],
      [await token({ nonce: undefined }), 401, 'invalid_credential'],
      [await token({ sub: undefined }), 401, 'invalid_credential'],
      [await token({ email: undefined }), 401, 'invalid_credential'],
      [await token({ email_verified: false }), 403, 'unverified_email'],
      [await token({ email_verified: 'true' }), 403, 'unverified_email'],
      [await token({ email: 'stranger@example.com' }), 403, 'not_invited'],
      [await token({}, { key: otherPair.privateKey }), 401, 'invalid_credential'],
      [await token({}, { kid: 'unknown' }), 401, 'invalid_credential'],
      [await token({}, { alg: 'HS256' }), 401, 'invalid_credential'],
    ]
    for (const [credential, status, error] of refused) {
      const r = await t.signIn(credential)
      expect([r.status, r.body?.error, r.session], credential.slice(-20)).toEqual([status, error, null])
    }
    // The issuer may also be written without https://, as Google documents.
    expect((await t.signIn(await token({ iss: 'accounts.google.com' }))).status).toBe(200)
    // Upper-case emails are matched case-insensitively.
    expect((await t.signIn(await token({ email: 'Other@Example.COM' }))).status).toBe(200)
    // Without the nonce cookie this browser's sign-in page set, a stolen token is useless.
    expect((await t.raw('/api/auth/google', { body: { credential: await token() } })).status).toBe(401)
    expect((await t.raw('/api/auth/google', { body: { credential: await token() }, cookie: '__Host-aura_nonce=' + 'y'.repeat(43) })).status).toBe(401)
    expect(t.calls.ai).toBe(0)
  })

  it('accepts sign-in only as a POST from the app itself', async () => {
    const t = setup()
    const credential = await token()
    expect((await t.raw('/api/auth/google', { body: { credential }, cookie: `__Host-aura_nonce=${NONCE}`, headers: { origin: 'https://evil.example' } })).status).toBe(403)
    expect((await t.raw('/api/auth/google', { body: { credential }, cookie: `__Host-aura_nonce=${NONCE}`, headers: { origin: '' } })).status).toBe(403)
    expect((await t.raw('/api/auth/google', { method: 'GET' })).status).toBe(405)
    expect((await t.raw('/api/auth/google', { body: { credential: 'x'.repeat(5000) }, cookie: `__Host-aura_nonce=${NONCE}` })).status).toBe(413)
  })

  it('ignores an Authorization header and a Google token sent instead of the session', async () => {
    const t = setup()
    await t.agree()
    const res = await t.call('/api/coach', { body: ASK, jwt: null, headers: { authorization: `Bearer ${await token()}` } })
    expect(res.status).toBe(401)
    expect((await t.raw('/api/me', { cookie: `__Host-aura_session=${'a'.repeat(43)}` })).status).toBe(401)
    expect((await t.raw('/api/me', { cookie: `__Host-aura_session=${await token()}` })).status).toBe(401)
    expect(t.calls.ai).toBe(1 - 1)
  })

  it('refuses calls from another website', async () => {
    const t = setup()
    await t.agree()
    expect((await t.call('/api/coach', { body: ASK, headers: { origin: 'https://evil.example' } })).status).toBe(403)
    expect((await t.call('/api/coach', { body: ASK, headers: { origin: 'https://aura-up.pages.dev' } })).status).toBe(200)
  })

  it('caches Google\'s keys, and fetches again (at most once a minute) for a key id it hasn\'t seen', async () => {
    const t = setup()
    for (const email of ['friend@example.com', 'other@example.com']) await t.signIn(await token({ email }))
    expect(t.calls.certs).toBe(1)
    await t.signIn(await token({}, { kid: 'rotated' }))
    expect(t.calls.certs).toBe(1)
    t.advance(61_000)
    await t.signIn(await token({ iat: (NOW + 61_000) / 1000, exp: (NOW + 61_000) / 1000 + 3600 }, { kid: 'rotated' }))
    expect(t.calls.certs).toBe(2)
  })

  it('serves only its own routes', async () => {
    expect((await setup().call('/api/other')).status).toBe(404)
  })
})

describe('cloudflare gateway: sessions', () => {
  it('takes each Google token once, and only one that carries its id (jti)', async () => {
    const t = setup()
    const once = await token()
    expect((await t.signIn(once)).status).toBe(200)
    const again = await t.signIn(once)
    expect(again.status).toBe(401)
    expect(again.session).toBeNull()
    expect(t.logs).toContainEqual({ event: 'sign_in_refused', reason: 'replayed' })
    expect((await t.signIn(await token({ jti: undefined }))).status).toBe(401)
    // Only a hash of the token id is kept, and only until the token would have expired anyway.
    const rows = t.db.raw.prepare('select * from auth_used_tokens').all() as { jti_hash: string; expires_at: number }[]
    expect(rows).toHaveLength(1)
    expect(rows[0].jti_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(rows[0].expires_at).toBe(NOW + 3_600_000 + 300_000)
  })
  it('stores only a hash of the session token, and ends it on sign-out', async () => {
    const t = setup()
    const { session } = await t.signIn(await token())
    const value = session!.split('=')[1]
    const rows = t.db.raw.prepare('select * from auth_sessions').all() as Record<string, unknown>[]
    expect(rows).toHaveLength(1)
    expect(JSON.stringify(rows)).not.toContain(value)
    expect(rows[0]).toMatchObject({ user_key: await keyOf('friend@example.com'), email: 'friend@example.com', expires_at: NOW + 7 * 86_400_000 })
    expect((await t.raw('/api/me', { cookie: session! })).status).toBe(200)
    const out = await t.raw('/api/auth/logout', { method: 'POST', body: {}, cookie: session! })
    expect(out.status).toBe(200)
    expect(out.cookies).toContain('__Host-aura_session=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0')
    expect((await t.raw('/api/me', { cookie: session! })).status).toBe(401)
    expect(t.db.raw.prepare('select count(*) as n from auth_sessions').get()).toEqual({ n: 0 })
    // Signing out without a session still clears the cookie.
    expect((await t.raw('/api/auth/logout', { method: 'POST', body: {} })).status).toBe(200)
    expect((await t.raw('/api/auth/logout', { method: 'GET' })).status).toBe(405)
  })

  it('ends a session at its expiry, after 72 hours unused, or when the email leaves the invite list', async () => {
    let t = setup({ SESSION_DAYS: '1', SESSION_IDLE_HOURS: '720' })
    let { session } = await t.signIn(await token())
    t.advance(23 * 3_600_000)
    expect((await t.raw('/api/me', { cookie: session! })).status).toBe(200)
    t.advance(2 * 3_600_000)
    expect((await t.raw('/api/me', { cookie: session! })).status).toBe(401)

    t = setup()
    ;({ session } = await t.signIn(await token()))
    t.advance(71 * 3_600_000)
    expect((await t.raw('/api/me', { cookie: session! })).status).toBe(200) // and this use resets the idle timer
    t.advance(71 * 3_600_000)
    expect((await t.raw('/api/me', { cookie: session! })).status).toBe(200)
    t.advance(73 * 3_600_000)
    expect((await t.raw('/api/me', { cookie: session! })).status).toBe(401)

    t = setup()
    ;({ session } = await t.signIn(await token()))
    t.env.BETA_EMAILS = 'other@example.com'
    expect((await t.raw('/api/me', { cookie: session! })).status).toBe(401)
    expect(t.db.raw.prepare('select count(*) as n from auth_sessions').get()).toEqual({ n: 0 })
  })

  it('signs one person out everywhere, and only an owner can sign everyone out', async () => {
    const t = setup({ OWNER_EMAILS: 'boss@example.com' })
    const phone = (await t.signIn(await token())).session!
    const laptop = (await t.signIn(await token())).session!
    const other = (await t.signIn(await token({ email: 'other@example.com' }))).session!
    const boss = (await t.signIn(await token({ email: 'boss@example.com' }))).session!
    expect((await t.raw('/api/auth/logout-all', { method: 'POST', body: {}, cookie: phone })).status).toBe(200)
    expect((await t.raw('/api/me', { cookie: laptop })).status).toBe(401)
    expect((await t.raw('/api/me', { cookie: other })).status).toBe(200)
    expect((await t.raw('/api/admin/sessions', { method: 'POST', body: {}, cookie: other })).status).toBe(403)
    expect((await t.raw('/api/admin/sessions', { method: 'POST', body: {}, cookie: boss })).status).toBe(200)
    for (const s of [other, boss]) expect((await t.raw('/api/me', { cookie: s })).status).toBe(401)
    expect(JSON.stringify(t.logs)).not.toContain('@example.com')
  })

  it('a database error never lets anyone in', async () => {
    const t = setup()
    const { session } = await t.signIn(await token())
    t.db.raw.exec('drop table auth_sessions')
    expect((await t.raw('/api/me', { cookie: session! })).status).toBe(401)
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
    expect(dump).toContain(await keyOf('friend@example.com'))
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
      email: 'friend@example.com', account: await keyOf('friend@example.com'), owner: false, session: { expiresAt: NOW + 7 * 86_400_000 },
      consent: { current: CONSENT_VERSION, latest: { version: CONSENT_VERSION, granted: true } },
      usage: { today: 1, perDay: 10 },
      ai: { configured: true, paused: false, provider: 'workers-ai', model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast' },
    })
    const other = (await t.call('/api/me', { jwt: await token(B) })).body
    expect(other).toMatchObject({ email: 'other@example.com', account: await keyOf('other@example.com'), consent: { latest: null }, usage: { today: 0 } })
    expect(other.account).not.toBe(me.account)
    // Sign-in tells the page the same opaque account id, so the app opens this person's own data on the device.
    const fresh = await token(A)
    expect((await t.signIn(fresh)).body).toMatchObject({ signedIn: true, account: me.account })
    // The same Google token never signs in twice.
    expect((await t.signIn(fresh)).status).toBe(401)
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
    const keyA = await keyOf(A.email)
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
    const key = await keyOf(A.email)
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

describe('cloudflare gateway: photo recognition (/api/vision)', () => {
  const IMAGE = `data:image/jpeg;base64,${Buffer.from('not really a jpeg but base64').toString('base64')}`
  const MEAL = { task: 'meal', image: IMAGE }
  const seen = { response: { items: [{ name: 'Rice', grams: 180, confidence: 'high' }, { name: 'dal tadka!', grams: 150, confidence: 'medium' }, { name: 'x', grams: 10, confidence: 'low' }, { name: 'plate', grams: 99999, confidence: 'low' }] }, usage: { total_tokens: 1700 } }

  it('needs a session, AI consent, Workers AI and a well-formed photo before calling the model', async () => {
    const t = setup({}, async () => seen)
    expect((await t.call('/api/vision', { body: MEAL, jwt: null })).status).toBe(401)
    expect((await t.call('/api/vision', { body: MEAL })).body).toEqual({ error: 'no_consent' })
    await t.agree()
    expect((await t.call('/api/vision', { body: { task: 'meal', image: 'https://example.com/a.jpg' } })).status).toBe(400)
    expect((await t.call('/api/vision', { body: { task: 'recipe', image: IMAGE } })).status).toBe(400)
    expect((await t.call('/api/vision', { body: { task: 'meal', image: `data:image/jpeg;base64,${'A'.repeat(401_000)}` } })).status).toBe(413)
    expect((await t.call('/api/vision', { method: 'GET' })).status).toBe(405)
    expect(t.calls.ai).toBe(0)
    for (const over of [{ AI_PROVIDER: 'groq', AI_API_KEY: 'k' }, { AI_ENABLED: 'false' }, { AI_VISION: 'false' }, { AI: undefined }]) {
      const off = setup(over, async () => seen)
      await off.agree()
      expect((await off.call('/api/vision', { body: MEAL })).body, JSON.stringify(over)).toEqual({ error: 'not_configured' })
      expect(off.calls.ai).toBe(0)
    }
  })

  it('returns only checked names and grams, never calories, and logs no content', async () => {
    const t = setup({}, async () => seen)
    await t.agree()
    const r = await t.call('/api/vision', { body: MEAL })
    expect(r.status).toBe(200)
    expect(r.body).toEqual({
      version: 1, task: 'meal', estimate: true, model: '@cf/meta/llama-4-scout-17b-16e-instruct',
      items: [{ name: 'rice', grams: 180, confidence: 'high' }, { name: 'dal tadka', grams: 150, confidence: 'medium' }],
    })
    const msgs = t.calls.inputs[0].messages as { role: string; content: unknown }[]
    expect(JSON.stringify(msgs[1].content)).toContain(IMAGE)
    expect(JSON.stringify(t.logs)).not.toContain('rice')
    expect(JSON.stringify(t.logs)).not.toContain(IMAGE.slice(30))
  })

  it('counts against the same daily limit as the Coach and respects the owner pause', async () => {
    const t = setup({ AI_PER_DAY: '2' }, async () => seen)
    await t.agree()
    expect((await t.call('/api/vision', { body: MEAL })).status).toBe(200)
    expect((await t.call('/api/vision', { body: MEAL })).status).toBe(200)
    expect((await t.call('/api/vision', { body: MEAL })).body).toEqual({ error: 'quota_exceeded' })
    const p = setup({}, async () => seen)
    await p.agree()
    await d1Store(p.db, () => NOW).setEnabled(false, 'test')
    expect((await p.call('/api/vision', { body: MEAL })).body).toEqual({ error: 'paused' })
    expect(p.calls.ai).toBe(0)
  })

  it('treats an unreadable answer or a provider failure as no result', async () => {
    const t = setup({}, async () => ({ response: 'I think there is food' }))
    await t.agree()
    expect((await t.call('/api/vision', { body: MEAL })).body).toEqual({ error: 'invalid_response' })
    const f = setup({}, async () => { throw new Error('upstream 3040 capacity') })
    await f.agree()
    expect((await f.call('/api/vision', { body: MEAL })).body).toEqual({ error: 'provider_error' })
  })
})

it('protects creative recipes with the same consent and daily limits as vision', async()=>{
  const brief = {task:'recipe',meal:'Snack',style:0,pantry:[{id:'egg'},{id:'corn'},{id:'onion'}],pair:[],avoid:[]}
  const dish = {title:'Golden folds',ingredients:brief.pantry.map(i=>({...i,grams:50})),steps:['Steam the corn and onion.','Fold into eggs and cook until set.']}
  const t = setup({AI_PER_DAY:'1'},async()=>({response:dish,usage:{total_tokens:600}}))
  expect((await t.call('/api/vision',{body:brief})).body).toEqual({error:'no_consent'})
  await t.agree()
  expect((await t.call('/api/vision',{body:brief})).body).toMatchObject({items:[dish]})
  expect((await t.call('/api/vision',{body:brief})).body).toEqual({error:'quota_exceeded'})
  expect(JSON.stringify(t.calls.inputs[0])).toContain('Sweet corn')
})

describe('open Google registration', () => {
  const config = { PUBLIC_GOOGLE_SIGNIN: 'true', OWNER_EMAILS: 'boss@gmail.com' }
  it('admits verified newcomers with separate storage while protecting the owner and anonymous routes', async () => {
    const t = setup({ ...config, AI_PER_DAY: '500', AI_PER_DAY_TOTAL: '900' })
    const jwt = await token({ email: 'new@example.com' })
    const a = await t.call('/api/me', { jwt })
    expect(a.body).toMatchObject({ owner: false, usage: { today: 0, perDay: 10 } })
    expect(a.body.usage.everyoneToday).toBeUndefined()
    const b = await t.call('/api/me', { jwt: await token({ email: 'boss@gmail.com' }) })
    expect(b.body).toMatchObject({ owner: true, usage: { perDayTotal: 40 } })
    expect(a.body.account).not.toEqual(b.body.account)
    expect((await t.call('/api/reports', { jwt, body: { account: b.body.account, action: 'read' } })).status).toBe(403)
    expect((await t.call('/api/admin/ai', { jwt, body: { enabled: false } })).status).toBe(403)
    expect((await t.raw('/api/me')).status).toBe(401)
    expect((await t.signIn(await token({ email_verified: false }))).session).toBeNull()
    t.env.PUBLIC_GOOGLE_SIGNIN = 'false'
    expect((await t.call('/api/me', { jwt })).status).toBe(401)
  })
  it('fails closed for missing owners, ambiguous flags and unauthoritative owner email', async () => {
    const claims = { email: 'outsider@example.net' }
    expect((await setup({ PUBLIC_GOOGLE_SIGNIN: 'true' }).signIn(await token(claims))).status).toBe(503)
    expect((await setup({ ...config, PUBLIC_GOOGLE_SIGNIN: 'yes' }).signIn(await token(claims))).status).toBe(403)
    expect((await setup({ ...config, OWNER_EMAILS: claims.email }).signIn(await token(claims))).status).toBe(403)
  })
  it('keeps consent, the per-account cap and the daily pool effective for new users', async () => {
    const t = setup({ ...config, AI_PER_DAY: '1', AI_PER_DAY_TOTAL: '2' })
    for (let i = 0; i < 3; i++) {
      const jwt = await token({ email: 'new'+i+'@example.com' })
      const ask = () => t.call('/api/coach', { body: ASK, jwt })
      expect((await ask()).body.error).toBe('no_consent')
      await t.agree(jwt)
      if (i < 2) expect((await ask()).status).toBe(200)
      expect((await ask()).body.error).toBe('quota_exceeded')
    }
    expect(t.calls.ai).toBe(2)
  })
})

it('never increases a zero AI allowance during open registration', async () => {
  const t = setup({ PUBLIC_GOOGLE_SIGNIN: 'true', OWNER_EMAILS: 'boss@gmail.com', AI_PER_DAY: '0' })
  await t.agree()
  expect((await t.call('/api/coach', { body: ASK })).body.error).toBe('quota_exceeded')
  expect(t.calls.ai).toBe(0)
})
