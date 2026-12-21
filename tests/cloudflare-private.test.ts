/**
 * scripts/hosted/cloudflare-private.mjs against a fake Cloudflare API: what the friends-only deploy reads, what it
 * creates, the protection gate and rollback. Request and answer shapes follow Cloudflare's published OpenAPI schema
 * (github.com/cloudflare/api-schemas). No request leaves the machine.
 */
import { describe, expect, it } from 'vitest'
import { appBody, checkPrivate, checkProtected, coversHost, DEFAULT_MODEL, emailsFrom, liveEvidence, rollbackPrivate, secrets, setupPrivate, wranglerToml } from '../scripts/hosted/cloudflare-private.mjs'
import { DEFAULT_MODEL as GATEWAY_MODEL } from '../cloudflare/coach/workers-ai.ts'

const ACCOUNT = 'a'.repeat(32)
const TOKEN = 'test-token-not-real'
const APP_URL = 'https://aura-up.pages.dev'
const AUD = 'f'.repeat(64)
const D1_ID = '11111111-2222-4333-8444-555555555555'

type Req = { method: string; path: string; body?: Record<string, unknown> }
const ok = (result: unknown) => ({ status: 200, body: { success: true, errors: [], result } })
const denied = { status: 403, body: { success: false, errors: [{ code: 10000, message: 'Authentication error' }] } }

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

const base = { token: TOKEN, accountId: ACCOUNT, appUrl: APP_URL, beta: 'Friend@Example.com, other@example.com', owners: 'me@example.com' }
const ready = {
  'GET /access/organizations': () => ok({ auth_domain: 'aura-team.cloudflareaccess.com' }),
  'GET /access/identity_providers': () => ok([{ id: 'otp-1', type: 'onetimepin' }]),
  'GET /access/apps': () => ok([]),
  'GET /d1/database': () => ok([]),
}

