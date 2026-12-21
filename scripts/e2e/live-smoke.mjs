// Live AI smoke test: one synthetic account, one Coach question, through the real app, gateway and provider.
//
//   APP_URL=... SUPABASE_URL=... SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/e2e/live-smoke.mjs
//
// What it checks, in order:
//   1. the Coach gateway reports a configured provider and model (GET, no AI request)
//   2. a synthetic, confirmed account signs in to the app (created with the service key; deleted at the end)
//   3. AI consent is switched on in Privacy and recorded on the server
//   4. one workout question is answered by the AI (labelled "AI answer"), with a valid workout card
//   5. the card is confirmed, and the workout is still there after a reload and on a second device
//   6. consent is withdrawn: the app sends no further AI request, and the server refuses one with no_consent
//
// REAL or SIMULATED: decided only by what the gateway reports. A model whose name starts with "synthetic-"
// is the local stub (SIMULATED). Anything else is a REAL provider, and then:
//   * LIVE_SMOKE_CONFIRM=one-real-request is required, or the run stops before any AI request;
//   * a provider not on the free list in live-smoke-lib.mjs (Anthropic, OpenRouter, any other) needs LIVE_SMOKE_ALLOW_PAID=yes;
//   * at most ONE request may reach the Coach endpoint. A second one is blocked in the browser and fails the run;
//   * a ledger (LIVE_SMOKE_LEDGER, default live-smoke-output/ledger.json) refuses a second REAL run within 24 hours
//     unless LIVE_SMOKE_AGAIN=yes.
// Synthetic data only. The output never contains a password, key, token or the account's email.
// Output: live-smoke-output/ (results.json, summary.md, screenshots), git-ignored.
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright'
import { classify, MAX_AI_REQUESTS, realRunBlock } from './live-smoke-lib.mjs'

const need = (name) => {
  const v = process.env[name]
  if (!v) { console.error(`${name} is not set.`); process.exit(2) }
  return v.replace(/\/+$/, '')
}
const APP = need('APP_URL')
const API = need('SUPABASE_URL')
const ANON = need('SUPABASE_ANON_KEY')
const SERVICE = need('SUPABASE_SERVICE_ROLE_KEY')
const OUT = process.env.OUT_DIR ?? 'live-smoke-output'
const LEDGER = process.env.LIVE_SMOKE_LEDGER ?? join(OUT, 'ledger.json')
const QUESTION = 'I can’t get to the gym today. Give me a 20 minute home workout.'
const WITHDRAWN_QUESTION = 'Any tips to keep training enjoyable this week?'
mkdirSync(OUT, { recursive: true })

