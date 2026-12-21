/**
 * The site-wide gate (cloudflare/functions/_middleware.ts → cloudflare/coach/gate.ts): every page, built file and
 * preview needs a valid session, the sign-in page is locked down, and anything missing keeps the site closed.
 * Runs against the node:sqlite D1 stand-in; no Cloudflare or Google service is called.
 */
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readAuth, sessionStore } from '../cloudflare/coach/auth'
import { PUBLIC_ICONS, gate } from '../cloudflare/coach/gate'
import type { GatewayEnv } from '../cloudflare/coach/types'
import { d1 } from './d1-stand-in'

const CLIENT = '123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com'
const APP = 'https://aura-up.pages.dev'
const NOW = Date.parse('2026-12-21T12:00:00Z')
const HTML = { accept: 'text/html,application/xhtml+xml', 'sec-fetch-dest': 'document' }

function setup(over: Record<string, unknown> = {}) {
  const db = d1()
  const env = { DB: db, GOOGLE_CLIENT_ID: CLIENT, BETA_EMAILS: 'friend@example.com', OWNER_EMAILS: 'boss@example.com', APP_ORIGIN: APP, ...over } as GatewayEnv
  let now = NOW
  const clock = () => now
  let served = 0
  const next = async () => {
    served++
    return new Response('<!doctype html><title>Aura-Up app</title>', { headers: { 'content-type': 'text/html', 'cache-control': 'public, max-age=31536000, immutable' } })
  }
  const get = (url: string, headers: Record<string, string> = {}) => gate(new Request(url, { headers }), env, next, { clock })
  const sessionFor = async (email: string) => {
    const auth = readAuth({ GOOGLE_CLIENT_ID: CLIENT, BETA_EMAILS: 'friend@example.com', OWNER_EMAILS: 'boss@example.com' })!
    const { token } = await sessionStore(db, clock).create(`g-${email}`, email, auth)
    return `__Host-aura_session=${token}`
  }
  return { db, env, get, sessionFor, served: () => served, advance: (ms: number) => { now += ms } }
}

describe('cloudflare gate: nothing private without a session', () => {
  it('serves the sign-in page, not the app, to a signed-out visitor', async () => {
    const t = setup()
    for (const path of ['/', '/index.html', '/coach', '/settings?tab=account']) {
      const res = await t.get(`${APP}${path}`, HTML)
      expect(res.status, path).toBe(401)
      const html = await res.text()
      expect(html).toContain('data-aura-signin="google"')
      expect(html).not.toContain('Aura-Up app')
      expect(res.headers.get('cache-control')).toBe('no-store')
    }
    expect(t.served()).toBe(0)
  })

  it('refuses built files, media, the manifest and the service worker with a bare 401', async () => {
    const t = setup()
    for (const path of ['/assets/index-abc123.js', '/assets/app.css', '/sw.js', '/manifest.webmanifest', '/media/squat.webp', '/_headers']) {
      const res = await t.get(`${APP}${path}`)
      expect(res.status, path).toBe(401)
      expect(await res.text()).toBe('Sign in required')
      expect(res.headers.get('cache-control')).toBe('no-store')
    }
    expect(t.served()).toBe(0)
  })

  it('serves only the four logo images without a session, so the phone can install the app', async () => {
    const png = (body = 'PNG') => new Response(body, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' } })
    const env = setup().env
    for (const path of PUBLIC_ICONS) {
      const res = await gate(new Request(`${APP}${path}`), env, async () => png())
      expect(res.status, path).toBe(200)
      expect(res.headers.get('cache-control')).toBe('public, max-age=86400')
      expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    }
    // Pages answers an unknown path with index.html: that is never passed through as a logo.
    const fallback = await gate(new Request(`${APP}/icons/icon-192.png`), env, async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }))
    expect(fallback.status).toBe(404)
    expect(await fallback.text()).toBe('Not found')
    // Any other method, any other file in the folder, and the manifest still need a session.
    let served = 0
    const next = async () => { served++; return png() }
    expect((await gate(new Request(`${APP}/icons/icon-192.png`, { method: 'POST' }), env, next)).status).toBe(401)
    for (const path of ['/icons/aura-up.svg', '/icons/', '/icons/icon-192.png.map', '/manifest.webmanifest', '/ICONS/icon-192.png']) {
      expect((await gate(new Request(`${APP}${path}`), env, next)).status, path).toBe(401)
    }
    expect(served).toBe(0)
  })

  it('keeps preview and other addresses locked: they cannot sign in', async () => {
    const t = setup()
    for (const url of ['https://3f2a9c1e.aura-up.pages.dev/', 'https://sprint-10.aura-up.pages.dev/coach']) {
      const res = await t.get(url, HTML)
      expect(res.status).toBe(401)
      const html = await res.text()
      expect(html).toContain('This address is private')
      expect(html).not.toContain('data-aura-signin')
      expect(res.headers.get('set-cookie')).toBeNull()
    }
    expect(t.served()).toBe(0)
  })

  it('leaves /api/* to the gateway, which checks the session itself', async () => {
    const t = setup()
    await t.get(`${APP}/api/me`)
    expect(t.served()).toBe(1)
  })

  it('serves the app to a signed-in friend, marked private so no shared cache keeps it', async () => {
    const t = setup()
    const cookie = await t.sessionFor('friend@example.com')
    const page = await t.get(`${APP}/`, { ...HTML, cookie })
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('Aura-Up app')
    expect(page.headers.get('cache-control')).toBe('private, no-cache')
    expect(page.headers.get('vary')).toMatch(/cookie/i)
    const asset = await t.get(`${APP}/assets/index-abc123.js`, { cookie })
    expect(asset.headers.get('cache-control')).toBe('private, max-age=31536000, immutable')
  })

  it('locks the site again once a session expires, sits idle, is signed out or its invite is withdrawn', async () => {
    const t = setup()
    const cookie = await t.sessionFor('friend@example.com')
    t.advance(73 * 3_600_000) // idle longer than 72 hours
    expect((await t.get(`${APP}/`, { ...HTML, cookie })).status).toBe(401)

    const u = setup()
    const c2 = await u.sessionFor('friend@example.com')
    expect((await u.get(`${APP}/`, { ...HTML, cookie: c2 })).status).toBe(200)
    u.env.BETA_EMAILS = 'someone-else@example.com'
    expect((await u.get(`${APP}/`, { ...HTML, cookie: c2 })).status).toBe(401)
  })

  it('refuses a made-up or malformed session cookie', async () => {
    const t = setup()
    for (const cookie of ['__Host-aura_session=' + 'A'.repeat(43), '__Host-aura_session=../../etc', '__Host-aura_session=', 'aura_session=' + 'A'.repeat(43)]) {
      expect((await t.get(`${APP}/`, { ...HTML, cookie })).status, cookie).toBe(401)
    }
    expect(t.served()).toBe(0)
  })
})

