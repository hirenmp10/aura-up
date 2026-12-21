/**
 * The app's Cloudflare transport (VITE_AI_GATEWAY=cloudflare): what it sends to /api/* on its own origin, how it
 * reads the answers, how it signs out and how it keeps each account's data on this device apart.
 * fetch, the service worker and Cache Storage are faked; nothing leaves the machine.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONSENT_VERSION } from '../supabase/functions/_shared/protocol'

type Call = { url: string; init: RequestInit }
let calls: Call[] = []
let answer: (call: Call) => Response | object | Promise<Response | object>

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
/** What fetch returns for a redirect with redirect: 'manual'. */
const redirected = { type: 'opaqueredirect', status: 0, ok: false, headers: new Headers(), json: async () => null }
const signedOut = () => json({ error: 'signed_out' }, 401)

async function load() {
  vi.resetModules()
  vi.stubEnv('VITE_AI_GATEWAY', 'cloudflare')
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const call = { url, init }
    calls.push(call)
    return answer(call)
  }))
  const cf = await import('../src/services/cloudflareGateway')
  const gw = await import('../src/services/aiGateway')
  return { cf, gw }
}

beforeEach(() => { calls = []; answer = () => json({}); localStorage.clear() })
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

const ASK = { version: 1 as const, question: 'How do I progress squats?', history: [], context: {} }

describe('cloudflare client: reading the API', () => {
  it('calls its own origin with the session cookie, no token and no redirect following', async () => {
    const { cf } = await load()
    answer = () => json({ configured: true })
    await cf.api('/api/coach')
    expect(calls[0].url).toBe('/api/coach')
    expect(calls[0].init).toMatchObject({ credentials: 'same-origin', redirect: 'manual', cache: 'no-store' })
    expect(JSON.stringify(calls[0].init.headers)).not.toMatch(/authorization/i)
  })

  it('tells signed-out, offline and broken answers apart', async () => {
    const { cf } = await load()
    answer = signedOut
    expect(await cf.api('/api/me')).toMatchObject({ ok: false, problem: 'signed_out' })
    // Any 401 is a session that ended, whatever the body says.
    answer = () => json({ error: 'unauthorised' }, 401)
    expect(await cf.api('/api/me')).toMatchObject({ ok: false, problem: 'signed_out' })
    answer = () => new Response('Sign in required', { status: 401 })
    expect(await cf.api('/api/me')).toMatchObject({ ok: false, problem: 'signed_out' })
    // Something other than the API answered: never treated as success.
    answer = () => redirected
    expect(await cf.api('/api/me')).toMatchObject({ ok: false, problem: 'error' })
    answer = () => new Response('<html>Sign in</html>', { status: 200, headers: { 'content-type': 'text/html' } })
    expect(await cf.api('/api/me')).toMatchObject({ ok: false, problem: 'error' })
    answer = () => json({ error: 'forbidden_origin' }, 403)
    expect(await cf.api('/api/me')).toMatchObject({ ok: false, problem: 'error', error: 'forbidden_origin' })
    answer = () => { throw new TypeError('Failed to fetch') }
    expect(await cf.api('/api/me')).toMatchObject({ ok: false, problem: 'offline' })
    answer = () => json({ error: 'quota_exceeded' }, 429)
    expect(await cf.api('/api/coach', { body: ASK })).toMatchObject({ ok: false, problem: 'error', error: 'quota_exceeded', status: 429 })
  })

  it('keeps the account details and the reason they are missing', async () => {
    const { cf } = await load()
    const me = { email: 'friend@example.com', owner: false, consent: { current: CONSENT_VERSION, latest: null }, usage: { today: 2, perDay: 10 }, ai: { configured: true, paused: false } }
    answer = () => json(me)
    expect(await cf.refreshAccount()).toEqual(me)
    expect(cf.useCloudAccount.getState()).toMatchObject({ me, problem: null })
    answer = signedOut
    await cf.refreshAccount()
    expect(cf.useCloudAccount.getState()).toMatchObject({ me: null, problem: 'signed_out' })
  })
})

