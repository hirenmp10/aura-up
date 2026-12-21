import { existsSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ORIGIN = 'https://app.test'
const source = readFileSync(new URL('../src/sw.js', import.meta.url), 'utf8')

/** Runs the real service worker against in-memory caches and a controllable network. */
function worker(version = 'v1', stores = new Map<string, Map<string, Response>>()) {
  const handlers: Record<string, (e: any) => void> = {}
  const net = { online: true, hang: false, requested: [] as string[] }
  const path = (r: string | Request) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).pathname
  const open = async (name: string) => {
    const map = stores.get(name) ?? stores.set(name, new Map()).get(name)!
    return {
      addAll: async (reqs: { url: string }[]) => reqs.forEach((r) => map.set(path(r.url), new Response(`cached ${path(r.url)}`))),
      match: async (r: string | Request) => map.get(path(r))?.clone(),
      put: async (r: string, res: Response) => void map.set(path(r), res),
    }
  }
  const caches = {
    open,
    keys: async () => [...stores.keys()],
    delete: async (n: string) => stores.delete(n),
    match: async (r: string, o: { cacheName: string }) => (await open(o.cacheName)).match(r),
  }
  const self = {
    location: { origin: ORIGIN },
    clients: { claim: async () => {} },
    skipWaiting: () => { skipped = true },
    addEventListener: (type: string, fn: (e: any) => void) => { handlers[type] = fn },
  }
  let skipped = false
  const fetch = async (r: Request) => {
    if (!net.online) throw new TypeError('offline')
    net.requested.push(path(r))
    if (net.hang) return new Promise<Response>(() => {})
    return new Response(`network ${path(r)}`)
  }
  class FakeRequest {
    url: string
    constructor(url: string) { this.url = ORIGIN + url }
  }
  const code = source.replace("'__VERSION__'", `'${version}'`).replace('const SHELL = __SHELL__', "const SHELL = ['/index.html', '/assets/index-abc.js']")
  new Function('self', 'caches', 'fetch', 'Request', code)(self, caches, fetch, FakeRequest)

  const run = async (type: 'install' | 'activate') => {
    let done: Promise<unknown> = Promise.resolve()
    handlers[type]({ waitUntil: (p: Promise<unknown>) => { done = p } })
    await done
  }
  /** Returns the response body, or null if the worker left the request alone. */
  const get = async (url: string, init: { method?: string; mode?: string; headers?: Record<string, string> } = {}) => {
    let answer: Promise<Response> | null = null
    const request = { url: new URL(url, ORIGIN).href, method: init.method ?? 'GET', mode: init.mode ?? 'cors', headers: new Headers(init.headers) }
    handlers.fetch({ request, respondWith: (p: Promise<Response>) => { answer = p } })
    return answer ? (await (answer as Promise<Response>)).text() : null
  }
  return { run, get, net, stores, message: (data: string) => handlers.message({ data }), skipped: () => skipped }
}

describe('service worker', () => {
  let sw: ReturnType<typeof worker>
  beforeEach(async () => {
    sw = worker()
    await sw.run('install')
    await sw.run('activate')
  })

  it('opens any page offline from the cached shell', async () => {
    sw.net.online = false
    expect(await sw.get('/nutrition', { mode: 'navigate' })).toBe('cached /index.html')
    expect(await sw.get('/assets/index-abc.js')).toBe('cached /assets/index-abc.js')
  })

  describe('on a connection that barely works', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    it('shows the cached app after a few seconds instead of waiting for the network', async () => {
      sw.net.hang = true
      let body: string | null | undefined
      sw.get('/workout', { mode: 'navigate' }).then((b) => { body = b })
      await vi.advanceTimersByTimeAsync(3000)
      expect(body).toBeUndefined()
      await vi.advanceTimersByTimeAsync(1500)
      expect(body).toBe('cached /index.html')
    })

    it('still prefers the live page when it arrives in time', async () => {
      const page = sw.get('/workout', { mode: 'navigate' })
      await vi.advanceTimersByTimeAsync(0)
      expect(await page).toBe('network /workout')
    })
  })

  it('never touches database, auth or AI traffic', async () => {
    for (const url of ['https://project.supabase.co/rest/v1/profiles', 'https://project.supabase.co/auth/v1/user', 'https://project.supabase.co/functions/v1/coach']) {
      expect(await sw.get(url)).toBeNull()
    }
    expect(await sw.get('/assets/index-abc.js', { headers: { authorization: 'Bearer x' } })).toBeNull()
    expect(await sw.get('/assets/index-abc.js', { method: 'POST' })).toBeNull()
    expect(await sw.get('/api/me')).toBeNull()
  })

  it('stores nothing but build files and the camera model', async () => {
    await sw.get('/auth/reset?code=secret', { mode: 'navigate' })
    await sw.get('/models/pose_landmarker_lite.task')
    const cached = [...sw.stores.values()].flatMap((m) => [...m.keys()])
    expect(cached.sort()).toEqual(['/assets/index-abc.js', '/index.html', '/models/pose_landmarker_lite.task'])
    sw.net.online = false
    expect(await sw.get('/models/pose_landmarker_lite.task')).toBe('network /models/pose_landmarker_lite.task')
  })

  it('removes old versions, and only its own caches', async () => {
    sw.stores.set('someone-else', new Map())
    const next = worker('v2', sw.stores)
    await next.run('install')
    await next.run('activate')
    expect([...sw.stores.keys()].sort()).toEqual(['fitnessapp-shell-v2', 'someone-else'])
  })

  it('waits to be asked before replacing the running version', () => {
    expect(sw.skipped()).toBe(false)
    sw.message('update')
    expect(sw.skipped()).toBe(true)
  })
})

describe('installability', () => {
  it('has a manifest whose icons exist', () => {
    const manifest = JSON.parse(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'))
    expect(manifest).toMatchObject({ display: 'standalone', start_url: '/' })
    expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']))
    for (const icon of manifest.icons) expect(existsSync(new URL(`../public${icon.src}`, import.meta.url))).toBe(true)
  })
})
