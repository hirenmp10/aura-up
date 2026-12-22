import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
const PORT = 4192
const ORIGIN = `http://127.0.0.1:${PORT}`
const env = { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' }
const server = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  { env, stdio: 'ignore' },
)
process.on('exit', () => server.kill())
for (let i = 0; i < 60; i++) {
  if (
    await fetch(ORIGIN).then(
      (r) => r.ok,
      () => false,
    )
  )
    break
  await new Promise((r) => setTimeout(r, 500))
}
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH && { executablePath: process.env.CHROMIUM_PATH }),
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const context = await browser.newContext({
  viewport: { width: 360, height: 844 },
  deviceScaleFactor: 1,
  serviceWorkers: 'allow',
  reducedMotion: 'reduce',
  permissions: ['camera'],
})
const page = await context.newPage()
try {
  await page.goto(ORIGIN)
  await page.getByRole('button', { name: 'Get started' }).click()
  await page.getByPlaceholder('e.g. Priya').fill('Sam')
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Start training' }).click()
  await page.locator('h1').first().waitFor()
  await page.goto(ORIGIN + '/body')
  page.setDefaultTimeout(15000)
  const assert = (ok, message) => {
    if (!ok) throw Error(message)
    console.log('PASS', message)
  }
  const external = []
  context.on('request', (r) => {
    if (r.url().startsWith('http') && (!r.url().startsWith(ORIGIN) || r.method() !== 'GET')) external.push(r.method())
  })
  page.on('pageerror', (e) => console.error(e.message))
  await page.getByText(/Smart scale ·/).click()
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 40000 })
  await context.setOffline(true)
  await page.reload()
  await page.getByText(/Smart scale ·/).click()
  console.log('PASS offline reload')
  const sample = await context.newPage()
  await sample.setViewportSize({ width: 650, height: 300 })
  await sample.setContent(
    '<div style="padding:30px;font:30px/1.6 Arial">Date: 2025-10-12<br>Weight 72 kg<br>Height 180 cm<br>Body fat 22 %</div>',
  )
  const png = await sample.screenshot()
  const pdf = await sample.pdf()
  await sample.setContent('<img src="data:image/png;base64,' + png.toString('base64') + '">')
  const scanned = await sample.pdf()
  await sample.setContent(
    '<div style="padding:30px;font:30px/1.6 Arial">Model: Example Two<br>Body weight 150 lb<br>Stature 175 cm<br>Waist 32 in</div>',
  )
  const photo = await sample.screenshot({ type: 'jpeg', quality: 90 })
  await page
    .locator('input[type=file][accept*=pdf]')
    .setInputFiles({ name: 'synthetic.jpg', mimeType: 'image/jpeg', buffer: photo })
  await page.getByText('Reading locally…').waitFor({ state: 'hidden', timeout: 45000 })
  assert(
    (await page.getByLabel('Weight', { exact: true }).inputValue()) === '68.04' &&
      (await page.getByLabel('Waist', { exact: true }).inputValue()) === '81.28',
    'synthetic JPEG imperial units',
  )
  for (const [name, mimeType, buffer] of [
    ['sample.pdf', 'application/pdf', pdf],
    ['sample.png', 'image/png', png],
    ['scan.pdf', 'application/pdf', scanned],
  ]) {
    await page.locator('input[type=file][accept*=pdf]').setInputFiles({ name, mimeType, buffer })
    await page.getByText('Reading locally…').waitFor({ state: 'hidden', timeout: 45000 })
    const val = (key) => page.getByLabel(key, { exact: true }).inputValue()
    assert(
      (await val('Weight')) === '72' && (await val('Height')) === '180' && (await val('Body fat')) === '22',
      name + ' values',
    )
  }
  const button = (name) => page.getByRole('button', { name, exact: true })
  assert(await button('Confirm and preview').isDisabled(), 'confirmation required')
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth), '360px fits')
  await context.setOffline(true)
  await page.getByText(/I checked the date/).click()
  await button('Confirm and preview').click()
  await page.getByText(/Encrypted copies on this device/).click()
  const pass = page.getByLabel('Report passphrase')
  await pass.fill('test-only-phrase')
  await button('Save encrypted copy').click()
  await page.getByText('Encrypted copy saved.').waitFor()
  assert(!(await page.evaluate(() => JSON.stringify(localStorage).includes('Body fat 22'))), 'no raw report stored')
  await pass.fill('test-only-phrase')
  await button('Edit readings').click()
  await page.getByLabel(/Measurement date/i).fill('2025-10-20')
  await page.getByLabel('Weight', { exact: true }).fill('73')
  await page.getByText(/I checked the date/).click()
  await button('Confirm and preview').click()
  await button('Compare with saved report').click()
  await page.getByText(/Weight · 72 → 73 kg/).waitFor()
  assert(await page.getByText(/Changes are shown from earlier/).isVisible(),'encrypted longitudinal comparison')
  await pass.fill('test-only-phrase')
  await button('Unlock').click()
  await page.getByText('Opened for review.').waitFor()
  page.once('dialog', (d) => d.accept())
  await button('Delete encrypted copies').click()
  await page.getByText('Copies deleted.').waitFor()
  assert(!external.length, 'offline vault round trip and deletion, no uploads')
  await page.getByText(/I checked the date/).click()
  await button('Confirm and preview').click()
  await button('Apply to profile and progress').click()
  assert(
    await page.evaluate(() =>
      JSON.parse(localStorage['fitnessapp:v1']).state.weights.some((w) => w.kg === 72 && w.date === '2025-10-12'),
    ),
    'historical weight reaches progress',
  )
  await button('Clear current report').click()
  const now = await page.evaluate(() => new Date().toLocaleDateString('sv-SE'))
  await page.getByLabel('Measurement date', { exact: true }).fill(now)
  await page.getByLabel('Weight', { exact: true }).fill('82')
  await page.getByLabel('Height', { exact: true }).fill('175')
  await page.getByText(/I checked the date/).click()
  await button('Confirm and preview').click()
  const before = await page.evaluate(() => JSON.parse(localStorage['fitnessapp:v1']).state)
  assert(
    (await button('Apply to profile and progress').isDisabled()) && before.profile.weightKg !== 82,
    'screen gates profile changes',
  )
  await page.getByText(/I have no medical restrictions/).click()
  await page.getByText(/Meal ideas using your food settings/).waitFor()
  assert(await page.getByText(/Complete today’s training check-in/).isVisible(), 'screened meal preview and recovery prompt')
  await page.getByText(/Replace energy/).click()
  await button('Apply to profile and progress').click()
  const after = await page.evaluate(() => JSON.parse(localStorage['fitnessapp:v1']).state)
  assert(
    after.profile.weightKg === 82 && after.profile.heightCm === 175 && after.targets.kcal !== before.targets.kcal,
    'confirmed inputs reach training profile and nutrition targets',
  )
  await context.setOffline(false)
  await page.waitForFunction(() => navigator.onLine)
  assert(!external.length, 'reconnect with no report replay')
  await page.goto(ORIGIN + '/body')
  await page.getByText(/Smart scale ·/).click()
  await page.locator('input[type=file][accept*=pdf]').setInputFiles({
    name: 'weight.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Date,Weight (kg),Fat mass (kg)\n2025-02-12,72,15\n2025-02-13,71,14'),
  })
  await page.getByLabel('Choose scale reading').selectOption('0')
  assert((await page.getByLabel('Weight', { exact: true }).inputValue()) === '71', 'CSV selection stages one reading')
  await page.goto(ORIGIN + '/nutrition')
  await button('Add food to Lunch').click()
  await page.getByRole('button', { name: /^database$/i }).click()
  const search = page.getByLabel('Search database')
  await search.fill('173944')
  await page.getByRole('button', { name: /Bananas, raw.*173944/i }).click()
  await page.getByLabel('Edible grams').fill('150')
  assert(await button('Log to Lunch').isDisabled(), 'database requires confirmation')
  await page.getByText(/I checked the food and portion/).click()
  await button('Log to Lunch').click()
  await page.getByText('Bananas, raw', { exact: true }).first().waitFor()
  assert(
    await page.evaluate(() =>
      JSON.parse(localStorage['fitnessapp:v1']).state.food.some((f) => f.kcal === 134 && f.serving.includes('173944')),
    ),
    'USDA 150 g portion logged',
  )
  if (process.env.INDB) {
    await button('Add food to Dinner').click()
    await page.getByRole('button', { name: /^database$/i }).click()
    await page.getByLabel('Food database').selectOption('INDB')
    await page.getByLabel('Import INDB').setInputFiles(process.env.INDB)
    await page.getByText('1,014 recipes imported.').waitFor()
    await search.fill('ASC001')
    await page.getByRole('button', { name: /Hot tea.*ASC001/i }).click()
    await page.getByLabel('Edible grams').fill('100')
    assert(await page.getByText(/≈ 16 kcal · P/).isVisible(), 'INDB workbook and portion')
  }
} finally {
  await browser.close()
  server.kill()
}
