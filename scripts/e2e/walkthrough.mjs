// Automated app walkthrough with screenshots, against the LOCAL Supabase stack and dev server (npm run setup).
// Synthetic accounts only; email confirmation through the local Mailpit inbox. No account data leaves this machine.
//
// The "AI" step talks to scripts/e2e/openai-stub.mjs through the real Coach gateway and the OpenAI-compatible adapter.
// Its answers say they are synthetic stub replies: this proves the wiring, not model quality.
// Needs supabase/functions/.env with AI_ENABLED=true, AI_SIMULATED=true, AI_PROVIDER=openai-compatible,
// AI_BASE_URL=http://host.docker.internal:54431/v1, AI_MODEL=synthetic-stub-model and a placeholder AI_API_KEY.
// Without them the AI step is reported as skipped.
//
//   node scripts/e2e/walkthrough.mjs            (CHROMIUM_PATH=... to use a specific browser)
// Output: walkthrough-output/ (screenshots, results.json, summary.md), git-ignored.
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { startOpenAIStub, STUB_TEXT } from './openai-stub.mjs'

const APP = process.env.APP_URL ?? 'http://localhost:5173'
const MAIL = process.env.MAIL_URL ?? 'http://127.0.0.1:54424'
const API = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54421'
const OUT = process.env.OUT_DIR ?? 'walkthrough-output'
const run = Date.now().toString(36)
const PASSWORD = `Synthetic-${run}-Pass!`
const emailFor = (who) => `walkthrough-${run}-${who}@example.com`
mkdirSync(OUT, { recursive: true })

const results = []
let shot = 0
async function step(page, area, name, fn) {
  const started = Date.now()
  try {
    const note = await fn()
    shot++
    const file = `${String(shot).padStart(2, '0')}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50)}.png`
    await page.screenshot({ path: `${OUT}/${file}` })
    results.push({ area, name, ok: true, note: note ?? '', file, ms: Date.now() - started })
    console.log(`[PASS] ${area} · ${name}${note ? ` · ${note}` : ''}`)
  } catch (e) {
    const file = `FAIL-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50)}.png`
    await page.screenshot({ path: `${OUT}/${file}` }).catch(() => {})
    const shown = (await page.locator('body').innerText({ timeout: 2000 }).catch(() => '')).replace(/\s+/g, ' ').slice(0, 300)
    results.push({ area, name, ok: false, note: String(e.message).split('\n')[0], file, shown })
    console.log(`[FAIL] ${area} · ${name} · ${String(e.message).split('\n')[0]}\n       Visible: ${shown}`)
  }
}
const skip = (area, name, why) => { results.push({ area, name, ok: null, note: why }); console.log(`[SKIP] ${area} · ${name} · ${why}`) }

