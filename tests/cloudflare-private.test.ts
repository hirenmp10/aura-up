/**
 * scripts/hosted/cloudflare-private.mjs against a fake Cloudflare API: what the friends-only deploy reads, what it
 * creates, the protection gate and rollback. Request and answer shapes follow Cloudflare's published OpenAPI schema
 * (github.com/cloudflare/api-schemas). No request leaves the machine.
 */
import { describe, expect, it } from 'vitest'
import { checkPrivate, checkProtected, DEFAULT_MODEL, emailsFrom, liveEvidence, rollbackPrivate, ROUTES, secrets, setupPrivate, wranglerToml } from '../scripts/hosted/cloudflare-private.mjs'
import { DEFAULT_MODEL as GATEWAY_MODEL } from '../cloudflare/coach/workers-ai.ts'

const ACCOUNT = 'a'.repeat(32)
const TOKEN = 'test-token-not-real'
const APP_URL = 'https://aura-up.pages.dev'
const CLIENT = '123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com'
const D1_ID = '11111111-2222-4333-8444-555555555555'

type Req = { method: string; path: string; body?: Record<string, unknown> }
const ok = (result: unknown) => ({ status: 200, body: { success: true, errors: [], result } })
const denied = { status: 403, body: { success: false, errors: [{ code: 10000, message: 'Authentication error' }] } }
const notEnabled = { status: 403, body: { success: false, errors: [{ code: 9999, message: 'access.api.error.not_enabled' }] } }

