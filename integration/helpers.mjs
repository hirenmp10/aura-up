// Shared by the real-stack suites. Everything comes from environment variables set by scripts/integration/run.mjs.
// Rule for this file: never put a password, token, key or email link into an error message or a log line.
import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { bare, extractLink, syntheticEmail } from '../scripts/integration/lib.mjs'

const need = (name) => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set. Run this through "npm run integration".`)
  return v
}

export const cfg = {
  api: need('IT_API_URL'), anon: need('IT_ANON_KEY'), service: need('IT_SERVICE_KEY'), mail: need('IT_MAIL_URL'),
  app: need('IT_APP_URL'), runId: need('IT_RUN_ID'), stateFile: need('IT_STATE'),
  passwordA: need('IT_PASSWORD_A'), passwordA2: need('IT_PASSWORD_A2'), passwordB: need('IT_PASSWORD_B'),
  // Suite 3 only: the provider stub's port and account C's password.
  stubPort: Number(process.env.IT_STUB_PORT ?? 0), passwordC: process.env.IT_PASSWORD_C ?? '',
}
export const emails = { a: syntheticEmail(cfg.runId, 'a'), b: syntheticEmail(cfg.runId, 'b'), c: syntheticEmail(cfg.runId, 'c'), d: syntheticEmail(cfg.runId, 'd') }

/** Values shared between the two suites (account ids). Lives in a temporary folder that is deleted after the run. */
export const state = {
  read: () => (existsSync(cfg.stateFile) ? JSON.parse(readFileSync(cfg.stateFile, 'utf8')) : {}),
  write: (patch) => writeFileSync(cfg.stateFile, JSON.stringify({ ...state.read(), ...patch }), { mode: 0o600 }),
}

const options = { auth: { persistSession: false, autoRefreshToken: false } }
export const anonClient = () => createClient(cfg.api, cfg.anon, options)
export const admin = createClient(cfg.api, cfg.service, options)

/** A signed-in API client for a synthetic account. */
export async function signedIn(email, password) {
  const client = anonClient()
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw new Error(`API sign-in failed for ${email}: ${error.status ?? ''} ${error.code ?? error.message}`)
  return { client, token: data.session.access_token, id: data.user.id }
}

export async function rejectedSignIn(email, password) {
  const { error } = await anonClient().auth.signInWithPassword({ email, password })
  return error
}

/** Calls an Edge Function directly. Returns status and parsed body only. */
export async function callFunction(name, { token, method = 'POST', body } = {}) {
  const res = await fetch(`${cfg.api}/functions/v1/${name}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
  })
  return { status: res.status, body: await res.json().catch(() => ({})) }
}

export const coachRequest = (question = 'Any ideas to keep training enjoyable?') => ({ version: 1, question, history: [], context: {} })

// ---- test inbox (Mailpit) ----------------------------------------------------------------------------------

