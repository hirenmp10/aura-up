// Friends-only site, end to end on this machine: the app built for the Cloudflare gateway, the real Pages Functions
// bundle running in workerd with a local D1 database, and a local stand-in for Cloudflare Access in front of both.
// Nothing is deployed and nothing leaves the machine.
//
// What is real here: the app, the gateway code as Wrangler bundles it for Pages, D1 (SQLite in workerd), the Access
// token checks (RS256 tokens signed by a test key and fetched from a test certs address).
// What is a stand-in, and labelled so: Cloudflare Access itself (a local sign-in page instead of the email one-time
// code; Access's own protection is proven only by the deploy workflow's gate), and the AI provider: a declared
// simulation (AI_SIMULATED=true), so every answer must show "Simulated AI answer (test stand-in)" and never "AI
// answer". Nothing in this test is evidence of a live AI; only [evidence private] on the hosted site is.
//
// On an emulated Pixel 7 it checks:
//   1. a visitor without a session is sent to the sign-in page, for the app and for /api;
//   2. an invited friend signs in, finishes onboarding and sees their account (email, usage, privacy) in Profile;
//   3. nothing reaches the provider without consent; with consent the answer is labelled as simulated and the
//      request carries the synthetic training context, and today's usage goes up;
//   4. the owner sees everyone's usage and pauses the AI; the friend then gets the app's own answer, labelled;
//   5. "Delete my AI records" clears the server's consent and switches sharing off on the device;
//   6. an expired session shows "sign in again"; a token for an email that isn't invited shows "not on the invite
//      list"; signing out works;
//   7. no page error, no Content-Security-Policy violation, no sideways scrolling.
//
//   node scripts/e2e/friends-site.mjs   (SKIP_BUILD=1 to reuse a Cloudflare dist/, CHROMIUM_PATH=... for another browser)
// Output: walkthrough-output/friends-site/ (screenshots, results.json), git-ignored.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'
import { chromium, devices } from 'playwright'
import { buildFunctions, migrate, testAccess } from '../cloudflare/local-stack.mjs'

const OUT = process.env.OUT_DIR ?? 'walkthrough-output/friends-site'
const PORT = 4187
const ORIGIN = `http://127.0.0.1:${PORT}`
const DIST = resolve('dist')
// The gateway only accepts an https app origin. The local stand-in edge serves http, so it presents the site's own
// https origin to the gateway (any other Origin is passed on unchanged and refused, as on the hosted site).
const SITE = 'https://aura-up.pages.dev'
const FRIEND = 'friend@example.com', OWNER = 'owner@example.com', STRANGER = 'stranger@example.com'
const STUB_TEXT = 'Synthetic stand-in reply (not a real AI): keep sessions short and enjoyable this week.'
mkdirSync(OUT, { recursive: true })

if (!process.env.SKIP_BUILD) {
  const env = { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', VITE_AI_GATEWAY: 'cloudflare' }
  const b = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'build', '--logLevel', 'error'], { stdio: 'inherit', env })
  if (b.status !== 0) process.exit(b.status ?? 1)
}
if (!readFileSync(join(DIST, 'index.html'), 'utf8').includes('<title>Aura-Up</title>')) throw new Error('build the app first')