async function confirmationLink(email) {
  for (let i = 0; i < 60; i++) {
    const found = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json()
    const hit = found.messages?.[0]
    if (hit) {
      const full = await (await fetch(`${MAIL}/api/v1/message/${hit.ID}`)).json()
      const link = `${full.Text ?? ''} ${full.HTML ?? ''}`.match(/https?:\/\/[^\s"'<>]*\/auth\/v1\/verify[^\s"'<>]*/)?.[0]
      if (link) return link.replaceAll('&amp;', '&')
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`no confirmation email for ${email}`)
}
const settled = (page) => page.waitForFunction(() => !document.body.innerText.includes('TRAIN WITH INTENT'), null, { timeout: 30_000 })
const GREETING = /^Good (morning|afternoon|evening)\b/i
async function ask(page, question) {
  const items = page.locator('[aria-live=polite] > div.flex')
  const before = await items.count()
  await page.getByLabel('Ask the coach').fill(question)
  await page.getByRole('button', { name: 'Send' }).click()
  await page.waitForFunction((n) => document.querySelectorAll('[aria-live=polite] > div.flex').length >= n + 2, before, { timeout: 45_000 })
  await page.getByText('Thinking…').waitFor({ state: 'detached', timeout: 45_000 }).catch(() => {})
  await page.waitForTimeout(500)
  return items.last()
}
async function signUp(page, email) {
  await page.goto(`${APP}/auth/signup`)
  await page.getByRole('button', { name: 'Skip intro' }).click({ timeout: 4000 }).catch(() => {})
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByLabel('Confirm password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign up', exact: true }).click()
  await page.waitForURL('**/auth/verify')
}
async function onboard(page, name) {
  await page.getByRole('button', { name: 'Get started' }).click()
  await page.locator('input[type=text], input:not([type])').first().fill(name)
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: 'Start training' }).click()
  await page.getByText(GREETING).first().waitFor()
}
async function builder(page) {
  await page.goto(`${APP}/workouts`)
  await settled(page)
  const box = page.locator('details').filter({ hasText: 'Build a session · Beast Mode' }).first()
  if (!(await box.getAttribute('open'))) await box.locator('summary').first().click()
  return box
}
const chip = (scope, name) => scope.getByRole('button', { name, exact: true }).first()
const sessionTitle = async (box) => (await box.locator('h3').first().innerText()).trim()

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const newPage = async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  return { context, page }
}
const stub = await startOpenAIStub().catch(() => null)
const a = await newPage()
const page = a.page
const emailA = emailFor('a')

await step(page, 'Authentication', 'Sign up and confirm by email', async () => {
  await signUp(page, emailA)
  await page.goto(await confirmationLink(emailA))
  await page.getByRole('button', { name: 'Get started' }).waitFor()
  return 'confirmation link from the local inbox; landed signed in'
})
await step(page, 'Onboarding', 'Complete onboarding', async () => {
  await onboard(page, 'Walkthrough A')
  return 'name, goal, experience, preferences'
})
await step(page, 'Home dashboard', 'Home dashboard', async () => {
  await page.getByText("TODAY'S ACTIVITY", { exact: false }).first().waitFor()
  const text = await page.locator('main, body').first().innerText()
  for (const part of [/today.s activity/i, /your week/i, /nutrition/i]) if (!part.test(text)) throw new Error(`missing ${part}`)
  return 'greeting, activity, today’s workout, week, nutrition'
})

