// Before/after screenshots of two guest-mode builds at the same widths and routes.
//   node scripts/e2e/compare-screens.mjs <before-dist> <after-dist>
// Both builds must be made with empty VITE_SUPABASE_* (guest mode; nothing leaves the machine).
// Output: walkthrough-output/compare/ (git-ignored): before-*, after-* and side-by-side pair-*.png.
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const [beforeDir, afterDir] = process.argv.slice(2).map((p) => resolve(p))
if (!beforeDir || !afterDir) { console.error('usage: compare-screens.mjs <before-dist> <after-dist>'); process.exit(2) }
const OUT = resolve(process.env.OUT_DIR ?? 'walkthrough-output/compare')
mkdirSync(OUT, { recursive: true })
const WIDTHS = (process.env.WIDTHS ?? '320,390,768,1366').split(',').map(Number)
const ROUTES = (process.env.ROUTES ?? '/,/coach,/progress,/analytics').split(',')
const HEIGHT = 900

const servers = []
async function serve(dir, port) {
  const s = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--outDir', dir, '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { stdio: ['ignore', 'ignore', 'inherit'] })
  servers.push(s)
  for (let i = 0; i < 120; i++) {
    if (await fetch(`http://127.0.0.1:${port}`).then((r) => r.ok, () => false)) return `http://127.0.0.1:${port}`
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`preview on ${port} did not start`)
}
process.on('exit', () => servers.forEach((s) => s.kill()))

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const slug = (r) => (r === '/' ? 'home' : r.slice(1).replace(/\W+/g, '-'))

async function capture(label, origin) {
  const context = await browser.newContext({ viewport: { width: 390, height: HEIGHT }, serviceWorkers: 'block', reducedMotion: 'reduce' })
  const page = await context.newPage()
  await page.goto(origin)
  await page.getByRole('button', { name: 'Get started' }).click()
  await page.getByPlaceholder('e.g. Priya').fill('Sam')
  for (let i = 0; i < 8 && !(await page.getByRole('button', { name: 'Start training' }).isVisible()); i++) {
    await page.getByRole('button', { name: 'Continue' }).click()
  }
  await page.getByText('Explore with sample history').click()
  await page.getByRole('button', { name: 'Start training' }).click()
  await page.locator('h1').first().waitFor()
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: HEIGHT })
    for (const route of ROUTES) {
      await page.goto(origin + route)
      await page.locator('h1, h2').first().waitFor({ timeout: 10_000 }).catch(() => {})
      await page.waitForTimeout(400)
      await page.screenshot({ path: `${OUT}/${label}-${slug(route)}-${width}.png` })
    }
  }
  await context.close()
}

// Vite allows one preview server per project at a time, so serve the builds one after the other.
await capture('before', await serve(beforeDir, 4191))
servers.pop().kill()
await new Promise((r) => setTimeout(r, 1000))
await capture('after', await serve(afterDir, 4192))
servers.pop().kill()

// Side-by-side pairs, rendered by the browser itself so no image library is needed.
const pairPage = await (await browser.newContext({ viewport: { width: 800, height: 600 } })).newPage()
for (const width of WIDTHS) {
  for (const route of ROUTES) {
    const img = (label) => `data:image/png;base64,${readFileSync(`${OUT}/${label}-${slug(route)}-${width}.png`).toString('base64')}`
    const w = Math.min(width, 700)
    await pairPage.setViewportSize({ width: w * 2 + 60, height: 200 })
    await pairPage.setContent(`<body style="margin:0;background:#0d0f10;color:#f2f4ef;font:600 14px system-ui;display:flex;gap:20px;padding:20px">
      ${['before', 'after'].map((l) => `<figure style="margin:0;width:${w}px"><figcaption style="margin-bottom:8px">${l === 'before' ? 'Sprint 04' : 'Sprint 05'} · ${route} · ${width}px</figcaption><img style="width:${w}px;border:1px solid #2c3134;border-radius:8px" src="${img(l)}"></figure>`).join('')}</body>`)
    await pairPage.screenshot({ path: `${OUT}/pair-${slug(route)}-${width}.png`, fullPage: true })
  }
}
await browser.close()
console.log(`${WIDTHS.length * ROUTES.length} pairs → ${OUT}`)
process.exit(0)
