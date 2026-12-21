// Phone emulation check: the responsive check only changes the window size. This one runs the app as a phone
// would: a mobile user agent, touch input (taps, no mouse), a device pixel ratio above 1 and the mobile
// viewport rules, in portrait and landscape. Guest build, sample history off, nothing leaves the machine.
//
// It checks what goes wrong on phones and not on a resized desktop window:
//   - every text field is at least 16 px, so iOS Safari does not zoom the page when it is focused;
//   - the page can still be zoomed by the person (no maximum-scale=1 or user-scalable=no);
//   - the bottom navigation is inside the visible screen and works by tapping;
//   - no screen scrolls sideways, and onboarding and the Coach box work by touch alone.
//
// The engine is Chromium. WebKit is not installed here, so this is not a Safari test; it covers what can be
// emulated (see docs/sprint-07/BETA-READINESS-CHECK.md).
//
//   node scripts/e2e/mobile.mjs   (SKIP_BUILD=1 to reuse dist/, CHROMIUM_PATH=... for another browser)
// Output: walkthrough-output/mobile/ (screenshots + results.json), git-ignored.
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const OUT = process.env.OUT_DIR ?? 'walkthrough-output/mobile'
// Each e2e suite has its own port, so suites run back to back never reach each other's server.
const PORT = 4184
const ORIGIN = `http://127.0.0.1:${PORT}`
const ROUTES = ['/', '/workouts', '/builder', '/calendar', '/nutrition', '/progress', '/coach', '/profile']
// Device descriptors give the user agent, screen size, pixel ratio, isMobile and hasTouch. defaultBrowserType is
// dropped because the engine here is always Chromium.
const PHONES = ['iPhone SE', 'iPhone 13', 'Pixel 7', 'Galaxy S9+'].flatMap((name) => {
  const { defaultBrowserType: _ignored, ...d } = devices[name]
  const landscape = devices[`${name} landscape`]
  const { defaultBrowserType: _ignored2, ...l } = landscape ?? {}
  return landscape ? [{ name, d }, { name: `${name} landscape`, d: l }] : [{ name, d }]
})
mkdirSync(OUT, { recursive: true })

const env = { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' }
if (!process.env.SKIP_BUILD) {
  const b = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'build', '--logLevel', 'error'], { stdio: 'inherit', env })
  if (b.status !== 0) process.exit(b.status ?? 1)
}
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { env, stdio: 'ignore' })
const stop = () => server.kill()
process.on('exit', stop)
let exited = false
server.on('exit', () => { exited = true })
for (let i = 0; i < 60; i++) {
  if (exited) throw new Error(`The preview server stopped at start-up; is port ${PORT} already in use?`)
  if (await fetch(ORIGIN).then((r) => r.ok, () => false)) break
  await new Promise((r) => setTimeout(r, 500))
}

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const results = []
const record = (phone, check, ok, detail = '') => {
  results.push({ phone, check, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${phone} · ${check}${detail ? ` · ${detail}` : ''}`)
}

for (const { name, d } of PHONES) {
  const context = await browser.newContext({ ...d, serviceWorkers: 'block', reducedMotion: 'reduce' })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.goto(ORIGIN)
    const flags = await page.evaluate(() => ({ touch: matchMedia('(pointer: coarse)').matches, dpr: devicePixelRatio, mobileUa: /Mobile|Android|iPhone/.test(navigator.userAgent) }))
    record(name, 'runs as a touch phone', flags.touch && flags.dpr > 1 && flags.mobileUa, JSON.stringify(flags))

    const viewport = await page.locator('meta[name="viewport"]').getAttribute('content')
    record(name, 'the person can still zoom', !!viewport && !/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/.test(viewport), viewport ?? 'missing')

    // Onboarding by touch only.
    await page.getByRole('button', { name: /Splash|Aura/i }).tap({ timeout: 5000 }).catch(() => {})
    await page.getByRole('button', { name: 'Get started' }).tap()
    const name_ = page.getByPlaceholder('e.g. Priya')
    await name_.tap()
    await name_.fill('Sam')
    for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Continue' }).tap()
    await page.getByRole('button', { name: 'Start training' }).tap()
    await page.locator('h1').first().waitFor({ timeout: 10_000 })
    record(name, 'onboarding works by tapping', true)

    for (const route of ROUTES) {
      await page.goto(ORIGIN + route)
      await page.locator('h1, h2').first().waitFor({ timeout: 10_000 }).catch(() => {})
      await page.waitForTimeout(200)
      const m = await page.evaluate(() => {
        const fields = [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]), textarea, select')]
          .filter((el) => el.getBoundingClientRect().width > 0)
        const smallText = fields.filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
          .map((el) => `${el.tagName.toLowerCase()}[${el.getAttribute('placeholder') ?? el.getAttribute('name') ?? el.getAttribute('aria-label') ?? ''}] ${getComputedStyle(el).fontSize}`)
        const nav = [...document.querySelectorAll('nav a')].filter((a) => a.getBoundingClientRect().width > 0)
        const offscreen = nav.filter((a) => { const r = a.getBoundingClientRect(); return r.bottom > innerHeight + 1 || r.top < 0 }).map((a) => a.textContent?.trim())
        return { overflow: document.documentElement.scrollWidth > innerWidth + 1, smallText, nav: nav.length, offscreen }
      })
      const ok = !m.overflow && !m.smallText.length && m.nav > 0 && !m.offscreen.length
      record(name, `screen ${route}`, ok, ok ? '' : JSON.stringify(m))
      await page.screenshot({ path: `${OUT}/${name.replace(/\W+/g, '-')}${route.replace(/\//g, '_') || '_home'}.png` })
    }

    // Bottom navigation by tapping: go to Progress from Home, then back.
    await page.goto(ORIGIN + '/')
    const progressLink = page.getByRole('navigation', { name: 'Main' }).locator('a[href="/progress"]:visible').first()
    if (await progressLink.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
      await progressLink.tap()
      await page.waitForURL('**/progress', { timeout: 5000 }).then(() => record(name, 'bottom navigation works by tapping', true), () => record(name, 'bottom navigation works by tapping', false, page.url()))
    } else record(name, 'bottom navigation works by tapping', false, 'no Progress link in nav')

    // Coach box: focus by tap, type, send by tap; guest mode answers offline.
    await page.goto(ORIGIN + '/coach')
    const box = page.getByRole('textbox').last()
    await box.tap()
    await box.fill('What should I train today?')
    const send = page.getByRole('button', { name: /^Send|Ask/i }).last()
    if (await send.count()) await send.tap()
    else await box.press('Enter')
    await page.getByText('What should I train today?').first().waitFor({ timeout: 5000 })
      .then(() => record(name, 'Coach question sent by touch', true), () => record(name, 'Coach question sent by touch', false))

    record(name, 'no page errors', !errors.length, errors.slice(0, 2).join(' | '))
  } catch (e) {
    record(name, 'run', false, String(e?.message ?? e).split('\n')[0])
    await page.screenshot({ path: `${OUT}/${name.replace(/\W+/g, '-')}-error.png` }).catch(() => {})
  }
  await context.close()
}
await browser.close()
stop()
writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2))
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} phone checks passed.`)
process.exit(failed.length ? 1 : 0)
