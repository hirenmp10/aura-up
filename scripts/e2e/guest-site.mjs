// Guest website dry run: serves the guest build the way Cloudflare Pages would, on this machine, and uses it
// as a phone would. Nothing is deployed and nothing leaves the machine.
//
// The local server copies the Pages behaviour that matters for Aura-Up (developers.cloudflare.com/pages):
//   - dist/_headers is applied: URL patterns with * splats, rules in file order, a header set twice is joined
//     with a comma, and "! Name" removes a header an earlier rule set; the _headers file itself isn't served;
//   - a path that is not a file gets the closest 404.html above it, so a missing /assets/... file is a real 404
//     (public/assets/404.html); with no top-level 404.html every other path gets index.html (single-page app).
// What it can't copy: Cloudflare's own default headers, HTTP/3, its CDN cache and the real pages.dev domain.
//
// It checks, on an emulated Pixel 7 with the service worker allowed:
//   1. the security headers, cache rules, deep links and the asset 404;
//   2. onboarding and every screen with no Content-Security-Policy violation and no page error;
//   3. the local Coach answers; a water entry is saved;
//   4. offline: reload and a deep link still open, with the data intact;
//   5. the Guest mode card explains where data lives; a backup downloads and holds the entry;
//   6. Reset app, then "Restore from a backup" on the welcome screen brings the records back;
//   7. a failed save (storage full) shows a warning with a backup button.
//
//   node scripts/e2e/guest-site.mjs   (SKIP_BUILD=1 to reuse a guest dist/, CHROMIUM_PATH=... for another browser)
// Output: walkthrough-output/guest-site/ (screenshots, the downloaded backup, results.json), git-ignored.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { chromium, devices } from 'playwright'

const OUT = process.env.OUT_DIR ?? 'walkthrough-output/guest-site'
const PORT = 4185
const ORIGIN = `http://127.0.0.1:${PORT}`
const DIST = resolve('dist')
const ROUTES = ['/', '/workouts', '/builder', '/calendar', '/nutrition', '/progress', '/coach', '/profile']
mkdirSync(OUT, { recursive: true })

if (!process.env.SKIP_BUILD) {
  const env = { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' }
  const b = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'build', '--logLevel', 'error'], { stdio: 'inherit', env })
  if (b.status !== 0) process.exit(b.status ?? 1)
}
if (!existsSync(join(DIST, '_headers'))) throw new Error('dist/_headers is missing: build the app first')

// ---- _headers parsing and matching, as Pages documents it ----
export function parseHeaders(text) {
  const rules = []
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue
    if (!/^\s/.test(raw)) { rules.push({ pattern: raw.trim(), set: [], detach: [] }); continue }
    const rule = rules.at(-1)
    if (!rule) throw new Error(`header line before any URL pattern: ${raw}`)
    const line = raw.trim()
    if (line.startsWith('!')) rule.detach.push(line.slice(1).trim().toLowerCase())
    else {
      const i = line.indexOf(':')
      rule.set.push([line.slice(0, i).trim(), line.slice(i + 1).trim()])
    }
  }
  return rules
}
const toRegex = (pattern) => new RegExp('^' + pattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/:\w+/g, '[^/]+')).join('.*') + '$')
export function headersFor(rules, path) {
  const out = new Map()
  for (const r of rules) {
    if (!toRegex(r.pattern).test(path)) continue
    for (const name of r.detach) out.delete(name)
    for (const [name, value] of r.set) {
      const key = name.toLowerCase()
      out.set(key, out.has(key) ? `${out.get(key)}, ${value}` : value)
    }
  }
  return out
}

const rules = parseHeaders(readFileSync(join(DIST, '_headers'), 'utf8'))
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.tflite': 'application/octet-stream', '.task': 'application/octet-stream', '.mp4': 'video/mp4', '.webm': 'video/webm', '.txt': 'text/plain' }
const isFile = (p) => existsSync(p) && statSync(p).isFile()