// --- Static assets the way Pages serves them: files, then index.html; the "/*" headers from dist/_headers. ---
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain', '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.webp': 'image/webp' }
const siteHeaders = (() => {
  const lines = readFileSync(join(DIST, '_headers'), 'utf8').split('\n')
  const at = lines.findIndex((l) => l.trim() === '/*')
  const out = {}
  for (const l of lines.slice(at + 1)) {
    if (!/^\s+\S/.test(l)) break
    const [k, ...v] = l.trim().split(':')
    out[k.trim()] = v.join(':').trim()
  }
  return out
})()
function asset(request) {
  const path = decodeURIComponent(new URL(request.url).pathname)
  let file = normalize(join(DIST, path))
  if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory() || path === '/_headers') file = join(DIST, 'index.html')
  return new Response(readFileSync(file), { headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', ...siteHeaders } })
}

// --- The gateway in workerd, with a declared simulation as its provider. ---
const { Miniflare, options } = await buildFunctions()
const access = await testAccess()
const provider = { calls: 0, lastBody: '' }
const mf = new Miniflare({
  ...options,
  bindings: {
    AI_ENABLED: 'true', AI_PROVIDER: 'groq', AI_API_KEY: 'test-not-a-key', AI_MODEL: 'stand-in-model', AI_SIMULATED: 'true', AI_BASE_URL: 'http://127.0.0.1:54431/v1',
    ACCESS_TEAM_DOMAIN: access.team, ACCESS_AUD: access.aud, BETA_EMAILS: FRIEND, OWNER_EMAILS: OWNER, APP_ORIGIN: SITE, AI_PER_DAY: '10',
  },
  serviceBindings: { ASSETS: asset },
  outboundService: async (req) => {
    if (req.url === access.certs) return Response.json({ keys: [access.jwk] })
    if (req.url.endsWith('/chat/completions')) {
      provider.calls++
      provider.lastBody = await req.text()
      const content = JSON.stringify({ text: STUB_TEXT, followUps: ['What did you train yesterday?'], actions: [] })
      return Response.json({ id: 'stub', model: 'stand-in-model', choices: [{ finish_reason: 'stop', message: { content } }], usage: { total_tokens: 40 } })
    }
    return new Response('blocked', { status: 599 })
  },
})
await migrate(mf)

// --- A local stand-in for Cloudflare Access: every request needs a session, or it is sent to the sign-in page. ---
const sessions = new Map() // id -> email
let next = 0
const cookieOf = (req) => /(?:^|;\s*)CF_Authorization=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1]
const page = (title, body) => `<!doctype html><meta name=viewport content="width=device-width"><title>${title}</title><body style="font-family:sans-serif;padding:24px"><h1>${title}</h1>${body}`
const server = createServer(async (req, res) => {
  const url = new URL(req.url, ORIGIN)
  if (url.pathname === '/cdn-cgi/access/login') {
    if (req.method === 'POST') {
      let raw = ''
      for await (const c of req) raw += c
      const email = new URLSearchParams(raw).get('email')?.trim().toLowerCase() ?? ''
      // The Access policy: invited emails only. Anyone else never reaches the app.
      if (email !== FRIEND && email !== OWNER) return res.writeHead(403, { 'content-type': 'text/html' }).end(page('That email is not invited', ''))
      const id = `s${++next}`
      sessions.set(id, email)
      return res.writeHead(302, { location: url.searchParams.get('redirect') || '/', 'set-cookie': `CF_Authorization=${id}; Path=/; HttpOnly; SameSite=Lax` }).end()
    }
    return res.writeHead(200, { 'content-type': 'text/html' }).end(page('Sign in (local stand-in for Cloudflare Access)',
      `<form method=post><label>Email <input name=email type=email></label> <button>Send me a code</button></form>`))
  }
  if (url.pathname === '/cdn-cgi/access/logout') {
    return res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'CF_Authorization=; Path=/; Max-Age=0' }).end(page('You are signed out', ''))
  }
  const email = sessions.get(cookieOf(req))
  if (!email) return res.writeHead(302, { location: `/cdn-cgi/access/login?redirect=${encodeURIComponent(url.pathname + url.search)}` }).end()
  let body
  if (!['GET', 'HEAD'].includes(req.method)) { const chunks = []; for await (const c of req) chunks.push(c); body = Buffer.concat(chunks) }
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !['host', 'cookie', 'connection'].includes(k)))
  headers['cf-access-jwt-assertion'] = await access.token({ email })
  if (headers.origin === ORIGIN) headers.origin = SITE
  const r = await mf.dispatchFetch(`${SITE}${url.pathname}${url.search}`, { method: req.method, headers, body })
  const out = {}
  r.headers.forEach((v, k) => { out[k] = v })
  res.writeHead(r.status, out).end(Buffer.from(await r.arrayBuffer()))
})
await new Promise((r) => server.listen(PORT, '127.0.0.1', r))

// --- The walkthrough ---
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`) }
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const problems = []
async function device() {
  const context = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block', reducedMotion: 'reduce' })
  const p = await context.newPage()
  p.on('pageerror', (e) => problems.push(`page error: ${e.message}`))
  p.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) problems.push(`CSP: ${m.text()}`) })
  return { context, page: p }
}
const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}.png`, fullPage: true })
const noSideways = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
async function signIn(p, email) {
  await p.getByLabel('Email').fill(email)
  await p.getByRole('button', { name: 'Send me a code' }).click()
}
async function onboard(p) {
  await p.getByRole('button', { name: 'Get started' }).click()
  await p.locator('input[type=text], input:not([type])').first().fill('Test Friend')
  for (let i = 0; i < 5; i++) await p.getByRole('button', { name: 'Continue', exact: true }).click()
  await p.getByRole('button', { name: 'Start training' }).click()
  await p.getByText(/^Good (morning|afternoon|evening)\b/i).first().waitFor()
}
const account = (p) => p.locator('#friends-account')
// The chat list ends with an empty scroll anchor, so only messages with text count.
const messages = (p) => p.locator('[aria-live=polite] > div').evaluateAll((all) => all.map((d) => d.innerText.trim()).filter(Boolean))
async function ask(p, question) {
  const before = (await messages(p)).length
  await p.getByLabel('Ask the coach').fill(question)
  await p.getByRole('button', { name: 'Send' }).click()
  // Done when a new coach message carries its source label.
  await p.waitForFunction((n) => {
    const all = [...document.querySelectorAll('[aria-live=polite] > div')].map((d) => d.innerText.trim()).filter(Boolean)
    return all.length >= n + 2 && /Local answer|AI answer|test stand-in|offline/i.test(all[all.length - 1])
  }, before, { timeout: 20_000 }).catch(async (e) => {
    const texts = await messages(p)
    throw new Error(`no labelled answer to "${question}"; ${before} → ${texts.length} messages; last: ${JSON.stringify(texts.at(-1))}`, { cause: e })
  })
  return (await messages(p)).at(-1)
}

