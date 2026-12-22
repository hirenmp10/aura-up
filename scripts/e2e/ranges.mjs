// Progress ranges in a real browser: seeds a synthetic, non-demo history after guest onboarding,
// then checks that each range control changes what Analytics and Progress show, that a range with
// no records says so, and that nothing scrolls sideways at 320 px or 1366 px.
//
//   node scripts/e2e/ranges.mjs   (SKIP_BUILD=1 to reuse dist/, CHROMIUM_PATH=... for another browser)
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const OUT = process.env.OUT_DIR ?? 'walkthrough-output/ranges'
const PORT = 4183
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

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const context = await browser.newContext({ viewport: { width: 320, height: 640 }, serviceWorkers: 'block', reducedMotion: 'reduce' })
const page = await context.newPage()
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`) }

await page.goto(ORIGIN)
await page.getByRole('button', { name: 'Get started' }).click()
await page.getByPlaceholder('e.g. Priya').fill('Sam')
for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Continue' }).click()
await page.getByRole('button', { name: 'Start training' }).click()
await page.locator('h1').first().waitFor()

// Synthetic history: 3 sessions in the last week, 1 earlier this month, 1 five months ago. Not demo data.
await page.evaluate(() => {
  const key = Object.keys(localStorage).find((k) => k.startsWith('fitnessapp'))
  const data = JSON.parse(localStorage.getItem(key))
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  const log = (n, reps) => ({ id: `seed-${n}`, date: day(n), name: 'Seeded session', durationMin: 30, exercises: [{ exerciseId: 'pushup', sets: [{ weight: 0, reps, done: true }, { weight: 0, reps, done: true }] }] })
  data.state.workouts = [log(150, 8), log(20, 10), log(5, 11), log(3, 12), log(1, 12)]
  data.state.weights = [{ date: day(150), kg: 80 }, { date: day(2), kg: 78.5 }]
  localStorage.setItem(key, JSON.stringify(data))
})

const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
const totals = () => page.getByTestId('range-totals').innerText().catch(() => '')

for (const [w, h] of [[320, 640], [1366, 900]]) {
  await page.setViewportSize({ width: w, height: h })
  await page.goto(`${ORIGIN}/analytics`)
  await page.getByRole('group', { name: 'Date range' }).waitFor()
  await page.getByRole('button', { name: '7d', exact: true }).click()
  const week = await totals()
  check(`${w}px analytics 7d counts only the last 7 days`, /Workouts\s*3\b/.test(week), week.replace(/\s+/g, ' '))
  await page.getByRole('button', { name: '28d', exact: true }).click()
  const month = await totals()
  check(`${w}px analytics 28d adds the earlier session`, /Workouts\s*4\b/.test(month), month.replace(/\s+/g, ' '))
  await page.getByRole('button', { name: 'all', exact: true }).click()
  const all = await totals()
  check(`${w}px analytics all time shows every real session, no comparison`, /Workouts\s*5\b/.test(all) && !/vs the/.test(all), all.replace(/\s+/g, ' '))
  check(`${w}px analytics has no sideways scroll`, !(await overflow()))
  await page.screenshot({ path: `${OUT}/analytics-${w}.png`, fullPage: true })

  await page.goto(`${ORIGIN}/progress?tab=weight`)
  const weightGroup = page.getByRole('group', { name: 'Weight date range' })
  await weightGroup.getByRole('button', { name: '28d', exact: true }).click()
  check(`${w}px weight 28d has one weigh-in, so no change line`, !(await page.getByText('Change in range').isVisible()))
  await weightGroup.getByRole('button', { name: '6m', exact: true }).click()
  const change = await page.getByText('Change in range').innerText().catch(() => '')
  check(`${w}px weight 6m shows the logged change`, /-1\.5/.test(change), change)

  await page.goto(`${ORIGIN}/progress?tab=workouts`)
  const sessions = page.getByRole('group', { name: 'Session date range' })
  await sessions.getByRole('button', { name: '7d', exact: true }).click()
  // Bodyweight sessions already use minutes. There should be no kg volume selector.
  check(w + 'px hides volume for bodyweight sessions', await page.getByRole('button', { name: 'volume', exact: true }).count() === 0)
  await page.locator('.recharts-bar-rectangle').nth(2).waitFor({ state: 'attached' })
  check(`${w}px workouts 7d charts the three sessions (minutes)`, await page.locator('.recharts-bar-rectangle').count() === 3, String(await page.locator('.recharts-bar-rectangle').count()))
  check(`${w}px progress has no sideways scroll`, !(await overflow()))
  await page.screenshot({ path: `${OUT}/progress-workouts-${w}.png`, fullPage: true })
}

// A range with nothing in it says so instead of drawing an empty chart.
await page.evaluate(() => {
  const key = Object.keys(localStorage).find((k) => k.startsWith('fitnessapp'))
  const data = JSON.parse(localStorage.getItem(key))
  data.state.workouts = data.state.workouts.filter((x) => x.id === 'seed-150')
  localStorage.setItem(key, JSON.stringify(data))
})
await page.goto(`${ORIGIN}/analytics`)
await page.getByRole('button', { name: '7d', exact: true }).click()
check('empty range says no workouts were logged', await page.getByText('No workouts logged in this range.').first().isVisible())

writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2))
await browser.close()
const failed = results.filter((r) => !r.ok).length
console.log(`${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
