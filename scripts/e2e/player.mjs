// Workout player in the real app: guest mode, no backend, no sample data, nothing leaves the machine.
// Starts today's workout, pauses, reloads (state must survive), skips and replaces exercises, logs sets,
// writes a note, finishes, and checks that exactly one workout was saved. Screenshots: walkthrough-output/player/.
//
//   node scripts/e2e/player.mjs        (SKIP_BUILD=1 to reuse dist/, CHROMIUM_PATH=... for another browser)
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const OUT = 'walkthrough-output/player'
const PORT = 4182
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
const stored = () => page.evaluate(() => JSON.parse(Object.entries(localStorage).find(([k]) => k.startsWith('fitnessapp'))?.[1] ?? '{}').state ?? {})
try {
  await page.goto(ORIGIN)
  await page.getByRole('button', { name: 'Get started' }).click()
  await page.getByPlaceholder('e.g. Priya').fill('Sam')
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Start training' }).click()
  await page.locator('h1').first().waitFor()

  // A Coach workout, saved and started straight from its card.
  await page.goto(ORIGIN + '/coach')
  await page.getByLabel('Ask the coach').fill('give me a 30 minute full body workout at home')
  await page.getByRole('button', { name: 'Send' }).click()
  await page.getByRole('button', { name: 'Save and start' }).click()
  await page.waitForURL(/\/session/)
  await page.locator('h2.display').first().waitFor()
  check('Save and start opens the player', true)
  check('the first exercise is marked "now"', await page.getByTestId('current-exercise').count() === 1)
  check('each exercise shows its history line', (await page.getByText('First time logging this one.').count()) > 0)

  await page.getByRole('button', { name: 'Pause workout' }).click()
  const t1 = await page.locator('h1 + p').textContent()
  await page.waitForTimeout(2200)
  const t2 = await page.locator('h1 + p').textContent()
  check('pause stops the timer', t1 === t2 && /paused/.test(t2), t2)
  check('sets cannot be ticked while paused', await page.getByRole('button', { name: /^Mark .* set 1 done$/ }).first().isDisabled())
  await page.reload()
  await page.locator('h1').first().waitFor()
  check('a reload keeps the paused workout', /paused/.test(await page.locator('h1 + p').textContent()))
  await page.getByRole('button', { name: 'Resume workout' }).click()

  const names = await page.locator('h2.display').allTextContents()
  // Replace the second exercise (no sets done), skip the last.
  await page.getByRole('button', { name: 'Replace' }).nth(1).click()
  const pick = page.locator('[role="dialog"] li button').first()
  const chosen = (await pick.textContent()).split(' · ')[0].trim()
  await pick.click()
  const after = await page.locator('h2.display').allTextContents()
  check('Replace swaps in a checked alternative', after[1] === chosen && after[1] !== names[1], `${names[1]} → ${chosen}`)
  await page.getByRole('button', { name: 'Skip' }).last().click()
  check('Skip marks the exercise skipped', await page.getByText('Skipped. Unfinished sets won’t be saved.').count() === 1)

  await page.getByText('Note (optional)').first().click()
  await page.getByLabel(`${after[0]} note`).fill('slow on the way down')
  const first = page.getByRole('button', { name: new RegExp(`^Mark ${after[0]} set \\d+ done$`) })
  for (let i = 0; i < await first.count(); i++) await first.nth(i).click()
  await page.screenshot({ path: `${OUT}/1-player.png`, fullPage: true })
  await page.reload()
  await page.locator('h1').first().waitFor()
  check('a reload keeps ticked sets and the note', (await page.getByLabel(`${after[0]} note`).inputValue()) === 'slow on the way down' &&
    await page.getByRole('button', { name: new RegExp(`^Mark ${after[0]} set 1 done$`) }).getAttribute('aria-pressed') === 'true')

  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  await page.getByRole('button', { name: 'Finish workout' }).click().catch(() => {})
  await page.getByText('Workout complete').waitFor()
  await page.screenshot({ path: `${OUT}/2-complete.png`, fullPage: true })
  const s1 = await stored()
  await page.goBack()
  await page.reload()
  await page.waitForTimeout(500)
  const s2 = await stored()
  const logs = (s2.workouts ?? []).filter((w) => !w.demo)
  check('exactly one workout is saved, with no active session left', logs.length === 1 && !s2.session && (s1.workouts ?? []).length === 1, `${logs.length} saved`)
  check('the saved workout keeps the note and lists the skipped exercise', logs[0]?.notes?.[logs[0].exercises[0].exerciseId] === 'slow on the way down' && (logs[0]?.skippedIds ?? []).length >= 1)
  await page.goto(ORIGIN + '/muscles', { waitUntil: 'domcontentloaded' })
  const filter = page.getByRole('combobox', { name: /Completed sets/ })
  await filter.waitFor()
  const id = logs[0].exercises[0].exerciseId
  await filter.selectOption(id)
  check('the map only offers the completed exercise, excluding skipped sets', await filter.locator('option').count() === 2 && await filter.inputValue() === id)
  await page.screenshot({ path: `${OUT}/3-muscles.png`, fullPage: true })
} catch (e) {
  check('journey completed', false, String(e).split('\n')[0])
  await page.screenshot({ path: `${OUT}/error.png`, fullPage: true })
}
await browser.close()
const failed = checks.filter((c) => !c.ok).length
console.log(`\n${checks.length - failed}/${checks.length} checks passed.`)
process.exit(failed ? 1 : 0)
