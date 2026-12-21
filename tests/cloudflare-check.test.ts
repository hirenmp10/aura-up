/** The read-only Cloudflare check the deploy runs before touching Pages: no real request is made here. */
import { describe, expect, it } from 'vitest'
import { API, checkCloudflare } from '../scripts/hosted/cloudflare-check.mjs'

const ACCOUNT = '0123456789abcdef0123456789abcdef'
const TOKEN = 'test-token-value-0123456789'
const NOW = Date.parse('2026-12-21T00:00:00Z')
type Route = { status?: number; body: unknown }

/** A fake fetch answering by path; records the requests so tests can check they were all reads with the token. */
function fake(routes: Record<string, Route | Route[]>) {
  const calls: { url: string; init?: RequestInit }[] = []
  const fetch = async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const path = url.slice(API.length)
    const route = routes[path] ?? routes[path.split('?')[0]] ?? { status: 404, body: { success: false, errors: [{ code: 7003, message: 'Could not route' }] } }
    const r = Array.isArray(route) ? route.shift()! : route
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 })
  }
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls }
}
const active = { body: { success: true, result: { id: 'x', status: 'active' } } }
const projects = (list: unknown[]) => ({ body: { success: true, result: list, result_info: { total_pages: 1 } } })
const run = (routes: Record<string, Route | Route[]>, over: Partial<Parameters<typeof checkCloudflare>[0]> = {}) => {
  const f = fake(routes)
  return checkCloudflare({ token: TOKEN, accountId: ACCOUNT, project: 'aura-up', fetch: f.fetch, now: NOW, ...over }).then((r) => ({ ...r, calls: f.calls }))
}

describe('cloudflare-check', () => {
  it('passes for an active token that can read Pages, when the project does not exist yet', async () => {
    const r = await run({ '/user/tokens/verify': active, [`/accounts/${ACCOUNT}/pages/projects`]: projects([{ name: 'other', subdomain: 'other.pages.dev' }]) })
    expect(r.ok).toBe(true)
    expect(r.outputs).toEqual({ exists: 'false', app_url: '', production_branch: '' })
    // Only GET requests, the token only in the Authorization header, never in a URL or the printed lines.
    for (const c of r.calls) {
      expect(c.init?.method ?? 'GET').toBe('GET')
      expect(c.url).not.toContain(TOKEN)
      expect((c.init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`)
    }
    expect(r.lines.join('\n')).not.toContain(TOKEN)
  })
  it('reports the address Cloudflare gave an existing project, including a suffix', async () => {
    const r = await run({ '/user/tokens/verify': active, [`/accounts/${ACCOUNT}/pages/projects`]: projects([{ name: 'aura-up', subdomain: 'aura-up-4kx.pages.dev', production_branch: 'main' }]) })
    expect(r.outputs).toEqual({ exists: 'true', app_url: 'https://aura-up-4kx.pages.dev', production_branch: 'main' })
  })
  it('accepts an account-owned token', async () => {
    const r = await run({
      '/user/tokens/verify': { status: 401, body: { success: false, errors: [{ code: 1000, message: 'Invalid API Token' }] } },
      [`/accounts/${ACCOUNT}/tokens/verify`]: active,
      [`/accounts/${ACCOUNT}/pages/projects`]: projects([]),
    })
    expect(r.ok).toBe(true)
    expect(r.lines[0]).toContain('account token')
  })
  it('fails on a refused, inactive or expired token', async () => {
    const refused = { status: 401, body: { success: false, errors: [{ code: 1000, message: 'Invalid API Token' }] } }
    expect((await run({ '/user/tokens/verify': refused, [`/accounts/${ACCOUNT}/tokens/verify`]: refused })).lines.at(-1)).toMatch(/refused by Cloudflare \(1000: Invalid API Token\)/)
    expect((await run({ '/user/tokens/verify': { body: { success: true, result: { status: 'disabled' } } } })).lines.at(-1)).toMatch(/is disabled/)
    expect((await run({ '/user/tokens/verify': { body: { success: true, result: { status: 'active', expires_on: '2026-12-01T00:00:00Z' } } } })).lines.at(-1)).toMatch(/expired/)
  })
  it('warns when the token expires within two weeks', async () => {
    const r = await run({ '/user/tokens/verify': { body: { success: true, result: { status: 'active', expires_on: '2026-12-25T00:00:00Z' } } }, [`/accounts/${ACCOUNT}/pages/projects`]: projects([]) })
    expect(r.ok).toBe(true)
    expect(r.lines.some((l) => l.startsWith('::warning::') && l.includes('expires in 4 day'))).toBe(true)
  })
  it('fails when the token cannot read Pages in that account (missing permission or wrong account ID)', async () => {
    const r = await run({ '/user/tokens/verify': active, [`/accounts/${ACCOUNT}/pages/projects`]: { status: 403, body: { success: false, errors: [{ code: 10000, message: 'Authentication error' }] } } })
    expect(r.ok).toBe(false)
    expect(r.lines.at(-1)).toMatch(/can't read Cloudflare Pages.*HTTP 403.*Cloudflare Pages · Edit/)
  })
  it('refuses a project whose production branch is not main, since the deploy would only make a preview', async () => {
    const r = await run({ '/user/tokens/verify': active, [`/accounts/${ACCOUNT}/pages/projects`]: projects([{ name: 'aura-up', subdomain: 'aura-up.pages.dev', production_branch: 'production' }]) })
    expect(r.ok).toBe(false)
    expect(r.lines.at(-1)).toMatch(/production branch "production"/)
  })
  it('finds the project on a later page', async () => {
    const page1 = { body: { success: true, result: Array.from({ length: 10 }, (_, i) => ({ name: `p${i}` })), result_info: { total_pages: 2 } } }
    const page2 = { body: { success: true, result: [{ name: 'aura-up', subdomain: 'aura-up.pages.dev', production_branch: 'main' }], result_info: { total_pages: 2 } } }
    const r = await run({ '/user/tokens/verify': active, [`/accounts/${ACCOUNT}/pages/projects`]: [page1, page2] })
    expect(r.outputs.exists).toBe('true')
    expect(r.calls.map((c) => c.url)).toContain(`${API}/accounts/${ACCOUNT}/pages/projects?page=2&per_page=10`)
  })
  it('checks the settings before any request', async () => {
    for (const [over, message] of [
      [{ token: '' }, /CLOUDFLARE_API_TOKEN is empty/],
      [{ token: 'abc def' }, /space or line break/],
      [{ accountId: 'not-an-id' }, /32-character account ID/],
      [{ project: 'Aura Up' }, /lowercase/],
    ] as const) {
      const r = await run({}, over)
      expect(r.ok).toBe(false)
      expect(r.lines.at(-1)).toMatch(message)
      expect(r.calls).toHaveLength(0)
    }
  })
  it('says so when the API cannot be reached', async () => {
    const r = await checkCloudflare({ token: TOKEN, accountId: ACCOUNT, project: 'aura-up', now: NOW, fetch: (async () => { throw new Error('ENOTFOUND') }) as never })
    expect(r.ok).toBe(false)
    expect(r.lines.at(-1)).toMatch(/could not be reached \(network: ENOTFOUND\)/)
  })
})