describe('friends-only deploy: reading what exists', () => {
  it('normalises the invite list', () => {
    expect(emailsFrom(' A@x.co;b@y.org ', 'a@x.co', 'not-an-email')).toEqual(['a@x.co', 'b@y.org'])
  })

  it('stops with a plain instruction when Zero Trust isn\'t set up or the token lacks a permission', async () => {
    let api = fakeApi({ ...ready, 'GET /access/organizations': () => ({ status: 404, body: { success: false, errors: [{ code: 12130, message: 'access.api.error.not_found' }] } }) })
    let r = await checkPrivate({ ...base, fetch: api.fetch })
    expect(r.ok).toBe(false)
    expect(r.lines.join('\n')).toMatch(/Zero Trust isn't set up.*Free plan.*payment details/)

    // What Cloudflare really answers before onboarding (seen on the user's account): 403 with code 9999.
    api = fakeApi({ ...ready, 'GET /access/organizations': () => ({ status: 403, body: { success: false, errors: [{ code: 9999, message: 'access.api.error.not_enabled: Access is not enabled' }] } }) })
    r = await checkPrivate({ ...base, fetch: api.fetch })
    expect(r.ok).toBe(false)
    expect(r.lines.join('\n')).toMatch(/Zero Trust isn't set up.*Free plan/)
    expect(r.lines.join('\n')).not.toContain('token can\'t read Cloudflare Access')

    api = fakeApi({ ...ready, 'GET /access/organizations': () => denied })
    r = await checkPrivate({ ...base, fetch: api.fetch })
    expect(r.lines.join('\n')).toContain('Access: Organizations, Identity Providers, and Groups · Edit')

    api = fakeApi({ ...ready, 'GET /d1/database': () => denied })
    r = await checkPrivate({ ...base, fetch: api.fetch })
    expect(r.lines.join('\n')).toContain('"D1 · Edit"')
    // Cloudflare's own reason is shown, so a missing permission can be told apart from other refusals.
    expect(r.lines.join('\n')).toContain('(Cloudflare said: HTTP 403, code 10000 "Authentication error")')
    expect(r.lines.join('\n')).not.toContain(TOKEN)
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

  it('needs the invite list and a pages.dev address, and never prints an email', async () => {
    const api = fakeApi(ready)
    const empty = await checkPrivate({ ...base, beta: '', owners: '', fetch: api.fetch })
    expect(empty.ok).toBe(false)
    expect(empty.lines.join()).toContain('BETA_EMAILS is empty')
    // The account is still checked, so one dry run lists everything that is missing.
    expect(empty.lines.join('\n')).toContain('Zero Trust team: https://aura-team.cloudflareaccess.com')
    expect(empty.lines.join('\n')).toContain('will create the D1 database')
    expect((await checkPrivate({ ...base, appUrl: 'https://example.com', fetch: api.fetch })).ok).toBe(false)
    const r = await checkPrivate({ ...base, fetch: api.fetch })
    expect(r.ok).toBe(true)
    expect(r.lines.join('\n')).not.toMatch(/@/)
    expect(r.lines.join('\n')).toContain('3 invited email(s), 1 owner(s)')
  })

  it('lists what a setup run would create, and changes nothing', async () => {
    const api = fakeApi(ready)
    const r = await setupPrivate({ ...base, apply: false, fetch: api.fetch })
    expect(r.ok).toBe(true)
    expect(r.lines.join('\n')).toMatch(/will create the Access application for aura-up\.pages\.dev and its previews/)
    expect(r.lines.join('\n')).toMatch(/will create the D1 database aura-up-coach/)
    expect(api.seen.every((q) => q.method === 'GET')).toBe(true)
  })
})

describe('friends-only deploy: setting up', () => {
  it('switches on email codes, protects the site and its previews for the invited emails only, and creates D1', async () => {
    const created: Req[] = []
    const api = fakeApi({
      ...ready,
      'GET /access/identity_providers': () => ok([]),
      'POST /access/identity_providers': (r) => { created.push(r); return ok({ id: 'otp-new', type: 'onetimepin' }) },
      'POST /access/apps': (r) => { created.push(r); return ok({ id: 'app-1', aud: AUD, ...r.body }) },
      'POST /d1/database': (r) => { created.push(r); return ok({ uuid: D1_ID, name: 'aura-up-coach' }) },
    })
    const r = await setupPrivate({ ...base, apply: true, fetch: api.fetch })
    expect(r.ok).toBe(true)
    expect(r.outputs).toEqual({ team_domain: 'https://aura-team.cloudflareaccess.com', aud: AUD, d1_id: D1_ID })
    expect(created[0].body).toEqual({ name: 'Email code', type: 'onetimepin', config: {} })
    const app = created[1].body!
    expect(app).toMatchObject({
      type: 'self_hosted', domain: 'aura-up.pages.dev', allowed_idps: ['otp-new'], auto_redirect_to_identity: true,
      destinations: [{ type: 'public', uri: 'aura-up.pages.dev' }, { type: 'public', uri: '*.aura-up.pages.dev' }],
    })
    expect(app.policies).toEqual([{ name: 'Invited friends', decision: 'allow', precedence: 1, include: [
      { email: { email: 'friend@example.com' } }, { email: { email: 'me@example.com' } }, { email: { email: 'other@example.com' } },
    ] }])
    expect(created[2].body).toEqual({ name: 'aura-up-coach' })
  })

  it('updates its own application in place when the invite list changes, keeping the policy id', async () => {
    const existing = { id: 'app-1', name: 'Aura-Up (friends only)', type: 'self_hosted', aud: AUD, domain: 'aura-up.pages.dev',
      destinations: [{ type: 'public', uri: 'aura-up.pages.dev' }, { type: 'public', uri: '*.aura-up.pages.dev' }],
      policies: [{ id: 'pol-1', decision: 'allow', include: [{ email: { email: 'friend@example.com' } }] }] }
    let put: Req | undefined
    const api = fakeApi({ ...ready, 'GET /access/apps': () => ok([existing]), 'GET /d1/database': () => ok([{ uuid: D1_ID, name: 'aura-up-coach' }]),
      'PUT /access/apps/app-1': (r) => { put = r; return ok({ ...existing, ...r.body }) } })
    const dry = await checkPrivate({ ...base, fetch: api.fetch })
    expect(dry.lines.join('\n')).toContain('will update its invite list')
    expect(dry.lines.join('\n')).not.toContain('will make it protect')
    const r = await setupPrivate({ ...base, apply: true, fetch: api.fetch })
    expect(r.ok).toBe(true)
    expect((put!.body!.policies as { id: string }[])[0].id).toBe('pol-1')
    expect(api.seen.filter((q) => q.method === 'POST')).toEqual([])
  })

  it('knows when an application covers a host and its previews', () => {
    expect(coversHost({ destinations: [{ type: 'public', uri: 'aura-up.pages.dev/*' }] }, 'aura-up.pages.dev')).toEqual({ root: true, previews: false })
    expect(coversHost({ domain: 'aura-up.pages.dev', self_hosted_domains: ['*.aura-up.pages.dev'] }, 'aura-up.pages.dev')).toEqual({ root: true, previews: true })
    expect(appBody({ host: 'h.pages.dev', otpId: 'o', emails: [] }).session_duration).toBe('168h')
  })
})

describe('friends-only deploy: configuration and secrets', () => {
  it('writes bindings and non-secret settings only; the invite list goes to secrets', () => {
    const toml = wranglerToml({ project: 'aura-up', appUrl: APP_URL, teamDomain: 'https://aura-team.cloudflareaccess.com', aud: AUD, d1Id: D1_ID, env: { AI_PER_DAY: '8', AI_PER_DAY_TOTAL: 'lots', BETA_EMAILS: 'friend@example.com', AI_API_KEY: 'k' } })
    expect(toml).toContain('[ai]\nbinding = "AI"')
    expect(toml).toContain(`database_id = "${D1_ID}"`)
    expect(toml).toContain('APP_ORIGIN = "https://aura-up.pages.dev"')
    expect(toml).toContain('AI_PROVIDER = "workers-ai"')
    expect(toml).toContain('AI_GATEWAY_ID = "default"')
    expect(toml).toContain('AI_PER_DAY = "8"')
    expect(toml).not.toContain('AI_PER_DAY_TOTAL')
    expect(toml).not.toMatch(/@|AI_API_KEY|BETA_EMAILS/)
    expect(() => wranglerToml({ project: 'aura-up', appUrl: APP_URL, teamDomain: 'https://aura-team.cloudflareaccess.com', aud: '', d1Id: D1_ID })).toThrow(/audience/)
    expect(secrets({ BETA_EMAILS: 'Friend@example.com', OWNER_EMAILS: 'me@example.com' })).toEqual({ BETA_EMAILS: 'friend@example.com,me@example.com', OWNER_EMAILS: 'me@example.com' })
  })
})

describe('friends-only deploy: the protection gate', () => {
  const team = 'https://aura-team.cloudflareaccess.com'
  const respond = (map: Record<string, Response>) => (async (url: string) => map[url] ?? new Response('page', { status: 200 })) as typeof fetch
  const to = (location: string) => new Response(null, { status: 302, headers: { location } })

  it('passes only when every address sends visitors to this team\'s login', async () => {
    const urls = ['https://aura-up.pages.dev/', 'https://check.aura-up.pages.dev/', 'https://aura-up.pages.dev/api/me']
    const all = Object.fromEntries(urls.map((u) => [u, to(`${team}/cdn-cgi/access/login/aura-up.pages.dev?redirect_url=%2F`)]))
    expect((await checkProtected({ urls, teamDomain: team, fetch: respond(all) })).ok).toBe(true)
    const r = await checkProtected({ urls, teamDomain: team, fetch: respond({ ...all, [urls[1]]: new Response('<html>app</html>', { status: 200 }) }) })
    expect(r.ok).toBe(false)
    expect(r.lines.join('\n')).toContain('https://check.aura-up.pages.dev/ is NOT protected: answered 200')
    const elsewhere = await checkProtected({ urls: [urls[0]], teamDomain: team, fetch: respond({ [urls[0]]: to('https://evil.example/login') }) })
    expect(elsewhere.ok).toBe(false)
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