function resolveRequest(path) {
  const file = normalize(join(DIST, decodeURIComponent(path)))
  if (!file.startsWith(DIST) || path === '/_headers') return notFound(path)
  if (isFile(file)) return { status: 200, file }
  if (isFile(join(file, 'index.html'))) return { status: 200, file: join(file, 'index.html') }
  return notFound(path)
}
function notFound(path) {
  // The closest 404.html, walking up from the requested path; with none at the top, the app's index.html.
  for (let dir = dirname(path); ; dir = dirname(dir)) {
    const candidate = join(DIST, dir, '404.html')
    if (dir !== '/' && isFile(candidate)) return { status: 404, file: candidate }
    if (dir === '/') break
  }
  if (isFile(join(DIST, '404.html'))) return { status: 404, file: join(DIST, '404.html') }
  return { status: 200, file: join(DIST, 'index.html') }
}

const server = createServer((req, res) => {
  const path = new URL(req.url, ORIGIN).pathname
  const { status, file } = resolveRequest(path)
  const headers = Object.fromEntries(headersFor(rules, path))
  headers['content-type'] = TYPES[extname(file)] ?? 'application/octet-stream'
  res.writeHead(status, headers)
  res.end(req.method === 'HEAD' ? undefined : readFileSync(file))
})
await new Promise((ok, fail) => { server.once('error', fail); server.listen(PORT, '127.0.0.1', ok) })

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`)
}

// ---- 1. headers and routing ----
const root = await fetch(ORIGIN + '/')
const csp = root.headers.get('content-security-policy') ?? ''
check('security headers on pages', /default-src 'self'/.test(csp) && /frame-ancestors 'none'/.test(csp) && root.headers.get('x-content-type-options') === 'nosniff' && root.headers.get('x-frame-options') === 'DENY' && !!root.headers.get('strict-transport-security'), csp.slice(0, 60) + '…')
const asset = readFileSync(join(DIST, 'index.html'), 'utf8').match(/\/assets\/[^"]+\.js/)?.[0]
const assetRes = await fetch(ORIGIN + asset)
check('hashed assets cache for a year', assetRes.ok && assetRes.headers.get('cache-control') === 'public, max-age=31536000, immutable', `${asset} · ${assetRes.headers.get('cache-control')}`)
const swRes = await fetch(ORIGIN + '/sw.js')
check('the service worker is never cached stale', swRes.ok && swRes.headers.get('cache-control') === 'no-cache', swRes.headers.get('cache-control') ?? 'none')
const deep = await fetch(ORIGIN + '/progress')
check('a deep link opens the app', deep.status === 200 && (await deep.text()).includes('<div id="root">'))
const gone = await fetch(ORIGIN + '/assets/old-version-abc123.js')
check('a missing asset is a 404, not the app page', gone.status === 404 && !(await gone.text()).includes('<div id="root">'), String(gone.status))
const hidden = await fetch(ORIGIN + '/_headers')
check('the _headers file is not served', !(await hidden.text()).includes('Content-Security-Policy'))

// ---- 2–7. the guest app on a phone ----
const { defaultBrowserType: _ignored, ...pixel } = devices['Pixel 7']
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const context = await browser.newContext({ ...pixel, serviceWorkers: 'allow', reducedMotion: 'reduce', acceptDownloads: true })
await context.addInitScript(() => {
  window.__csp = []
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`))
})
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => { if (m.type() === 'error' && /Content.Security.Policy|Refused to/i.test(m.text())) errors.push(m.text()) })
const violations = () => page.evaluate(() => window.__csp ?? [])
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('fitnessapp:v1') ?? '{}').state ?? {})
let allViolations = []