function fakeApi(routes: Record<string, (r: Req) => { status: number; body: unknown }>) {
  const seen: Req[] = []
  const fetch = async (url: string, init: RequestInit = {}) => {
    const u = new URL(url)
    const path = u.pathname.replace(`/client/v4/accounts/${ACCOUNT}`, '') + u.search
    const req = { method: init.method ?? 'GET', path, body: init.body ? JSON.parse(String(init.body)) : undefined }
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`)
    seen.push(req)
    const handler = routes[`${req.method} ${path}`] ?? routes[`${req.method} ${path.split('?')[0]}`]
    const r = handler ? handler(req) : { status: 404, body: { success: false, errors: [{ code: 7003, message: 'not found' }] } }
    return new Response(JSON.stringify(r.body), { status: r.status })
  }
  return { fetch, seen }
}

const base = { token: TOKEN, accountId: ACCOUNT, appUrl: APP_URL, project: 'aura-up', clientId: CLIENT, beta: 'Friend@Example.com, other@example.com', owners: 'me@example.com' }
const project = (failOpen: boolean | undefined) => ({ name: 'aura-up', subdomain: 'aura-up.pages.dev', deployment_configs: { production: { fail_open: failOpen }, preview: { fail_open: failOpen } } })
const ready = {
  'GET /d1/database': () => ok([]),
  'GET /pages/projects/aura-up': () => ok(project(true)),
  'GET /access/apps': () => notEnabled,
}

describe('friends-only deploy: reading what exists', () => {
  it('stops before writes if Pages assigns an unexpected Google origin', async () => {
    const api = fakeApi({ ...ready, 'GET /pages/projects/aura-up': () => ok({ ...project(false), subdomain: 'aura-up-123.pages.dev' }) })
    const r = await setupPrivate({ ...base, appUrl: 'https://aura-up-123.pages.dev', expectedOrigin: APP_URL, apply: true, fetch: api.fetch })
    expect(r.ok).toBe(false)
    expect(r.lines.join(' ')).toContain('Google JavaScript origin')
    expect(api.seen.every(q => q.method === 'GET')).toBe(true)
  })

  it('rejects mismatched project metadata before creating D1', async () => {
    const api = fakeApi(ready)
    const r = await setupPrivate({ ...base, appUrl: 'https://another.pages.dev', apply: true, fetch: api.fetch })
    expect(r.ok).toBe(false)
    expect(api.seen.every(q => q.method === 'GET')).toBe(true)
  })

  it('normalises the invite list', () => {
    expect(emailsFrom(' A@x.co;b@y.org ', 'a@x.co', 'not-an-email')).toEqual(['a@x.co', 'b@y.org'])
  })

  it('needs no Cloudflare Access or Zero Trust at all', async () => {
    const api = fakeApi(ready)
    const r = await checkPrivate({ ...base, fetch: api.fetch })
    expect(r.ok).toBe(true)
    expect(r.lines.join('\n')).not.toMatch(/Zero Trust|one-time|Access application/)
    // The only Access request is a read that notices leftover token permissions; it never decides anything.
    expect(api.seen.filter((q) => q.path.startsWith('/access')).map((q) => q.method)).toEqual(['GET'])
  })

  it('points out Access permissions left on the token, so they can be removed', async () => {
    const r = await checkPrivate({ ...base, fetch: fakeApi({ ...ready, 'GET /access/apps': () => ok([]) }).fetch })
    expect(r.ok).toBe(true)
    expect(r.lines.join('\n')).toMatch(/::warning::.*still has Cloudflare Access permissions.*Access: Apps and Policies · Edit/)
    for (const answer of [denied, notEnabled]) {
      const quiet = await checkPrivate({ ...base, fetch: fakeApi({ ...ready, 'GET /access/apps': () => answer }).fetch })
      expect(quiet.lines.join('\n')).not.toContain('Access permissions')
    }
  })

  it('names the permission to add when the token lacks one, with Cloudflare\'s own reason', async () => {
    let r = await checkPrivate({ ...base, fetch: fakeApi({ ...ready, 'GET /d1/database': () => denied }).fetch })
    expect(r.ok).toBe(false)
    expect(r.lines.join('\n')).toContain('"D1 · Edit"')
    expect(r.lines.join('\n')).toContain('(Cloudflare said: HTTP 403, code 10000 "Authentication error")')
    expect(r.lines.join('\n')).not.toContain(TOKEN)
    r = await checkPrivate({ ...base, fetch: fakeApi({ ...ready, 'GET /pages/projects/aura-up': () => denied }).fetch })
    expect(r.ok).toBe(false)
    expect(r.lines.join('\n')).toContain('"Cloudflare Pages · Edit"')
  })

  it('reports AI Gateway read access for the evidence check, without blocking a deploy', async () => {
    let api = fakeApi({ ...ready, 'GET /ai-gateway/gateways': () => denied })
    let r = await checkPrivate({ ...base, fetch: api.fetch })
    expect(r.ok).toBe(true)
    expect(r.lines.join('\n')).toMatch(/::warning::.*"AI Gateway · Read"/)
    expect(api.seen.filter((q) => q.path.startsWith('/ai-gateway')).map((q) => q.method)).toEqual(['GET'])

    api = fakeApi({ ...ready, 'GET /ai-gateway/gateways': () => ok([{ id: 'default' }]) })
    r = await checkPrivate({ ...base, fetch: api.fetch })
    expect(r.lines.join('\n')).toContain('ok  the token can read AI Gateway (gateway "default" exists)')

    api = fakeApi({ ...ready, 'GET /ai-gateway/gateways': () => ok([]) })
    r = await checkPrivate({ ...base, fetch: api.fetch })
    expect(r.lines.join('\n')).toContain('creates gateway "default" on the first AI request')
  })

  it('needs the invite list, a Google Web client ID and a pages.dev address, and never prints an email', async () => {
    const api = fakeApi(ready)
    const empty = await checkPrivate({ ...base, beta: '', owners: '', clientId: '', fetch: api.fetch })
    expect(empty.ok).toBe(false)
    expect(empty.lines.join()).toContain('BETA_EMAILS is empty')
    expect(empty.lines.join()).toMatch(/GOOGLE_CLIENT_ID is missing.*Authorized JavaScript origin: https:\/\/aura-up\.pages\.dev/)
    // The account is still checked, so one dry run lists everything that is missing.
    expect(empty.lines.join('\n')).toContain('will create the D1 database')
    expect((await checkPrivate({ ...base, clientId: 'my-client', fetch: api.fetch })).lines.join()).toContain('doesn\'t look like a Google Web client ID')
    expect((await checkPrivate({ ...base, appUrl: 'https://example.com', fetch: api.fetch })).ok).toBe(false)
    const r = await checkPrivate({ ...base, fetch: api.fetch })
    expect(r.ok).toBe(true)
    expect(r.lines.join('\n')).not.toMatch(/@/)
    expect(r.lines.join('\n')).toContain('3 invited email(s), 1 owner(s)')
  })

  it('lists what a setup run would create or change, and changes nothing', async () => {
    const api = fakeApi(ready)
    const r = await setupPrivate({ ...base, apply: false, fetch: api.fetch })
    expect(r.ok).toBe(true)
    expect(r.lines.join('\n')).toMatch(/will create the D1 database aura-up-coach/)
    expect(r.lines.join('\n')).toMatch(/will set production and preview to fail closed/)
    expect(api.seen.every((q) => q.method === 'GET')).toBe(true)
  })
})

describe('friends-only deploy: setting up', () => {
  it('creates D1 and makes production and previews fail closed', async () => {
    const changed: Req[] = []
    const api = fakeApi({
      ...ready,
      'POST /d1/database': (r) => { changed.push(r); return ok({ uuid: D1_ID, name: 'aura-up-coach' }) },
      'PATCH /pages/projects/aura-up': (r) => { changed.push(r); return ok(project(false)) },
    })
    const r = await setupPrivate({ ...base, apply: true, fetch: api.fetch })
    expect(r.ok).toBe(true)
    expect(r.outputs).toEqual({ d1_id: D1_ID })
    expect(changed[0].body).toEqual({ name: 'aura-up-coach' })
    expect(changed[1]).toMatchObject({ method: 'PATCH', body: { deployment_configs: { production: { fail_open: false }, preview: { fail_open: false } } } })
    expect(api.seen.some((q) => q.path.startsWith('/access') && q.method !== 'GET')).toBe(false)
  })

  it('stops if Cloudflare did not really switch fail-open off', async () => {
    const api = fakeApi({ ...ready, 'GET /d1/database': () => ok([{ uuid: D1_ID, name: 'aura-up-coach' }]), 'PATCH /pages/projects/aura-up': () => ok(project(true)) })
    const r = await setupPrivate({ ...base, apply: true, fetch: api.fetch })
    expect(r.ok).toBe(false)
    expect(r.lines.at(-1)).toContain('Couldn\'t set the Pages project to fail closed')
  })

  it('changes nothing that is already right', async () => {
    const api = fakeApi({ ...ready, 'GET /d1/database': () => ok([{ uuid: D1_ID, name: 'aura-up-coach' }]), 'GET /pages/projects/aura-up': () => ok(project(false)) })
    const r = await setupPrivate({ ...base, apply: true, fetch: api.fetch })
    expect(r.ok).toBe(true)
    expect(r.lines.join('\n')).toContain('ok  production and previews fail closed')
    expect(api.seen.every((q) => q.method === 'GET')).toBe(true)
  })
})

describe('friends-only deploy: configuration and secrets', () => {
  it('writes bindings and non-secret settings only; the invite list goes to secrets', () => {
    const toml = wranglerToml({ project: 'aura-up', appUrl: APP_URL, clientId: CLIENT, d1Id: D1_ID, env: { AI_PER_DAY: '8', AI_PER_DAY_TOTAL: 'lots', SESSION_DAYS: '14', BETA_EMAILS: 'friend@example.com', AI_API_KEY: 'k' } })
    expect(toml).toContain('PUBLIC_GOOGLE_SIGNIN = "false"')
    expect(wranglerToml({project:"aura-up",appUrl:APP_URL,clientId:CLIENT,d1Id:D1_ID,env:{PUBLIC_GOOGLE_SIGNIN:"true"}})).toContain('PUBLIC_GOOGLE_SIGNIN = "true"')
    expect(toml).toContain('[ai]\nbinding = "AI"')
    expect(toml).toContain(`database_id = "${D1_ID}"`)
    expect(toml).toContain('APP_ORIGIN = "https://aura-up.pages.dev"')
    expect(toml).toContain(`GOOGLE_CLIENT_ID = "${CLIENT}"`)
    expect(toml).toContain('SESSION_DAYS = "14"')
    expect(toml).toContain('AI_PROVIDER = "workers-ai"')
    expect(toml).toContain('AI_GATEWAY_ID = "default"')
    expect(toml).toContain('AI_PER_DAY = "8"')
    expect(toml).not.toContain('AI_PER_DAY_TOTAL')
    expect(toml).not.toMatch(/@|AI_API_KEY|BETA_EMAILS|ACCESS_/)
    expect(() => wranglerToml({ project: 'aura-up', appUrl: APP_URL, clientId: '', d1Id: D1_ID })).toThrow(/Google client ID/)
    expect(secrets({ BETA_EMAILS: 'Friend@example.com', OWNER_EMAILS: 'me@example.com' })).toEqual({ BETA_EMAILS: 'friend@example.com,me@example.com', OWNER_EMAILS: 'me@example.com' })
  })

  it('routes every request through the functions, so the gate sees every file', () => {
    expect(ROUTES).toEqual({ version: 1, include: ['/*'], exclude: [] })
  })
})

describe('friends-only deploy: the protection gate', () => {
  const closed = { 'cache-control': 'no-store' }
  const signIn = () => new Response('<div id="gsi" data-aura-signin="google"></div>', { status: 401, headers: closed })
  const priv = () => new Response('<p>This address is private.</p>', { status: 401, headers: closed })
  const bare = () => new Response('Sign in required', { status: 401, headers: closed })
  const apiOut = () => new Response('{"error":"signed_out"}', { status: 401, headers: { ...closed, 'content-type': 'application/json' } })
  const respond = (map: Record<string, () => Response>) => (async (url: string) => (map[url] ?? (() => new Response('<html>app</html>', { status: 200 })))()) as typeof fetch
  const urls = ['https://aura-up.pages.dev/', 'https://aura-up.pages.dev/assets/index-abc.js', 'https://aura-up.pages.dev/api/me', 'https://1a2b3c4d.aura-up.pages.dev/']
  const good = { [urls[0]]: signIn, [urls[1]]: bare, [urls[2]]: apiOut, [urls[3]]: priv }

  it('passes only when every address asks to sign in and shows nothing else', async () => {
    const r = await checkProtected({ urls, fetch: respond(good) })
    expect(r.ok).toBe(true)
    expect(r.lines).toEqual([
      'ok  https://aura-up.pages.dev/ shows the Google sign-in page',
      'ok  https://aura-up.pages.dev/assets/index-abc.js refuses without a session',
      'ok  https://aura-up.pages.dev/api/me refuses without a session',
      'ok  https://1a2b3c4d.aura-up.pages.dev/ is locked (only the app\'s own address can sign in)',
    ])
  })

  it.each([
    ['the app itself', () => new Response('<html>app</html>', { status: 200 })],
    ['a redirect', () => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example/' } })],
    ['a "not set up" page', () => new Response('This site isn’t set up yet.', { status: 503, headers: closed })],
    ['a sign-in page a shared cache may keep', () => new Response('<div data-aura-signin="google"></div>', { status: 401 })],
    ['an unrelated 401', () => new Response('nope', { status: 401, headers: closed })],
  ])('fails on %s', async (_name, answer) => {
    for (const u of urls) {
      const r = await checkProtected({ urls, fetch: respond({ ...good, [u]: answer }) })
      expect(r.ok, u).toBe(false)
      expect(r.lines.join('\n')).toContain(`::error::${u} is NOT protected`)
    }
  })

  it('fails when an address cannot be reached', async () => {
    const r = await checkProtected({ urls: [urls[0]], fetch: (async () => { throw new Error('offline') }) as typeof fetch })
    expect(r.ok).toBe(false)
  })
})

describe('friends-only deploy: rollback', () => {
  const deployments = [
    { id: 'd3', environment: 'production', created_on: '2026-12-21T10:00:00Z', latest_stage: { name: 'deploy', status: 'success' } },
    { id: 'd2', environment: 'production', created_on: '2026-12-20T10:00:00Z', latest_stage: { name: 'deploy', status: 'failure' } },
    { id: 'd1', environment: 'production', created_on: '2026-12-19T10:00:00Z', latest_stage: { name: 'deploy', status: 'success' } },
  ]
  const routes = {
    'GET /pages/projects/aura-up': () => ok({ name: 'aura-up', canonical_deployment: { id: 'd3' } }),
    'GET /pages/projects/aura-up/deployments': () => ok(deployments),
  }

  it('goes back to the newest earlier deployment that succeeded, and only plans it on a dry run', async () => {
    const api = fakeApi({ ...routes, 'POST /pages/projects/aura-up/deployments/d1/rollback': () => ok({ id: 'd1' }) })
    const plan = await rollbackPrivate({ token: TOKEN, accountId: ACCOUNT, project: 'aura-up', apply: false, fetch: api.fetch })
    expect(plan.lines[0]).toContain('Dry run: would roll back from d3 to d1')
    expect(api.seen.some((q) => q.method === 'POST')).toBe(false)
    const done = await rollbackPrivate({ token: TOKEN, accountId: ACCOUNT, project: 'aura-up', apply: true, fetch: api.fetch })
    expect(done.ok).toBe(true)
    expect(api.seen.at(-1)).toMatchObject({ method: 'POST', path: '/pages/projects/aura-up/deployments/d1/rollback' })
  })

  it('refuses when there is nothing earlier to go back to', async () => {
    const api = fakeApi({ ...routes, 'GET /pages/projects/aura-up/deployments': () => ok([deployments[0]]) })
    expect((await rollbackPrivate({ token: TOKEN, accountId: ACCOUNT, project: 'aura-up', apply: true, fetch: api.fetch })).ok).toBe(false)
  })
})

describe('friends-only deploy: live evidence from Cloudflare\'s own AI Gateway log', () => {
  const NOW = Date.parse('2026-12-21T12:00:00Z')
  const log = (over: Record<string, unknown>) => ({
    id: '01941f2a-0000-7000-8000-00000000abcd', created_at: '2026-12-21T11:00:00Z', provider: 'workers-ai', model: DEFAULT_MODEL,
    path: DEFAULT_MODEL, duration: 2100, success: true, cached: false, status_code: 200, tokens_in: 3400, tokens_out: 310, ...over,
  })
  const withLogs = (logs: unknown[]) => fakeApi({ 'GET /ai-gateway/gateways/default/logs': () => ok(logs) })

  it('expects the model the gateway calls by default', () => expect(DEFAULT_MODEL).toBe(GATEWAY_MODEL))

  it('is LIVE_VERIFIED only for a successful, uncached Workers AI call with the configured model', async () => {
    const api = withLogs([log({})])
    const r = await liveEvidence({ token: TOKEN, accountId: ACCOUNT, now: NOW, fetch: api.fetch })
    expect(r.verified).toBe(true)
    expect(r.lines.join('\n')).toContain('LIVE_VERIFIED')
    // Metadata only, from the last 24 hours: prompts and answers are never requested.
    expect(api.seen).toHaveLength(1)
    expect(api.seen[0].path).toContain('start_date=2026-12-20T12%3A00%3A00.000Z')
    expect(api.seen.some((q) => /\/(request|response)$/.test(q.path.split('?')[0]))).toBe(false)
  })

  it.each([
    ['a failed call', { success: false, status_code: 500 }],
    ['a cached answer', { cached: true }],
    ['another model', { model: '@cf/meta/llama-3.1-8b-instruct' }],
    ['another provider', { provider: 'openai' }],
    ['no output tokens', { tokens_out: 0 }],
  ])('is not verified by %s', async (_name, over) => {
    const r = await liveEvidence({ token: TOKEN, accountId: ACCOUNT, now: NOW, fetch: withLogs([log(over)]).fetch })
    expect(r.verified).toBe(false)
    expect(r.lines.at(-1)).toMatch(/^NOT VERIFIED/)
  })

  it('matches the "ref …" an answer shows in the app when one is given', async () => {
    const api = withLogs([log({})])
    expect((await liveEvidence({ token: TOKEN, accountId: ACCOUNT, now: NOW, ref: '0000abcd', fetch: api.fetch })).verified).toBe(true)
    expect((await liveEvidence({ token: TOKEN, accountId: ACCOUNT, now: NOW, ref: '0000ffff', fetch: api.fetch })).verified).toBe(false)
    expect((await liveEvidence({ token: TOKEN, accountId: ACCOUNT, now: NOW, ref: 'x y', fetch: api.fetch })).ok).toBe(false)
  })

  it('names the permission to add when the token cannot read the logs', async () => {
    const api = fakeApi({ 'GET /ai-gateway/gateways/default/logs': () => denied })
    const r = await liveEvidence({ token: TOKEN, accountId: ACCOUNT, now: NOW, fetch: api.fetch })
    expect(r.ok).toBe(false)
    expect(r.lines[0]).toContain('AI Gateway · Read')
  })
})

it('requires the open Google screen on the primary URL for a public registration release', async () => {
  const probe = (label: string) => checkProtected({
    urls: [APP_URL], publicGoogle: true,
    fetch: async () => new Response('<p data-aura-signin="google">' + label + '</p>', {status:401, headers:{'cache-control':'no-store'}}),
  })
  expect((await probe('invited friends')).ok).toBe(false)
  expect((await probe('Sign in with Google to start your own fitness journal.')).ok).toBe(true)
})
