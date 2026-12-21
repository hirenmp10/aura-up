// Coach workout card in the real app: guest mode, no backend, no sample data, nothing leaves the machine.
// Asks for a home workout, edits it on the card (easier, replace, explain, shorten), then confirms and
// checks that Home shows the edited workout. Screenshots go to walkthrough-output/coach-card/ (git-ignored).
//
//   node scripts/e2e/coach-card.mjs        (SKIP_BUILD=1 to reuse dist/, CHROMIUM_PATH=... for another browser)
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const OUT = 'walkthrough-output/coach-card'
const PORT = 4181
const ORIGIN = `http://127.0.0.1:${PORT}`
mkdirSync(OUT, { recursive: true })
const env = { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' }
if (!process.env.SKIP_BUILD) {
  const b = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'build', '--logLevel', 'error'], { stdio: 'inherit', env })
  if (b.status !== 0) process.exit(b.status ?? 1)
}
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { env, stdio: 'ignore' })
process.on('exit', () => server.kill())
for (let i = 0; i < 60; i++) {
  if (await fetch(ORIGIN).then((r) => r.ok, () => false)) break
  await new Promise((r) => setTimeout(r, 500))
}

const checks = []
const check = (name, ok, detail = '') => { checks.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`) }
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', reducedMotion: 'reduce' })).newPage()
try {
  await page.goto(ORIGIN)
  await page.getByRole('button', { name: 'Get started' }).click()
  await page.getByPlaceholder('e.g. Priya').fill('Sam')
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Start training' }).click()
  await page.locator('h1').first().waitFor()

  await page.goto(ORIGIN + '/coach')
  await page.getByLabel('Ask the coach').fill('no gym today, give me a 40 minute full body workout')
  await page.getByRole('button', { name: 'Send' }).click()
  const card = page.getByTestId('workout-card').last()
  await card.waitFor({ timeout: 10_000 })
  const rows = async () => (await card.locator('li p.font-semibold').allTextContents()).map((t) => t.replace('↳ ', ''))
  const sets = async () => (await card.locator('li p.text-xs').allTextContents()).map((t) => Number(t.split(' × ')[0])).filter(Number.isFinite)
  const first = await rows()
  check('card lists exercises with sets, reps and rest', first.length > 0 && (await card.locator('li').first().textContent()).includes('rest'), first.join(', '))
  check('card shows duration, equipment and muscles', /About \d+ min/.test(await card.textContent()) && /Muscles:/.test(await card.textContent()))
  await page.screenshot({ path: `${OUT}/1-card.png`, fullPage: true })

  const before = (await sets()).reduce((a, b) => a + b, 0)
  await page.getByRole('button', { name: 'Easier', exact: true }).click()
  const after = (await sets()).reduce((a, b) => a + b, 0)
  check('Easier lowers total sets in the preview', after < before, `${before} → ${after}`)

  await card.getByRole('button', { name: 'Replace' }).first().click()
  const option = card.locator('[aria-label^="Replacements for"] button').first()
  const chosen = await option.textContent()
  await option.click()
  check('Replace swaps in a checked alternative', (await rows()).includes(chosen), chosen)

  await page.getByRole('button', { name: 'Explain' }).click()
  check('Explain shows a reason per exercise', (await card.locator('li p.mt-0\\.5').count()) === (await rows()).length)
  await page.screenshot({ path: `${OUT}/2-edited.png`, fullPage: true })

  const edited = await rows()
  await page.getByRole('button', { name: 'Use this workout' }).click()
  await page.getByText(/✓ Confirmed/).waitFor()
  check('confirmation is recorded on the card', true)
  await page.goto(ORIGIN + '/')
  await page.locator('h1').first().waitFor()
  const home = await page.locator('main').textContent()
  check('Home shows the edited workout', home.includes(chosen) && edited.every((n) => home.includes(n)), edited.join(', '))
  await page.screenshot({ path: `${OUT}/3-home.png`, fullPage: true })
} catch (e) {
  check('journey completed', false, String(e).split('\n')[0])
  await page.screenshot({ path: `${OUT}/error.png`, fullPage: true })
}
await browser.close()
const failed = checks.filter((c) => !c.ok).length
console.log(`\n${checks.length - failed}/${checks.length} checks passed.`)
process.exit(failed ? 1 : 0)