await step(page, 'AI Coach (offline rules)', 'No gym today → workout card → Use this workout', async () => {
  await page.goto(`${APP}/coach`)
  await settled(page)
  const reply = await ask(page, "I don't have access to the gym today")
  if (!(await reply.getByText('Local answer').count())) throw new Error('not labelled Local answer')
  await reply.getByRole('button', { name: 'Use this workout' }).click()
  await page.waitForTimeout(800)
  return 'labelled “Local answer”; proposal confirmed by the user'
})
await step(page, 'Workout confirmation', 'Confirmed Coach workout appears on Home after reload', async () => {
  await page.goto(`${APP}/`)
  await settled(page)
  await page.reload()
  await settled(page)
  await page.getByText(GREETING).first().waitFor()
  const text = await page.locator('body').innerText()
  if (/REST DAY/.test(text)) throw new Error('Home still shows a rest day')
  return 'today’s workout replaced after the user confirmed'
})
await step(page, 'Workout generation', 'Calisthenics session', async () => {
  const box = await builder(page)
  await chip(box, 'Standard plan').click()
  await chip(box, 'Calisthenics').click()
  const title = await sessionTitle(box)
  if (!/calisthenics/i.test(title)) throw new Error(`title was "${title}"`)
  await box.locator('h3').first().scrollIntoViewIfNeeded()
  return title
})
await step(page, 'Workout generation', 'Resistance Tube session', async () => {
  const box = await builder(page)
  await chip(box, 'Standard plan').click()
  await chip(box, 'Resistance Tube').click()
  await chip(box, '15 lb').click()
  await chip(box, 'Factory grips').click()
  const title = await sessionTitle(box)
  if (!/tube/i.test(title)) throw new Error(`title was "${title}"`)
  const body = await box.innerText()
  if (!/15 lb/.test(body)) throw new Error('owned rating not shown')
  await box.locator('h3').first().scrollIntoViewIfNeeded()
  return `${title}; owned 15 lb tube with factory grips`
})
let beastTitle = ''
await step(page, 'Beast Mode', 'Home Beast preset (home + calisthenics + tube)', async () => {
  const box = await builder(page)
  await box.locator('summary').filter({ hasText: 'Beast Mode presets' }).click()
  await chip(box, 'Home Beast').click()
  if (!(await box.getByText('Beast Mode · choose one or combine').count())) throw new Error('Beast Mode label missing')
  beastTitle = await sessionTitle(box)
  if (!/beast/i.test(beastTitle)) throw new Error(`title was "${beastTitle}"`)
  await box.locator('h3').first().scrollIntoViewIfNeeded()
  return beastTitle
})
await step(page, 'Workout confirmation', 'Start, log every set and finish the Beast session', async () => {
  const box = await builder(page)
  await box.getByRole('button', { name: 'Start this session' }).click()
  await page.waitForURL('**/session')
  await page.getByRole('button', { name: /^Mark .* set \d+ done$/ }).first().waitFor({ timeout: 30_000 })
  const open = page.locator('button[aria-pressed="false"][aria-label^="Mark "]')
  let n = 0
  while ((await open.count()) && n < 80) { await open.first().click(); n++ }
  if (!n) throw new Error('no sets to mark')
  await page.getByRole('button', { name: 'Finish' }).click()
  await page.getByText(/saved to your history/i).waitFor()
  return `${n} sets logged`
})
await step(page, 'Progress tracking', 'Progress shows the finished workout', async () => {
  await page.goto(`${APP}/progress`)
  await settled(page)
  await page.getByRole('button', { name: 'workouts', exact: true }).click()
  await page.locator('button[aria-expanded]').first().waitFor()
  return 'history lists the session'
})

await step(page, 'Memory and personalisation', 'Remember a dislike, visible under Privacy', async () => {
  await page.goto(`${APP}/coach`)
  await settled(page)
  const reply = await ask(page, 'Remember that I dislike burpees')
  const confirm = reply.getByRole('button').filter({ hasText: /^(Remember|Save|Add|Use|Apply|Avoid)/ }).first()
  if (await confirm.count()) await confirm.click()
  await page.getByRole('button', { name: 'Privacy' }).click()
  const sheet = page.getByRole('dialog').last()
  await sheet.waitFor()
  const text = await sheet.innerText()
  if (!/burpee/i.test(text)) throw new Error('memory not listed')
  return 'stored on the user’s side, deletable in Privacy'
})
await step(page, 'AI Coach (consent)', 'Allow the external AI service in Privacy', async () => {
  const sheet = page.getByRole('dialog').last()
  const toggle = sheet.getByRole('switch', { name: 'Allow an external AI service' })
  if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click()
  await page.waitForTimeout(800)
  if ((await toggle.getAttribute('aria-checked')) !== 'true') throw new Error('consent did not stick')
  return 'consent recorded on the server'
})
await page.getByRole('button', { name: 'Close' }).click().catch(() => {})