describe('cloudflare client: the Coach transport', () => {
  it('is connected only when the gateway says it is configured', async () => {
    const { gw, cf } = await load()
    answer = () => json({ configured: true, provider: 'workers-ai', model: 'm' })
    expect(await gw.gatewayStatus()).toBe('connected')
    answer = () => json({ configured: false, paused: true })
    expect(await gw.gatewayStatus()).toBe('offline')
    answer = signedOut
    expect(await gw.gatewayStatus()).toBe('offline')
    expect(cf.useCloudAccount.getState().problem).toBe('signed_out')
  })

  it('sends the question with a request id and returns the server\'s answer unchanged', async () => {
    const { gw } = await load()
    const reply = { version: 1, text: 'Add a set.', actions: [], followUps: [], meta: { provider: 'workers-ai', evidence: { requestId: 'log-1' } } }
    answer = () => json(reply)
    const out = await gw.gatewayProvider.complete(ASK, new AbortController().signal)
    expect(out).toEqual(reply)
    const sent = JSON.parse(String(calls[0].init.body))
    expect(sent).toMatchObject({ ...ASK })
    expect(sent.requestId).toMatch(/^[0-9a-f-]{36}$/)
    expect(calls[0].init.method).toBe('POST')
  })

  it('turns failures into messages the Coach shows next to its offline answer', async () => {
    const { gw } = await load()
    const signal = new AbortController().signal
    answer = () => json({ error: 'quota_exceeded' }, 429)
    await expect(gw.gatewayProvider.complete(ASK, signal)).rejects.toThrow('You’ve reached the AI usage limit.')
    answer = () => json({ error: 'paused' }, 503)
    await expect(gw.gatewayProvider.complete(ASK, signal)).rejects.toThrow('The AI Coach is paused for now.')
    answer = signedOut
    await expect(gw.gatewayProvider.complete(ASK, signal)).rejects.toThrow('You’re signed out. Reload the page to sign in again.')
  })

  it('Stop sends a cancel for the same request id, even while the page closes', async () => {
    const { gw } = await load()
    const controller = new AbortController()
    answer = (c) => JSON.parse(String(c.init.body)).cancel ? json({ cancelled: true }) : new Promise<Response>(() => {})
    void gw.gatewayProvider.complete(ASK, controller.signal).catch(() => {})
    await Promise.resolve()
    controller.abort()
    await vi.waitFor(() => expect(calls.length).toBe(2))
    const asked = JSON.parse(String(calls[0].init.body))
    const stop = JSON.parse(String(calls[1].init.body))
    expect(stop).toEqual({ version: 1, cancel: asked.requestId })
    expect(calls[1].init.keepalive).toBe(true)
  })

  it('saves consent on the server with the current version, and reports a failure', async () => {
    const { gw } = await load()
    answer = (c) => c.url === '/api/consent' ? json({ result: 'saved' }) : json({})
    expect(await gw.recordConsent(true)).toBe(true)
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ version: CONSENT_VERSION, granted: true })
    answer = signedOut
    expect(await gw.recordConsent(false)).toBe(false)
  })

  it('deletes the server records and uses the owner switch through their own routes', async () => {
    const { cf } = await load()
    answer = () => json({ ok: true })
    await cf.deleteServerRecords()
    expect(calls[0]).toMatchObject({ url: '/api/me', init: { method: 'DELETE' } })
    calls = []
    await cf.setAiEnabled(false, 'Paused by the owner')
    expect(calls[0].url).toBe('/api/admin/ai')
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ enabled: false, reason: 'Paused by the owner' })
  })
})