describe('cloudflare gate: fails closed', () => {
  it('shows "not set up" (never the app) when the client ID, invite list, app origin or database is missing or invalid', async () => {
    for (const over of [{ GOOGLE_CLIENT_ID: undefined }, { GOOGLE_CLIENT_ID: 'evil.example.com' }, { BETA_EMAILS: undefined, OWNER_EMAILS: undefined }, { APP_ORIGIN: undefined }, { APP_ORIGIN: 'http://aura-up.pages.dev' }, { DB: undefined }]) {
      const t = setup(over)
      const page = await t.get(`${APP}/`, HTML)
      expect(page.status, JSON.stringify(over)).toBe(503)
      expect(await page.text()).toContain('set up yet')
      expect((await t.get(`${APP}/assets/x.js`)).status).toBe(503)
      expect(t.served()).toBe(0)
    }
  })

  it('stays locked when the database fails', async () => {
    const t = setup()
    const cookie = await t.sessionFor('friend@example.com')
    t.db.prepare = () => { throw new Error('D1 is down') }
    const res = await t.get(`${APP}/`, { ...HTML, cookie })
    expect(res.status).toBe(401)
    expect(t.served()).toBe(0)
  })
})

describe('cloudflare gate: the sign-in page', () => {
  it('allows only Google\'s sign-in library and its own nonce-tagged script, and sets a fresh sign-in nonce', async () => {
    const t = setup()
    const res = await t.get(`${APP}/`, HTML)
    const csp = res.headers.get('content-security-policy') ?? ''
    const nonce = csp.match(/script-src 'nonce-([A-Za-z0-9_-]+)'/)?.[1]
    expect(nonce).toBeTruthy()
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain('script-src')
    expect(csp).toContain('https://accounts.google.com/gsi/client')
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*/)
    expect(csp).toContain("frame-ancestors 'none'")
    expect(res.headers.get('cross-origin-opener-policy')).toBe('same-origin-allow-popups')
    expect(res.headers.get('x-frame-options')).toBe('DENY')
    const html = await res.text()
    // every script tag carries the nonce
    for (const tag of html.match(/<script[^>]*>/g) ?? []) expect(tag).toContain(`nonce="${nonce}"`)
    expect(html).toContain(JSON.stringify(CLIENT))
    const set = res.headers.get('set-cookie') ?? ''
    expect(set).toMatch(/^__Host-aura_nonce=[A-Za-z0-9_-]{43}; /)
    expect(set).toMatch(/Path=\//)
    expect(set).toMatch(/Secure/)
    expect(set).toMatch(/HttpOnly/)
    expect(set).toMatch(/SameSite=(Lax|Strict)/)
    expect(set).toMatch(/Max-Age=600/)
    // the nonce in the page is the one in the cookie, and a new one is made each time
    const value = set.split(';')[0].split('=')[1]
    expect(html).toContain(JSON.stringify(value))
    const again = (await t.get(`${APP}/`, HTML)).headers.get('set-cookie')!.split(';')[0]
    expect(again).not.toBe(set.split(';')[0])
  })
})

describe('cloudflare gate: wiring', () => {
  it('runs on every request through the Pages middleware', () => {
    expect(existsSync('cloudflare/functions/_middleware.ts')).toBe(true)
    expect(readFileSync('cloudflare/functions/_middleware.ts', 'utf8')).toMatch(/gate\(context\.request, context\.env, context\.next\)/)
  })
})