try {
  await page.goto(ORIGIN)
  await page.getByRole('button', { name: 'Get started' }).tap()
  await page.getByPlaceholder('e.g. Priya').fill('Sam')
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Continue' }).tap()
  await page.getByRole('button', { name: 'Start training' }).tap()
  await page.locator('h1').first().waitFor({ timeout: 10_000 })
  check('guest onboarding', true)

  for (const route of ROUTES) {
    await page.goto(ORIGIN + route)
    await page.locator('h1').first().waitFor({ timeout: 10_000 })
    await page.waitForTimeout(300)
    allViolations.push(...(await violations()).map((v) => `${route}: ${v}`))
  }
  await page.screenshot({ path: `${OUT}/1-profile.png`, fullPage: true })
  check('every screen opens with no CSP violation', allViolations.length === 0, allViolations.slice(0, 3).join(' | '))

  await page.goto(ORIGIN + '/coach')
  await page.getByLabel('Ask the coach').fill('no gym today, give me a 30 minute full body workout')
  await page.getByRole('button', { name: 'Send' }).tap()
  await page.getByTestId('workout-card').last().waitFor({ timeout: 10_000 })
  check('the local Coach answers with a workout', true)

  await page.goto(ORIGIN + '/')
  await page.getByRole('button', { name: '+250 ml' }).first().tap()
  await page.waitForTimeout(300)
  const water = (await saved()).water?.filter((w) => !w.demo).length ?? 0
  check('a water entry is saved', water >= 1, `${water} entries`)

  // ---- offline ----
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.reload()
  const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload()
  await page.locator('h1').first().waitFor({ timeout: 10_000 })
  const offlineWater = (await saved()).water?.filter((w) => !w.demo).length ?? 0
  await page.goto(ORIGIN + '/progress')
  await page.locator('h1').first().waitFor({ timeout: 10_000 })
  await page.screenshot({ path: `${OUT}/2-offline-progress.png` })
  check('offline: reload and a deep link open, data intact', controlled && offlineWater === water, `controlled=${controlled}, water=${offlineWater}`)
  await context.setOffline(false)

  // ---- guest explanation and backup ----
  await page.goto(ORIGIN + '/profile#backup')
  const card = page.locator('#backup')
  await card.waitFor()
  const text = await card.textContent()
  check('Profile explains guest mode', /only in this browser, on this device/.test(text) && /removes your records/.test(text) && /7 days/.test(text) && /Nothing is sent to an AI service/.test(text))
  await card.screenshot({ path: `${OUT}/3-guest-card.png` })
  const [download] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name: 'Download backup' }).tap()])
  const file = `${OUT}/${download.suggestedFilename()}`
  await download.saveAs(file)
  const backup = JSON.parse(readFileSync(file, 'utf8'))
  check('the backup downloads with the records', backup.app === 'Aura-Up' && backup.data.water.filter((w) => !w.demo).length === water && backup.data.profile?.name === 'Sam', download.suggestedFilename())

  // ---- reset, then restore from the welcome screen ----
  await page.getByRole('button', { name: 'Reset app' }).tap()
  await page.getByRole('button', { name: 'Delete all data' }).tap()
  await page.getByRole('button', { name: 'Get started' }).waitFor()
  const wiped = (await saved()).water?.length ?? 0
  await page.getByLabel('Backup file').setInputFiles(file)
  await page.getByRole('button', { name: 'Replace and restore' }).tap()
  await page.locator('h1').first().waitFor({ timeout: 10_000 })
  const back = await saved()
  await page.screenshot({ path: `${OUT}/4-restored.png` })
  check('Reset app, then restore on the welcome screen', wiped === 0 && back.profile?.name === 'Sam' && back.water.filter((w) => !w.demo).length === water, `after reset ${wiped}, restored ${back.water?.length}`)

  // ---- storage full ----
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') } })
  await page.getByRole('button', { name: '+250 ml' }).first().tap()
  const warning = page.getByRole('alert').filter({ hasText: 'couldn’t save' })
  await warning.waitFor({ timeout: 5000 })
  await page.screenshot({ path: `${OUT}/5-storage-full.png` })
  check('a failed save is shown, with a backup button', await warning.getByRole('button', { name: 'Download a backup now' }).isVisible())

  allViolations.push(...(await violations()))
  check('no CSP violation or page error in the whole run', allViolations.length === 0 && errors.length === 0, [...allViolations, ...errors].slice(0, 3).join(' | '))
} catch (err) {
  check('run completed', false, err.message.split('\n')[0])
  await page.screenshot({ path: `${OUT}/error.png`, fullPage: true }).catch(() => {})
} finally {
  await browser.close()
  server.close()
}

writeFileSync(`${OUT}/results.json`, JSON.stringify({ origin: ORIGIN, results }, null, 2))
const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} guest website checks passed`)
process.exit(failed ? 1 : 0)