describe('cloudflare client: signing out', () => {
  function fakeOfflineCopies() {
    const unregistered: number[] = []
    const deleted: string[] = []
    vi.stubGlobal('navigator', { ...navigator, serviceWorker: { getRegistrations: async () => [{ unregister: async () => unregistered.push(1) }, { unregister: async () => unregistered.push(2) }] } })
    vi.stubGlobal('caches', { keys: async () => ['fitnessapp-shell-1', 'fitnessapp-camera-1'], delete: async (k: string) => (deleted.push(k), true) })
    return { unregistered, deleted }
  }

  it('ends the session on the server, removes the offline copies and returns to the sign-in page', async () => {
    const { cf } = await load()
    const copies = fakeOfflineCopies()
    localStorage.setItem(cf.ACCOUNT_KEY, 'a'.repeat(64))
    answer = () => json({ signedOut: true })
    const went: string[] = []
    expect(await cf.signOut('this_device', (p) => went.push(p))).toMatchObject({ ok: true })
    expect(calls[0]).toMatchObject({ url: '/api/auth/logout', init: { method: 'POST' } })
    expect(copies.unregistered).toEqual([1, 2])
    expect(copies.deleted).toEqual(['fitnessapp-shell-1', 'fitnessapp-camera-1'])
    expect(localStorage.getItem(cf.ACCOUNT_KEY)).toBeNull()
    expect(went).toEqual(['/'])
    expect(cf.useCloudAccount.getState()).toMatchObject({ me: null, problem: 'signed_out' })
  })

  it('signs out everywhere, or (owner) everyone, through their own routes', async () => {
    const { cf } = await load()
    fakeOfflineCopies()
    answer = () => json({ signedOut: true })
    await cf.signOut('everywhere', () => {})
    await cf.signOut('everyone', () => {})
    expect(calls.map((c) => c.url)).toEqual(['/api/auth/logout-all', '/api/admin/sessions'])
  })

  it('offline, nothing pretends to sign out: the session cookie can only be ended by the server', async () => {
    const { cf } = await load()
    const copies = fakeOfflineCopies()
    localStorage.setItem(cf.ACCOUNT_KEY, 'a'.repeat(64))
    answer = () => { throw new TypeError('Failed to fetch') }
    const went: string[] = []
    expect(await cf.signOut('this_device', (p) => went.push(p))).toMatchObject({ ok: false, problem: 'offline' })
    expect(went).toEqual([])
    expect(copies.deleted).toEqual([])
    expect(localStorage.getItem(cf.ACCOUNT_KEY)).toBe('a'.repeat(64))
    // A non-owner asking to sign everyone out is refused and stays signed in.
    answer = () => json({ error: 'forbidden' }, 403)
    expect(await cf.signOut('everyone', (p) => went.push(p))).toMatchObject({ ok: false, error: 'forbidden' })
    expect(went).toEqual([])
  })

  it('a session that had already ended still clears this device', async () => {
    const { cf } = await load()
    const copies = fakeOfflineCopies()
    answer = signedOut
    const went: string[] = []
    await cf.signOut('this_device', (p) => went.push(p))
    expect(went).toEqual(['/'])
    expect(copies.deleted.length).toBe(2)
  })
})

describe('cloudflare client: each account\'s data on this device', () => {
  const A = 'a'.repeat(64)
  const B = 'b'.repeat(64)
  const me = (account: string) => ({ email: 'x@example.com', account, owner: false, consent: { current: CONSENT_VERSION, latest: null }, usage: { today: 0, perDay: 10 }, ai: { configured: true, paused: false } })

  it('opens the signed-in account\'s own records and never another friend\'s on a shared browser', async () => {
    const { cf } = await load()
    const { useStore } = await import('../src/store/useStore')
    localStorage.setItem(cf.ACCOUNT_KEY, A)
    cf.openCloudOwner()
    useStore.getState().addWater('2026-12-21', 500)
    expect(useStore.persist.getOptions().name).toBe(`fitnessapp:v1:user:cf-${A}`)

    // B signs in on the same browser: the sign-in page records B, and /api/me confirms it.
    localStorage.setItem(cf.ACCOUNT_KEY, B)
    cf.openCloudOwner()
    expect(useStore.getState().water).toEqual([])
    // If the marker was stale, /api/me switches to the right account before anything else.
    localStorage.setItem(cf.ACCOUNT_KEY, A)
    cf.openCloudOwner()
    expect(useStore.getState().water.length).toBe(1)
    answer = () => json(me(B))
    await cf.refreshAccount()
    expect(localStorage.getItem(cf.ACCOUNT_KEY)).toBe(B)
    expect(useStore.getState().water).toEqual([])
    expect(JSON.parse(localStorage.getItem(`fitnessapp:v1:user:cf-${B}`) ?? '{"state":{"water":[]}}').state.water).toEqual([])
    expect(JSON.parse(localStorage.getItem(`fitnessapp:v1:user:cf-${A}`)!).state.water.length).toBe(1)
  })

  it('without a valid account marker opens an empty, separate store, never the guest data', async () => {
    const { cf } = await load()
    const { useStore } = await import('../src/store/useStore')
    localStorage.setItem(cf.ACCOUNT_KEY, '../guest')
    cf.openCloudOwner()
    expect(useStore.persist.getOptions().name).toBe('fitnessapp:v1:user:cf-unknown')
  })
})