let exitCode = 1
try {
  // 1. Without a session, the app and its API send the visitor to sign in.
  const anon = await fetch(`${ORIGIN}/`, { redirect: 'manual' })
  const anonApi = await fetch(`${ORIGIN}/api/me`, { redirect: 'manual' })
  check('a visitor without a session is sent to sign in, for the app and for /api', anon.status === 302 && anonApi.status === 302 && (anonApi.headers.get('location') ?? '').startsWith('/cdn-cgi/access/login'))

  // 2. The invited friend signs in and onboards with synthetic data.
  const a = await device()
  await a.page.goto(ORIGIN)
  await signIn(a.page, FRIEND)
  await onboard(a.page)
  check('an invited friend signs in and finishes onboarding (synthetic profile)', true)
  await a.page.goto(`${ORIGIN}/profile`)
  await a.page.getByText('Friends-only beta.').waitFor()
  const card = await account(a.page).innerText()
  check('Profile shows the signed-in email, the friends-only notice and where data lives', card.includes(FRIEND) && /stay in this browser, on this device/.test(card))
  check('Profile shows today\'s AI usage', /AI Coach: 0 of 10 questions used today/.test(card), card.match(/AI Coach:[^\n]*/)?.[0])
  check('a friend sees no owner controls', !card.includes('Owner controls'))
  check('Profile fits a phone screen', await noSideways(a.page))
  await shot(a.page, '1-account')

  // 3. Consent, then a labelled answer.
  await a.page.goto(`${ORIGIN}/coach`)
  const mode = a.page.getByTestId('coach-mode')
  await mode.getByText(/An AI is available if you allow it/).waitFor()
  check('before consent the Coach says answers are offline and how to allow AI', true)
  // An open, reasoning question with no recorded facts to answer it locally.
  const QUESTION = 'Design a strategy to keep my training enjoyable and consistent'
  const local = await ask(a.page, QUESTION)
  check('without consent nothing reaches the provider', provider.calls === 0 && !local.includes('Simulated AI answer'), local.split('\n').at(-1))
  await a.page.getByRole('button', { name: 'Privacy' }).click()
  const toggle = a.page.getByRole('dialog').last().getByRole('switch', { name: 'Allow an external AI service' })
  await toggle.click()
  await a.page.waitForFunction(() => document.querySelector('[role=switch][aria-checked=true]'))
  await a.page.getByRole('dialog').last().getByRole('button', { name: 'Close' }).click()
  await mode.getByText(/^Connected/).waitFor()
  const answered = await ask(a.page, QUESTION)
  check('with consent the stand-in answers, labelled as a simulation and never as "AI answer"', answered.includes(STUB_TEXT) && answered.includes('Simulated AI answer (test stand-in)') && !/(^|\n)AI answer/.test(answered), answered.split('\n').at(-1))
  check('the request carried the synthetic training context (personalisation)', provider.calls === 1 && /Test Friend|equipment|goal/i.test(provider.lastBody) && provider.lastBody.includes('enjoyable and consistent'))
  check('the provider key never reaches the browser', !(await a.page.content()).includes('test-not-a-key'))
  await shot(a.page, '2-coach-simulated')
  await a.page.goto(`${ORIGIN}/profile`)
  await a.page.getByText(/AI Coach: 1 of 10 questions used today/).waitFor()
  check('today\'s usage goes up after a question', true)

  // 4. The owner pauses the AI for everyone.
  const o = await device()
  await o.page.goto(`${ORIGIN}/profile`)
  await signIn(o.page, OWNER)
  await onboard(o.page)
  await o.page.goto(`${ORIGIN}/profile`)
  await o.page.getByText('Owner controls').waitFor()
  check('the owner sees everyone\'s usage', /Everyone today: 1 of 40 AI questions/.test(await account(o.page).innerText()))
  await o.page.getByRole('switch', { name: 'AI Coach for everyone' }).click()
  await o.page.getByRole('dialog').last().getByRole('button', { name: 'Pause AI' }).click()
  await o.page.getByText(/paused for everyone/).waitFor()
  await shot(o.page, '3-owner-paused')
  await a.page.goto(`${ORIGIN}/coach`)
  const paused = await ask(a.page, 'Design a strategy to keep my training enjoyable on busy weeks')
  check('while paused the friend gets the app\'s own answer, not an AI label, and the provider is not called', provider.calls === 1 && !paused.includes('Simulated AI answer') && !/(^|\n)AI answer/.test(paused), paused.split('\n').at(-1))
  await shot(a.page, '4-friend-while-paused')
  await o.page.getByRole('switch', { name: 'AI Coach for everyone' }).click()
  await o.page.getByText(/on again for everyone/).waitFor()
  check('the owner turns it back on', true)

  // 5. Deleting the friend's server records.
  await a.page.goto(`${ORIGIN}/profile`)
  await a.page.getByRole('button', { name: 'Delete my AI records' }).click()
  await a.page.getByRole('dialog').last().getByRole('button', { name: 'Delete', exact: true }).click()
  await a.page.getByText(/deleted/i).first().waitFor()
  const me = await a.page.evaluate(async () => (await fetch('/api/me')).json())
  check('deleting clears the server\'s consent; this month\'s count stays', me.consent?.latest === null && me.usage?.today === 1, JSON.stringify({ latest: me.consent?.latest, today: me.usage?.today }))
  await a.page.goto(`${ORIGIN}/coach`)
  await mode.getByText(/An AI is available if you allow it/).waitFor()
  check('and switches AI sharing off on this device', true)

  // 6. Expired session, a token for an email that isn't invited, sign out.
  sessions.clear()
  await a.page.goto(`${ORIGIN}/coach`).catch(() => {})
  // A full reload is sent to the sign-in page, like Access; the app's own requests see the same redirect.
  check('an expired session sends a reload to sign in', a.page.url().includes('/cdn-cgi/access/login'))
  const e = await device()
  await e.page.goto(ORIGIN)
  await signIn(e.page, FRIEND)
  await onboard(e.page)
  await e.page.goto(`${ORIGIN}/profile`)
  await e.page.getByText('Friends-only beta.').waitFor()
  await e.page.getByRole('link', { name: 'Coach' }).first().click()
  await e.page.getByTestId('coach-mode').waitFor()
  await e.page.getByRole('link', { name: 'Home' }).first().click()
  sessions.clear()
  // In-app navigation (no reload): the Coach checks the gateway, gets Access's redirect and says so.
  await e.page.getByRole('link', { name: 'Coach' }).first().click()
  await e.page.getByTestId('coach-mode').getByText(/sign-in has expired/).waitFor({ timeout: 15_000 })
  check('after the session expires, the Coach says so and offers "Sign in again"', await e.page.getByRole('button', { name: 'Sign in again' }).isVisible())
  // A screen not loaded yet: Access answers its script file with the sign-in redirect too.
  await e.page.getByRole('link', { name: 'Nutrition' }).first().click()
  await e.page.getByRole('heading', { name: 'Sign in again' }).waitFor({ timeout: 15_000 })
  check('a screen that can\'t load after expiry asks to sign in again, not "Aura-Up was updated"', !(await e.page.getByText('Aura-Up was updated').count()))
  await shot(e.page, '5-expired')
  const id = `s${++next}`
  sessions.set(id, STRANGER) // as if Access were misconfigured and let an uninvited email through
  const s = await device()
  await s.context.addCookies([{ name: 'CF_Authorization', value: id, url: ORIGIN }])
  await s.page.goto(ORIGIN)
  await onboard(s.page)
  await s.page.goto(`${ORIGIN}/profile`)
  await s.page.getByText(/isn’t on the invite list/).waitFor()
  const strangerAsk = await s.page.evaluate(async () => (await fetch('/api/coach', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version: 1, question: 'hi', history: [], context: {} }) })).status)
  check('if Access ever let an uninvited email through, the gateway still refuses it and the app says why', strangerAsk === 401)
  await shot(s.page, '6-not-invited')
  await s.page.getByRole('link', { name: 'Sign out' }).click()
  await s.page.getByText('You are signed out').waitFor()
  check('Sign out ends the Access session', true)

  check('no page error and no Content-Security-Policy violation', problems.length === 0, problems.slice(0, 3).join(' | '))
  exitCode = results.every((r) => r.ok) ? 0 : 1
} catch (err) {
  check('walkthrough completed', false, err?.message?.split('\n').slice(0, 4).join(' / '))
} finally {
  writeFileSync(`${OUT}/results.json`, JSON.stringify({ note: 'Local only. AI answers came from a declared stand-in; nothing here is evidence of a live AI.', results }, null, 2))
  await browser.close()
  await mf.dispose()
  server.close()
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} friends-site checks passed (local; simulated provider)`)
  process.exit(exitCode)
}
