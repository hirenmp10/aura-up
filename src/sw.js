/*
 * Service worker. The build fills in VERSION and SHELL (see vite.config.ts).
 *
 * It caches only the app's own static files. It never caches anything from another
 * origin (so no database, auth or AI responses), anything sent with credentials,
 * or anything that isn't a build file. Personal data lives in the app's own storage.
 */
const VERSION = '__VERSION__'
const SHELL = __SHELL__
const SHELL_CACHE = `fitnessapp-shell-${VERSION}`
/** Large camera files, fetched only when Live Trainer is first used. */
const CAMERA_CACHE = `fitnessapp-camera-${VERSION}`
/** How long a page load waits for the network before the cached app is shown. */
const NAVIGATION_TIMEOUT_MS = 4000
const isCameraFile = (path) => path.startsWith('/models/') || /^\/assets\/vision_wasm[^/]*\.(wasm|js)$/.test(path)

self.addEventListener('install', (event) => {
  // `reload` bypasses the HTTP cache so a new version never installs old files.
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })))))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('fitnessapp-') && n !== SHELL_CACHE && n !== CAMERA_CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  )
})

// A new version waits until the user asks for it, so a workout is never reloaded unexpectedly.
self.addEventListener('message', (event) => {
  if (event.data === 'update') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('authorization')) return
  // The API and Cloudflare Access's own pages (sign-in, sign-out) always go to the network, never the cached shell.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/cdn-cgi/')) return

  if (request.mode === 'navigate') {
    // Online gets the live page; offline gets the cached shell for any route. On a connection
    // that is up but barely working (a gym basement), the cached shell is used after a few
    // seconds rather than leaving a blank screen until the browser gives up.
    event.respondWith((async () => {
      const network = fetch(request)
      const cached = await caches.match('/index.html', { cacheName: SHELL_CACHE })
      if (!cached) return network
      const slow = new Promise((resolve) => setTimeout(() => resolve(cached), NAVIGATION_TIMEOUT_MS))
      return Promise.race([network.catch(() => cached), slow])
    })())
    return
  }
  if (SHELL.includes(url.pathname)) {
    event.respondWith(caches.match(url.pathname, { cacheName: SHELL_CACHE }).then((hit) => hit ?? fetch(request)))
    return
  }
  if (isCameraFile(url.pathname) && !url.search) {
    event.respondWith(
      caches.open(CAMERA_CACHE).then(async (cache) => {
        const hit = await cache.match(url.pathname)
        if (hit) return hit
        const response = await fetch(request)
        if (response.status === 200) await cache.put(url.pathname, response.clone())
        return response
      }),
    )
  }
})
