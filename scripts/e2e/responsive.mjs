// Mobile responsiveness check: builds the app without a backend (guest mode, nothing leaves the machine),
// opts in to the labelled sample history so charts have content, then opens every main screen at eight
// widths. Fails on sideways scrolling, a missing heading, or navigation targets smaller than 40 px.
//
//   node scripts/e2e/responsive.mjs           (SKIP_BUILD=1 to reuse dist/, CHROMIUM_PATH=... for another browser)
// Output: walkthrough-output/responsive/ (screenshots + results.json), git-ignored.
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const OUT = process.env.OUT_DIR ?? 'walkthrough-output/responsive'
const PORT = 4179
const ORIGIN = `http://127.0.0.1:${PORT}`
const WIDTHS = [[320, 640], [360, 740], [390, 844], [412, 915], [430, 932], [768, 1024], [1024, 768], [1366, 900]]
const ROUTES = ['/', '/workouts', '/builder', '/calendar', '/nutrition', '/progress', '/analytics', '/body', '/muscles', '/rewards', '/coach', '/profile', '/session']
mkdirSync(OUT, { recursive: true })

const env = { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' }
if (!process.env.SKIP_BUILD) {
  const b = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'build', '--logLevel', 'error'], { stdio: 'inherit', env })
  if (b.status !== 0) process.exit(b.status ?? 1)
}
// Run Vite's own entry point with node, not through npx: killing npx would leave the preview server running.
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { env, stdio: 'ignore' })
const stop = () => server.kill()
process.on('exit', stop)

for (let i = 0; i < 60; i++) {
  if (await fetch(ORIGIN).then((r) => r.ok, () => false)) break
  await new Promise((r) => setTimeout(r, 500))
}

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', reducedMotion: 'reduce' })
const page = await context.newPage()
const results = []

// Onboarding at phone width, opting in to sample history.
await page.goto(ORIGIN)
await page.getByRole('button', { name: /Splash|Aura/i }).click({ timeout: 5000 }).catch(() => {})
await page.getByRole('button', { name: 'Get started' }).click()
await page.getByPlaceholder('e.g. Priya').fill('Sam')
for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Continue' }).click()
await page.getByText('Explore with sample history').click()
await page.getByRole('button', { name: 'Start training' }).click()
await page.locator('h1').first().waitFor()

for (const [width, height] of WIDTHS) {
  await page.setViewportSize({ width, height })
  for (const route of ROUTES) {
    await page.goto(ORIGIN + route)
    await page.locator('h1, h2').first().waitFor({ timeout: 10_000 }).catch(() => {})
    await page.waitForTimeout(250)
    const m = await page.evaluate(() => {
      const wide = document.documentElement.scrollWidth
      const offenders = [...document.querySelectorAll('body *')].filter((el) => {
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.right > innerWidth + 1 && getComputedStyle(el).position !== 'fixed' && !el.closest('[data-scroll-x], .overflow-x-auto, .overflow-x-scroll')
      }).slice(0, 3).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 3).join('.')}`)
      const nav = [...document.querySelectorAll('nav a')].filter((a) => a.getBoundingClientRect().width > 0)
      const small = nav.filter((a) => { const r = a.getBoundingClientRect(); return r.height < 40 || r.width < 40 }).map((a) => a.textContent?.trim())
      return { overflow: wide > innerWidth + 1, wide, heading: !!document.querySelector('h1, h2'), nav: nav.length, small, offenders }
    })
    const ok = !m.overflow && m.heading && m.nav > 0 && !m.small.length
    const file = `${width}${route.replace(/\//g, '_') || '_home'}.png`
    await page.screenshot({ path: `${OUT}/${file}` })
    results.push({ width, route, ok, ...m, file })
    console.log(`${ok ? 'PASS' : 'FAIL'} ${String(width).padStart(4)} ${route}${ok ? '' : ` · ${JSON.stringify(m)}`}`)
  }
}
await browser.close()
stop()
writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2))
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} screen and width combinations passed.`)
process.exit(failed.length ? 1 : 0)