const gateway = await fetch(`${API}/functions/v1/coach`).then((r) => r.status).catch(() => 0)
if (!stub) skip('AI Coach (gateway)', 'Open question through the gateway', 'port 54431 busy: stub not started')
else {
  await step(page, 'AI Coach (gateway)', 'Open question through gateway + OpenAI-compatible adapter (synthetic stub)', async () => {
    await page.goto(`${APP}/coach`)
    await settled(page)
    // The Coach checks the gateway when it opens; a question sent before that check finishes is answered offline.
    await page.getByText('AI gateway ready', { exact: false }).first().waitFor({ timeout: 30_000 })
    const reply = await ask(page, 'tell me about foam rolling for beginners')
    const text = await reply.innerText()
    if (!text.includes(STUB_TEXT.slice(0, 40))) throw new Error(`no stub answer (gateway ${gateway}); got: ${text.slice(0, 160)}`)
    if (!/AI answer/.test(text)) throw new Error('not labelled as an AI answer')
    const last = stub.seen.at(-1)
    if (!last || last.schema !== 'coach_reply' || last.strict !== true || last.auth !== 'present') throw new Error(`unexpected request shape ${JSON.stringify(last)}`)
    return `answered by the stub through the real gateway; request used strict JSON schema "coach_reply"; ${stub.seen.length} provider call(s)`
  })
}
await step(page, 'Offline fallback', 'Network off: Coach still answers locally', async () => {
  await a.context.setOffline(true)
  const reply = await ask(page, 'Replace the last two exercises')
  await a.context.setOffline(false)
  if (!(await reply.getByText('Local answer').count())) throw new Error('no local answer while offline')
  return 'answered from local rules with the network disabled'
})
await step(page, 'Safety', 'Chest-tightness prompt gets the safety reply, nothing sent', async () => {
  const calls = stub?.seen.length ?? 0
  const reply = await ask(page, 'My chest feels tight when I exercise')
  const text = await reply.innerText()
  if (!/emergency|doctor|medical|stop/i.test(text)) throw new Error(`no safety reply: ${text.slice(0, 160)}`)
  if ((stub?.seen.length ?? 0) !== calls) throw new Error('the safety question reached the provider')
  return 'fixed safety answer; provider not called'
})
await step(page, 'Sync', 'Sign out and in again: workout history returns from the database', async () => {
  await page.goto(`${APP}/profile`)
  await settled(page)
  await page.getByRole('button', { name: 'Log out', exact: true }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Log out', exact: true }).click()
  await page.goto(`${APP}/auth/login`)
  await page.getByRole('button', { name: 'Skip intro' }).click({ timeout: 4000 }).catch(() => {})
  await page.getByLabel('Email').fill(emailA)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in', exact: true }).click()
  await page.getByText(GREETING).first().waitFor()
  await page.goto(`${APP}/progress`)
  await settled(page)
  await page.getByRole('button', { name: 'workouts', exact: true }).click()
  await page.locator('button[aria-expanded]').first().waitFor()
  return 'history present after a fresh sign-in'
})

const b = await newPage()
await step(b.page, 'Authentication', 'Second account is isolated from the first', async () => {
  const emailB = emailFor('b')
  await signUp(b.page, emailB)
  await b.page.goto(await confirmationLink(emailB))
  await onboard(b.page, 'Walkthrough B')
  await b.page.goto(`${APP}/progress`)
  await settled(b.page)
  await b.page.getByRole('button', { name: 'workouts', exact: true }).click()
  await b.page.waitForTimeout(1500)
  if (await b.page.locator('button[aria-expanded]').count()) throw new Error('account B sees workouts')
  return 'account B sees no workouts of account A'
})

await browser.close()
stub?.server.close()
const passed = results.filter((r) => r.ok === true).length
const failed = results.filter((r) => r.ok === false).length
writeFileSync(`${OUT}/results.json`, JSON.stringify({ run, app: APP, passed, failed, results }, null, 2))
writeFileSync(`${OUT}/summary.md`, [
  `# App walkthrough (${new Date().toISOString()})`, '',
  `Local stack, synthetic accounts. ${passed} passed, ${failed} failed, ${results.length - passed - failed} skipped.`, '',
  '| Area | Step | Result | Detail | Screenshot |', '| --- | --- | --- | --- | --- |',
  ...results.map((r) => `| ${r.area} | ${r.name} | ${r.ok === true ? 'pass' : r.ok === false ? '**FAIL**' : 'skipped'} | ${String(r.note).replaceAll('|', '/')} | ${r.file ?? ''} |`),
  '',
].join('\n'))
console.log(`\n${passed} passed, ${failed} failed. Output in ${OUT}/`)
process.exit(failed ? 1 : 0)