const results = []
const record = (name, ok, note = '') => { results.push({ name, ok, note }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${note ? ` · ${note}` : ''}`) }
const run = Date.now().toString(36) + randomBytes(3).toString('hex')
const email = `smoke-${run}@example.test`
const password = `${randomBytes(15).toString('base64url')}aA1!`
const options = { auth: { persistSession: false, autoRefreshToken: false } }
const admin = createClient(API, SERVICE, options)

async function main() {
  let label = { mode: 'NOT CONFIGURED' }
  // 2. Synthetic account, confirmed, and allowed through the friends-only list for the length of the run.
  await admin.from('signup_allowlist').upsert({ email })
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (created.error) throw new Error(`could not create the synthetic account (${created.error.status ?? ''} ${created.error.code ?? ''})`)
  const userId = created.data.user.id
  try {
    const api = createClient(API, ANON, options)
    const signIn = await api.auth.signInWithPassword({ email, password })
    if (signIn.error) throw new Error('synthetic account could not sign in')
    const token = signIn.data.session.access_token
    // 1. Gateway status. A signed-in GET is answered by the function itself and never reaches the provider.
    label = classify(await fetch(`${API}/functions/v1/coach`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json()).catch(() => null))
    record('gateway reports a provider', label.mode !== 'NOT CONFIGURED', label.mode === 'NOT CONFIGURED' ? 'AI is not configured on the gateway' : `${label.mode} · ${label.provider} · ${label.model}`)
    if (label.mode === 'NOT CONFIGURED') return label

    const ledger = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : { realRuns: [] }
    if (label.mode === 'REAL') {
      const block = realRunBlock(label, process.env, ledger)
      if (block) { record('real request allowed', false, block); return label }
      ledger.realRuns.push({ at: new Date().toISOString(), provider: label.provider, model: label.model })
      mkdirSync(dirname(LEDGER), { recursive: true })
      writeFileSync(LEDGER, JSON.stringify(ledger, null, 2))
    }

    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
    const coachPosts = { sent: 0, blocked: 0, responses: [], pending: [] }
    const device = async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
      // Budget guard: every Coach POST is counted; any beyond the budget is stopped before it leaves the browser.
      await context.route('**/functions/v1/coach', (route) => {
        if (route.request().method() === 'POST') {
          if (coachPosts.sent >= MAX_AI_REQUESTS) { coachPosts.blocked++; return route.abort('blockedbyclient').catch(() => {}) }
          coachPosts.sent++
        }
        return route.continue().catch(() => {})
      })
      context.on('response', (response) => {
        if (!response.url().endsWith('/functions/v1/coach') || response.request().method() !== 'POST') return
        coachPosts.pending.push(response.json().catch(() => null).then((body) => coachPosts.responses.push({ status: response.status(), body })))
      })
      const page = await context.newPage()
      page.setDefaultTimeout(30_000)
      return { context, page }
    }
    const shot = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`) }).catch(() => {})
    const logIn = async (page) => {
      await page.goto(`${APP}/auth/login`)
      await page.getByRole('button', { name: 'Skip intro' }).click({ timeout: 3000 }).catch(() => {})
      await page.getByLabel('Email').fill(email)
      await page.getByLabel('Password', { exact: true }).fill(password)
      await page.getByRole('button', { name: 'Log in', exact: true }).click()
    }
    const settled = (page) => page.waitForFunction(() => !document.body.innerText.includes('TRAIN WITH INTENT'), null, { timeout: 30_000 })

    try {
      const a = await device()
      await logIn(a.page)
      await a.page.getByRole('button', { name: 'Get started' }).click()
      await a.page.locator('input[type=text], input:not([type])').first().fill('Smoke Test')
      for (let i = 0; i < 5; i++) await a.page.getByRole('button', { name: 'Continue', exact: true }).click()
      await a.page.getByRole('button', { name: 'Start training' }).click()
      await a.page.getByText(/^Good (morning|afternoon|evening)\b/i).first().waitFor()
      record('synthetic account signs in and completes onboarding', true)

      // 3. Consent
      await a.page.goto(`${APP}/coach`)
      await settled(a.page)
      await a.page.getByRole('button', { name: 'Privacy' }).click()
      const toggle = a.page.getByRole('dialog').last().getByRole('switch', { name: 'Allow an external AI service' })
      if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click()
      await a.page.waitForTimeout(1000)
      const consent = await admin.from('ai_consent_records').select('granted').eq('user_id', userId).order('id', { ascending: false }).limit(1)
      record('consent is recorded on the server', consent.data?.[0]?.granted === true)
      await a.page.getByRole('button', { name: 'Close' }).click().catch(() => {})
      await a.page.reload()
      await settled(a.page)
      await a.page.getByText('AI gateway ready').first().waitFor()

      // 4. One question
      const items = a.page.locator('[aria-live=polite] > div.flex')
      const before = await items.count()
      await a.page.getByLabel('Ask the coach').fill(QUESTION)
      await a.page.getByRole('button', { name: 'Send' }).click()
      await a.page.waitForFunction((n) => document.querySelectorAll('[aria-live=polite] > div.flex').length >= n + 2, before, { timeout: 60_000 })
      await a.page.getByText('Thinking…').waitFor({ state: 'detached', timeout: 60_000 }).catch(() => {})
      const reply = items.last()
      const text = await reply.innerText()
      await shot(a.page, '1-ai-answer')
      await Promise.all(coachPosts.pending)
      const served = coachPosts.responses[0]
      record('exactly one request reached the Coach endpoint', coachPosts.sent === 1 && coachPosts.blocked === 0, `sent ${coachPosts.sent}, blocked ${coachPosts.blocked}`)
      record('the gateway answered with a validated reply', served?.status === 200 && typeof served.body?.text === 'string' && Array.isArray(served.body?.actions),
        served ? `HTTP ${served.status}${served.body?.error ? ` · ${served.body.error}` : ''}` : 'no response')
      record('the app labels it as an AI answer', /AI answer/.test(text), (text.match(/AI answer[^\n]*/) ?? [''])[0])
      const card = a.page.getByTestId('workout-card').last()
      const use = reply.getByRole('button', { name: 'Use this workout' })
      const names = (await card.locator('li p.font-semibold').allTextContents().catch(() => [])).map((t) => t.replace('↳ ', '').trim()).filter(Boolean)
      record('a valid workout card is offered', (await use.count()) === 1 && names.length > 0, names.join(', '))

      // 5. Accept, reload, second device
      await use.click()
      await a.page.getByText(/✓ Confirmed/).first().waitFor()
      await a.page.waitForTimeout(2500) // the sync engine pushes after a short quiet period
      await a.page.goto(`${APP}/`)
      await a.page.reload()
      await settled(a.page)
      await a.page.locator('h1').first().waitFor()
      const home = await a.page.locator('main').textContent()
      await shot(a.page, '2-home-after-reload')
      record('the accepted workout is on Home after a reload', names.length > 0 && names.every((n) => home.includes(n)))
      const b = await device()
      await logIn(b.page)
      await settled(b.page)
      await b.page.locator('h1').first().waitFor()
      await b.page.waitForTimeout(2500)
      const other = await b.page.locator('main').textContent()
      await shot(b.page, '3-second-device')
      record('the accepted workout is on a second device', names.length > 0 && names.every((n) => other.includes(n)))
      await b.context.close()

      // 6. Withdraw consent: no further AI request from the app, and the server refuses one.
      await a.page.goto(`${APP}/coach`)
      await settled(a.page)
      await a.page.getByRole('button', { name: 'Privacy' }).click()
      const off = a.page.getByRole('dialog').last().getByRole('switch', { name: 'Allow an external AI service' })
      if ((await off.getAttribute('aria-checked')) === 'true') await off.click()
      await a.page.waitForTimeout(1000)
      await a.page.getByRole('button', { name: 'Close' }).click().catch(() => {})
      const sentBefore = coachPosts.sent + coachPosts.blocked
      await a.page.getByLabel('Ask the coach').fill(WITHDRAWN_QUESTION)
      await a.page.getByRole('button', { name: 'Send' }).click()
      await a.page.getByText('Thinking…').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {})
      await a.page.waitForTimeout(1000)
      record('after withdrawal the app sends no AI request', coachPosts.sent + coachPosts.blocked === sentBefore)
      const direct = await fetch(`${API}/functions/v1/coach`, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ version: 1, question: WITHDRAWN_QUESTION, history: [], context: {} }),
      })
      const refusal = await direct.json().catch(() => ({}))
      record('the server refuses a direct request without consent', direct.status === 403 && refusal.error === 'no_consent', `HTTP ${direct.status} ${refusal.error ?? ''}`)
      await a.context.close()
    } finally {
      await browser.close()
    }
    return label
  } finally {
    // The synthetic account and everything it owns is removed (account deletion cascades), and so is its allowlist entry.
    const removed = await admin.auth.admin.deleteUser(userId)
    await admin.from('signup_allowlist').delete().eq('email', email)
    record('synthetic account removed', !removed.error)
  }
}

let label = { mode: 'NOT RUN' }
try {
  label = await main()
} catch (e) {
  record('run', false, String(e.message).split('\n')[0])
}
const passed = results.length > 0 && results.every((r) => r.ok)
const heading = label.mode === 'REAL' ? `REAL provider: ${label.provider} · ${label.model}` : label.mode === 'SIMULATED' ? `SIMULATED (local stub ${label.model}; no real AI)` : label.mode
writeFileSync(join(OUT, 'results.json'), JSON.stringify({ mode: label.mode, provider: label.provider, model: label.model, at: new Date().toISOString(), passed, results }, null, 2))
writeFileSync(join(OUT, 'summary.md'), [`# Live AI smoke test — ${heading}`, '', `Result: **${passed ? 'PASSED' : 'FAILED'}**`, '', '| Check | Result | Note |', '|---|---|---|',
  ...results.map((r) => `| ${r.name} | ${r.ok ? 'pass' : '**FAIL**'} | ${String(r.note).replaceAll('|', '/')} |`), ''].join('\n'))
console.log(`\n${heading}\nRESULT: ${passed ? 'PASSED' : 'FAILED'}`)
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, readFileSync(join(OUT, 'summary.md')), { flag: 'a' })
process.exitCode = passed ? 0 : 1