export const mailbox = {
  clear: () => fetch(`${cfg.mail}/api/v1/messages`, { method: 'DELETE' }),
  /** The newest email to `to` whose subject matches, as { text, html }. Polls until it arrives. */
  async wait(to, subject, seconds = 60) {
    const until = Date.now() + seconds * 1000
    while (Date.now() < until) {
      const found = await (await fetch(`${cfg.mail}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json()
      const hit = (found.messages ?? []).find((m) => subject.test(m.Subject))
      if (hit) {
        const full = await (await fetch(`${cfg.mail}/api/v1/message/${hit.ID}`)).json()
        return { text: full.Text ?? '', html: full.HTML ?? '' }
      }
      await new Promise((r) => setTimeout(r, 1000))
    }
    throw new Error(`No email with a subject matching ${subject} reached the test inbox within ${seconds} s`)
  },
  /** The action link from an email. The link is a credential: it is returned, never printed. */
  async link(to, subject, path = '/auth/v1/verify') {
    const mail = await mailbox.wait(to, subject)
    const link = extractLink(mail.text, path) ?? extractLink(mail.html, path)
    if (!link) throw new Error(`The email to ${to} had no link containing ${path}`)
    return link
  },
}

// ---- database checks through the service key ---------------------------------------------------------------

/** Rows owned by a user, per table, for every public table that has a user_id column. */
export async function rowsOwnedBy(userId) {
  const spec = await (await fetch(`${cfg.api}/rest/v1/`, { headers: { apikey: cfg.service, authorization: `Bearer ${cfg.service}` } })).json()
  const tables = Object.entries(spec.definitions ?? {}).filter(([, d]) => d.properties?.user_id).map(([name]) => name)
  if (!tables.length) throw new Error('The REST API did not list any tables with a user_id column')
  const out = {}
  for (const t of tables) {
    const { count, error } = await admin.from(t).select('*', { count: 'exact', head: true }).eq('user_id', userId)
    if (error) throw new Error(`Counting ${t} failed: ${error.code ?? error.message}`)
    if (count) out[t] = count
  }
  return out
}

// ---- browser ------------------------------------------------------------------------------------------------

let browser
export async function openBrowser() {
  browser ??= await chromium.launch({ headless: process.env.IT_HEADED !== '1', ...(process.env.IT_CHROMIUM_PATH && { executablePath: process.env.IT_CHROMIUM_PATH }) })
  return browser
}
// The home greeting only. A bare /Good morning/ also matches the exercise "Bodyweight Good Morning" in today's workout.
export const GREETING = /^Good (morning|afternoon|evening)\b/i

export const closeBrowser = () => browser?.close()

/** A separate browser profile: its own storage, cookies and cache. */
export async function newProfile() {
  const context = await (await openBrowser()).newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  return { context, page }
}

/** Runs a browser step. On failure the error says where the page was (no query string) and what it showed. */
export async function step(page, label, fn) {
  try {
    return await fn()
  } catch (e) {
    const shown = await page.locator('body').innerText({ timeout: 2000 }).catch(() => '(unreadable)')
    throw new Error(`${label} failed: ${String(e.message).split('\n')[0]}\nPage: ${bare(page.url())}\nVisible: ${shown.replace(/\s+/g, ' ').slice(0, 500)}`)
  }
}

export async function skipIntro(page) {
  await page.getByRole('button', { name: 'Skip intro' }).click({ timeout: 4000 }).catch(() => {})
}

export async function login(page, email, password) {
  await page.goto(`${cfg.app}/auth/login`)
  await skipIntro(page)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Log in', exact: true }).click()
}

export async function logout(page) {
  await page.goto(`${cfg.app}/profile`)
  await page.getByRole('button', { name: 'Log out', exact: true }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Log out', exact: true }).click()
  await page.waitForURL('**/auth/login')
}

export async function finishOnboarding(page, name) {
  await page.getByRole('button', { name: 'Get started' }).click()
  await page.locator('input[type=text], input:not([type])').first().fill(name)
  // Step through however many onboarding steps there are; give up after 8 so a broken flow still fails.
  const start = page.getByRole('button', { name: 'Start training' })
  for (let i = 0; i < 8 && !(await start.isVisible()); i++) await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: 'Start training' }).click()
  await page.getByText(GREETING).first().waitFor()
}

/** The app's saved state for the signed-in account, read from the page's own storage. */
export async function savedState(page) {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('fitnessapp:v1:user:') && !k.endsWith(':unreadable'))
    return key ? { owner: key.slice('fitnessapp:v1:user:'.length), state: JSON.parse(localStorage.getItem(key)).state } : null
  })
}

export const shape = (workout) => ({
  order: workout.exercises.map((e) => e.exerciseId),
  linked: workout.exercises.map((e) => !!e.linked),
  plankSeconds: workout.exercises.find((e) => e.exerciseId === 'plank')?.sets.map((s) => s.reps),
  durationMin: workout.durationMin,
})
