/**
 * The app's Cloudflare transport (VITE_AI_GATEWAY=cloudflare): what it sends to /api/* on its own origin and how it
 * reads Cloudflare Access's answers. fetch is faked; nothing leaves the machine.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONSENT_VERSION } from '../supabase/functions/_shared/protocol'

type Call = { url: string; init: RequestInit }
let calls: Call[] = []
let answer: (call: Call) => Response | object | Promise<Response | object>

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
/** What fetch returns for a redirect with redirect: 'manual'. */
const accessRedirect = { type: 'opaqueredirect', status: 0, ok: false, headers: new Headers(), json: async () => null }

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

beforeEach(() => { calls = []; answer = () => json({}) })
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

const ASK = { version: 1 as const, question: 'How do I progress squats?', history: [], context: {} }

describe('cloudflare client: reading Access and the API', () => {
  it('calls its own origin with the Access cookie, no token and no redirect following', async () => {
    const { cf } = await load()
    answer = () => json({ configured: true })
    await cf.api('/api/coach')
    expect(calls[0].url).toBe('/api/coach')
    expect(calls[0].init).toMatchObject({ credentials: 'same-origin', redirect: 'manual', cache: 'no-store' })
    expect(JSON.stringify(calls[0].init.headers)).not.toMatch(/authorization/i)
  })

  it('tells signed-out, not-invited, offline and broken answers apart', async () => {
    const { cf } = await load()
    answer = () => accessRedirect
    expect(await cf.api('/api/me')).toMatchObject({ ok: false, problem: 'signed_out' })
    answer = () => new Response('<html>Sign in</html>', { status: 200, headers: { 'content-type': 'text/html' } })
    expect(await cf.api('/api/me')).toMatchObject({ ok: false, problem: 'error' })
    answer = () => new Response('Forbidden', { status: 403 })
    expect(await cf.api('/api/me')).toMatchObject({ ok: false, problem: 'signed_out' })
    answer = () => json({ error: 'unauthorised' }, 401)
    expect(await cf.api('/api/me')).toMatchObject({ ok: false, problem: 'not_invited' })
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
    answer = () => accessRedirect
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
    answer = () => accessRedirect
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
    answer = () => accessRedirect
    await expect(gw.gatewayProvider.complete(ASK, signal)).rejects.toThrow('Your sign-in has expired. Reload the page to sign in again.')
    answer = () => json({ error: 'unauthorised' }, 401)
    await expect(gw.gatewayProvider.complete(ASK, signal)).rejects.toThrow('This email isn’t on the invite list for the AI Coach.')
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
    answer = () => accessRedirect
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
