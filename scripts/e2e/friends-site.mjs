// Friends-only site, end to end on this machine: the app built for the Cloudflare gateway, and the real Pages
// Functions bundle (the site-wide sign-in gate and the /api gateway) running in workerd with a local D1 database.
// Nothing is deployed and nothing leaves the machine.
//
// What is real here: the app, the gate and gateway code as Wrangler bundles it for Pages, D1 (SQLite in workerd), the
// Google ID token checks (RS256 tokens signed by a test key served at Google's certs address), the sessions,
// sign-out and the per-account data on the device.
// What is a stand-in, and labelled so: Google's sign-in library (accounts.google.com/gsi/client is answered by
// Playwright with a test button that returns a token signed by the test key; the real library and Google's account
// chooser are only exercised on the hosted site), and the AI provider: a declared simulation (AI_SIMULATED=true), so
// every answer must show "Simulated AI answer (test stand-in)" and never "AI answer". Nothing in this test is
// evidence of a live AI; only [evidence private] on the hosted site is.
//
// On an emulated Pixel 7 it checks:
//   1. a visitor without a session gets the sign-in page, a built file and /api get 401, and the app never loads;
//   2. an invited friend signs in with Google, finishes onboarding and sees their account (email, usage, privacy);
//   3. nothing reaches the provider without consent; with consent the answer is labelled as simulated and the
//      request carries the synthetic training context, and today's usage goes up;
//   4. the owner sees everyone's usage and pauses the AI; the friend then gets the app's own answer, labelled;
//   5. "Delete my AI records" clears the server's consent and switches sharing off on the device;
//   6. an ended session shows "sign in again"; a Google account that isn't invited is refused on the sign-in page;
//      "Sign out everywhere" ends the friend's other device; signing out returns to the sign-in page, and the next
//      account on the same browser never sees the previous account's data;
//   7. no page error, no Content-Security-Policy violation, no sideways scrolling.
//
//   node scripts/e2e/friends-site.mjs   (SKIP_BUILD=1 to reuse a Cloudflare dist/, CHROMIUM_PATH=... for another browser)
// Output: walkthrough-output/friends-site/ (screenshots, results.json), git-ignored.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'
import { chromium, devices } from 'playwright'
import { buildFunctions, migrate, testGoogle } from '../cloudflare/local-stack.mjs'

const OUT = process.env.OUT_DIR ?? 'walkthrough-output/friends-site'
const PORT = 4187
const ORIGIN = `http://localhost:${PORT}`
const DIST = resolve('dist')
// The gate and gateway accept only the https app origin. The local edge serves http, so it presents the site's own
// https address to them (any other Origin is passed on unchanged and refused, as on the hosted site).
const SITE = 'https://aura-up.pages.dev'
const publicGoogle = process.env.PUBLIC_GOOGLE_SIGNIN === 'true'
const FRIEND = 'friend@example.com', OWNER = publicGoogle ? 'owner@gmail.com' : 'owner@example.com', STRANGER = 'stranger@example.com'
const STUB_TEXT = 'Synthetic stand-in reply (not a real AI): keep sessions short and enjoyable this week.'
mkdirSync(OUT, { recursive: true })

if (!process.env.SKIP_BUILD) {
  const env = { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', VITE_AI_GATEWAY: 'cloudflare' }
  const b = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'build', '--logLevel', 'error'], { stdio: 'inherit', env })
  if (b.status !== 0) process.exit(b.status ?? 1)
}
if (!readFileSync(join(DIST, 'index.html'), 'utf8').includes('<title>Aura-Up</title>')) throw new Error('build the app first')

// --- Static assets the way Pages serves them: files, then index.html; the "/*" headers from dist/_headers. ---
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain', '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.webp': 'image/webp' }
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
let assetsServed = 0
function asset(request) {
  assetsServed++
  const path = decodeURIComponent(new URL(request.url).pathname)
  let file = normalize(join(DIST, path))
  if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory() || path === '/_headers') file = join(DIST, 'index.html')
  return new Response(readFileSync(file), { headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', ...siteHeaders } })
}

// --- The gate and gateway in workerd, with a declared simulation as the AI provider. ---
const { Miniflare, options } = await buildFunctions()
const google = await testGoogle()
const provider = { calls: 0, lastBody: '' }
const mf = new Miniflare({
  ...options,
  bindings: {
    AI_ENABLED: 'true', AI_PROVIDER: 'groq', AI_API_KEY: 'test-not-a-key', AI_MODEL: 'stand-in-model', AI_SIMULATED: 'true', AI_BASE_URL: 'http://127.0.0.1:54431/v1',
    GOOGLE_CLIENT_ID: google.clientId, PUBLIC_GOOGLE_SIGNIN: String(publicGoogle), BETA_EMAILS: publicGoogle ? OWNER : FRIEND, OWNER_EMAILS: OWNER, APP_ORIGIN: SITE, AI_PER_DAY: '10',
  },
  serviceBindings: { ASSETS: asset },
  outboundService: async (req) => {
    if (req.url === google.certs) return Response.json({ keys: [google.jwk] }, { headers: { 'cache-control': 'public, max-age=21600' } })
    if (req.url.endsWith('/chat/completions')) {
      provider.calls++
      provider.lastBody = await req.text()
      const content = JSON.stringify({ text: STUB_TEXT, followUps: ['What did you train yesterday?'], actions: [] })
      return Response.json({ id: 'stub', model: 'stand-in-model', choices: [{ finish_reason: 'stop', message: { content } }], usage: { total_tokens: 40 } })
    }
    return new Response('blocked', { status: 599 })
  },
})
const db = await migrate(mf)

// --- The local edge: every request goes to the Functions bundle, as on Pages with _routes.json "/*". ---
const server = createServer(async (req, res) => {
  const url = new URL(req.url, ORIGIN)
  let body
  if (!['GET', 'HEAD'].includes(req.method)) { const chunks = []; for await (const c of req) chunks.push(c); body = Buffer.concat(chunks) }
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !['host', 'connection'].includes(k)))
  if (headers.origin === ORIGIN) headers.origin = SITE
  const r = await mf.dispatchFetch(`${SITE}${url.pathname}${url.search}`, { method: req.method, headers, body, redirect: 'manual' })
  const out = {}
  r.headers.forEach((v, k) => { if (k !== 'set-cookie') out[k] = v })
  const cookies = r.headers.getSetCookie()
  if (cookies.length) out['set-cookie'] = cookies
  res.writeHead(r.status, out).end(Buffer.from(await r.arrayBuffer()))
})
await new Promise((r) => server.listen(PORT, 'localhost', r))

// --- A stand-in for Google's sign-in library: a labelled test button that returns an ID token signed by the test
// key, for the nonce and client ID the page passed to initialize(), exactly where the real library would. ---
const GIS_STANDIN = `window.google={accounts:{id:{
  initialize:function(o){window.__gis=o},
  renderButton:function(el){
    el.innerHTML='<label>Google account (test stand-in) <input type="email" aria-label="Google account (test stand-in)"></label><button type="button">Sign in with Google (test stand-in)</button>';
    el.querySelector('button').addEventListener('click',function(){
      var email=el.querySelector('input').value;
      fetch('https://accounts.google.com/gsi/test-token?email='+encodeURIComponent(email)+'&nonce='+encodeURIComponent(window.__gis.nonce)+'&aud='+encodeURIComponent(window.__gis.client_id))
        .then(function(r){return r.text()}).then(function(t){window.__gis.callback({credential:t,select_by:'btn'})});
    });
  }}}};`
async function standInGoogle(context) {
  // Playwright tries the newest route first: anything else at Google is refused, registered before the stand-ins.
  await context.route('https://accounts.google.com/**', (route) => route.abort())
  await context.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: GIS_STANDIN }))
  await context.route('https://accounts.google.com/gsi/test-token?*', async (route) => {
    const u = new URL(route.request().url())
    const token = await google.token({ email: u.searchParams.get('email'), nonce: u.searchParams.get('nonce'), aud: u.searchParams.get('aud') })
    await route.fulfill({ status: 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: token })
  })
}

// --- The walkthrough ---
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`) }
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const problems = []
async function device() {
  const context = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block', reducedMotion: 'reduce' })
  await standInGoogle(context)
  const p = await context.newPage()
  p.on('pageerror', (e) => problems.push(`page error: ${e.message}`))
  if (process.env.DEBUG_E2E) p.on('console', (m) => console.log('console:', m.type(), m.text()))
  p.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) problems.push(`CSP: ${m.text()}`) })
  return { context, page: p }
}
const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}.png`, fullPage: true })
const noSideways = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
async function signIn(p, email, { expectApp = true } = {}) {
  await p.getByLabel('Google account (test stand-in)').fill(email)
  await p.getByRole('button', { name: 'Sign in with Google (test stand-in)' }).click()
  // Back in the app: onboarding for a new account, otherwise the page that was open (with its navigation).
  if (expectApp) await p.getByRole('button', { name: 'Get started' }).or(p.getByRole('link', { name: 'Training' }).first()).first().waitFor({ timeout: 15_000 })
}
const signInPage = (p) => p.locator('[data-aura-signin="google"]')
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
  // 1. Without a session: the sign-in page, never the app; built files and the API refuse.
  const anon = await fetch(`${ORIGIN}/`, { headers: { accept: 'text/html' } })
  const anonHtml = await anon.text()
  const script = /src="(\/assets\/[^"]+\.js)"/.exec(readFileSync(join(DIST, 'index.html'), 'utf8'))?.[1]
  const anonAsset = await fetch(`${ORIGIN}${script}`)
  const anonApi = await fetch(`${ORIGIN}/api/me`)
  check('a visitor without a session gets the sign-in page; a built file and /api get 401; the app never loads',
    anon.status === 401 && anonHtml.includes('data-aura-signin="google"') && anonAsset.status === 401 && anonApi.status === 401 && assetsServed === 0)

  // 2. The invited friend signs in and onboards with synthetic data.
  const a = await device()
  await a.page.goto(ORIGIN)
  await signInPage(a.page).waitFor()
  await shot(a.page, '0-sign-in')
  await signIn(a.page, FRIEND)
  const cookies = await a.context.cookies()
  const session = cookies.find((c) => c.name === '__Host-aura_session')
  check('signing in with Google sets an HttpOnly, Secure, SameSite=Lax session cookie the page can\'t read', !!session && session.httpOnly && session.secure && session.sameSite === 'Lax' &&
    !(await a.page.evaluate(() => document.cookie)).includes('aura_session'))
  await onboard(a.page)
  check('an invited friend signs in and finishes onboarding (synthetic profile)', true)
  const archive=async p=>{
    await p.goto(ORIGIN+'/body')
    await p.getByText(/Smart scale ·/).click()
    await p.getByText(/Encrypted copies on this device/).click()
  }
  const byName=(p,name)=>p.getByRole('button',{name,exact:true})
  const enableReports=async p=>{
    await byName(p,'Enable encrypted report sync').click()
    await p.getByText('Encrypted copies synced.').waitFor({timeout:10000})
  }
  await archive(a.page)
  await enableReports(a.page)
  await a.context.setOffline(true)
  await a.page.getByLabel('Measurement date',{exact:true}).fill('2025-09-04')
  await a.page.getByLabel('Weight',{exact:true}).fill('66.5')
  await a.page.getByText(/I checked the date/).click()
  await byName(a.page,'Confirm and preview').click()
  await a.page.getByLabel('Report passphrase').fill('synthetic passphrase')
  await byName(a.page,'Save encrypted copy').click()
  await a.page.getByText(/Sync incomplete/).waitFor()
  await a.context.setOffline(false)
  await a.page.getByText('Encrypted copies synced.').waitFor()
  const storedReports=await db.prepare('SELECT records FROM report_vaults').first()
  check('offline encrypted report sync resumes without readable measurements',JSON.parse(storedReports.records).length===1&&!storedReports.records.includes('66.5'))
  const second=await device()
  await second.page.goto(ORIGIN)
  await signIn(second.page,FRIEND)
  await onboard(second.page)
  await archive(second.page)
  await enableReports(second.page)
  await second.page.getByLabel('Report passphrase').fill('synthetic passphrase')
  await byName(second.page,'Unlock').click()
  await second.page.getByText('Opened for review.').waitFor()
  check('another browser decrypts to review without automatically applying',await second.page.getByLabel('Weight',{exact:true}).inputValue()==='66.5'&&await byName(second.page,'Confirm and preview').isDisabled())
  second.page.once('dialog',d=>d.accept())
  await byName(second.page,'Erase cloud archive').click()
  await second.page.getByText(/Cloud archive erased/).waitFor()
  await byName(a.page,'Sync now').click()
  await a.page.getByText(/Cloud copies were deleted/).waitFor()
  check('deleted archive is not silently restored from the other device',(await db.prepare('SELECT records FROM report_vaults').first()).records==='[]')
  await second.context.close()
  await a.page.goto(`${ORIGIN}/profile`)
  await a.page.getByText('Personal account · Google sign-in.').waitFor()
  const card = await account(a.page).innerText()
  check('Profile says how they signed in', card.includes('Personal account · Google sign-in.'))
  check('Profile shows the signed-in email, Google sign-in and where data lives', card.includes(FRIEND) && /stay in this browser, on this device/.test(card))
  check('Profile shows today\'s AI usage', /AI Coach: 0 of 10 questions used today/.test(card), card.match(/AI Coach:[^\n]*/)?.[0])
  check('a friend sees no owner controls', !card.includes('Owner controls'))
  check('Profile fits a phone screen', await noSideways(a.page))
  await shot(a.page, '1-account')

  // 3. Consent, then a labelled answer.
  await a.page.goto(`${ORIGIN}/coach`)
  const mode = a.page.getByTestId('coach-mode')
  await mode.getByText(/An AI is available if you allow it/).waitFor()
  check('before consent the Coach explains local answers and privacy', true)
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
  await a.context.setOffline(true)
  await mode.getByText(/Offline · using your device/).waitFor()
  const offlineReply = await ask(a.page, 'Design a fun strategy for training this week')
  check('Coach stays on device without a connection',provider.calls===0 && !offlineReply.includes(STUB_TEXT))
  await a.context.setOffline(false)
  await mode.getByText(/^Connected/).waitFor()
  const answered = await ask(a.page, QUESTION)
  check('with consent the stand-in answers, labelled as a simulation and never as "AI answer"', answered.includes(STUB_TEXT) && answered.includes('Simulated AI answer (test stand-in)') && !/(^|\n)AI answer/.test(answered), answered.split('\n').at(-1))
  check('the request carried the synthetic training context (personalisation)', provider.calls === 1 && /Test Friend|equipment|goal/i.test(provider.lastBody) && provider.lastBody.includes('enjoyable and consistent'))
  check('the provider key never reaches the browser', !(await a.page.content()).includes('test-not-a-key'))
  await shot(a.page, '2-coach-simulated')
  await a.page.goto(`${ORIGIN}/profile`)
  await a.page.getByText(/AI Coach: 1 of 10 questions used today/).waitFor()
  check('today\'s usage goes up after a question', true)
  // Kitchen UI fixture only. Gateway/provider behaviour is covered separately.
  await a.page.goto(ORIGIN + '/nutrition?tab=cook')
  const kitchen = a.page.getByLabel('What’s in your kitchen?')
  await kitchen.fill('2 carrots, 1 onion, 120g sweet corn')
  await a.context.setOffline(true)
  await a.page.getByTestId('local-recipes').waitFor()
  check('disconnection automatically opens local recipes', await a.page.getByRole('button',{name:'Create recipe'}).count()===0)
  await a.context.setOffline(false)
  await a.page.getByRole('button',{name:'Create recipe'}).waitFor()
  check('reconnection restores AI without losing the pantry',await kitchen.inputValue()==='2 carrots, 1 onion, 120g sweet corn' && await a.page.getByTestId('local-recipes').count()===0)
  const briefs = []
  await a.page.route('**/api/vision', route => {
    const brief = route.request().postDataJSON()
    briefs.push(brief)
    return route.fulfill({json:{items:[{
      title: briefs.length === 1 ? 'Test corn folds' : 'Test corn cups',
      ingredients:brief.pantry.map(p=>({id:p.id,grams:40})),steps:['Test step one','Test step two'],
    }]}})
  })
  await a.page.getByRole('button',{name:'Create recipe'}).click()
  await a.page.getByText('Test corn folds').waitFor()
  check('Cook sends corrected quantities and only named foods (simulated response)', briefs[0].pantry.length===3 &&
    briefs[0].pantry[0].count===2 && briefs[0].pantry[2].grams===120 && !JSON.stringify(briefs[0]).includes('tomato'))
  await a.page.getByRole('button',{name:'Try another idea'}).click()
  await a.page.getByText('Test corn cups').waitFor()
  check('a second kitchen idea avoids the first title and fits a phone',briefs[1].avoid[0]==='Test corn folds' && await noSideways(a.page))
  await shot(a.page,'kitchen-simulation')
  await a.context.setOffline(true)
  await a.page.getByTestId('local-recipes').waitFor()
  check('disconnecting keeps the current AI recipe readable',await a.page.getByText('Test corn cups').isVisible())
  await a.context.setOffline(false)
  await a.page.getByRole('button',{name:'Try another idea'}).waitFor()
  check('reconnection never resends the pantry',briefs.length===2)
  await kitchen.fill('apple')
  check('changing stock clears the previous recipe',await a.page.getByText('Test corn cups').count()===0)
  await a.page.unroute('**/api/vision')
  await kitchen.fill('1 egg, 1 onion')
  await a.page.route('**/api/vision', route=>route.fulfill({status:502,json:{error:'invalid_response'}}))
  await a.page.getByRole('button',{name:'Create recipe'}).click()
  await a.page.getByTestId('local-recipes').waitFor()
  check('recipe rejection offers local options while the phone remains online',await a.page.getByText(/didn’t match the kitchen checks/).isVisible() && !await a.page.getByTestId('offline').count())
  await a.page.unroute('**/api/vision')
  await a.page.route('**/api/vision',route=>route.abort('internetdisconnected'))
  await a.page.getByRole('button',{name:'Create recipe'}).click()
  await a.page.getByTestId('offline').waitFor()
  await a.page.unroute('**/api/vision')
  await a.page.evaluate(()=>window.dispatchEvent(new Event('focus')))
  await a.page.getByRole('button',{name:'Create recipe'}).waitFor()
  check('unreachable server recovers with a read-only probe',!await a.page.getByTestId('offline').count())
  await kitchen.fill('')
  await a.page.route('**/api/vision', route => route.fulfill({json:{items:[
    {name:'carrot',grams:140,count:2,x:0.5,y:0.5,confidence:'medium'},
  ]}}))
  await a.page.evaluate(()=>Object.defineProperty(navigator,'mediaDevices',{value:undefined,configurable:true}))
  await a.page.getByRole('button',{name:'Use a photo'}).click()
  await a.page.getByText(/camera isn’t available here/).waitFor({ timeout: 5000 })
  await a.page.getByTestId('photo-input').setInputFiles('public/photos/garden.jpg')
  await a.page.getByAltText('Original pantry scan').waitFor()
  check('a simulated photo estimate overlays a position and populates editable total grams',
    await kitchen.inputValue()==='2x carrot 140g' && await a.page.getByText(/carrot × 2 ≈140 g/).isVisible())
  await a.page.unroute('**/api/vision')

  await a.page.route('**/api/vision',route=>route.fulfill({json:{items:[{name:'banana',grams:120,confidence:'medium'}]}}))
  await a.page.goto(ORIGIN+'/nutrition')
  await a.page.evaluate(()=>Object.defineProperty(navigator,'mediaDevices',{value:undefined,configurable:true}))
  await a.page.getByRole('button',{name:'Scan meal'}).click()
  await a.page.getByTestId('photo-input').setInputFiles('public/photos/garden.jpg')
  const portions=a.page.getByRole('checkbox',{name:/I checked the foods/})
  await portions.waitFor()
  const log=a.page.getByRole('button',{name:/Log 1 item to/})
  check('estimated portions require confirmation',await log.isDisabled())
  await portions.check()
  check('confirmation enables the reviewed meal',await log.isEnabled())
  await a.page.getByLabel(/Grams of Banana/).fill('90')
  await a.page.getByLabel(/Grams of Banana/).blur()
  check('editing grams invalidates confirmation',await log.isDisabled())
  await a.page.unroute('**/api/vision')

  // 4. The owner pauses the AI for everyone.
  const o = await device()
  await o.page.goto(`${ORIGIN}/profile`)
  await signIn(o.page, OWNER)
  await o.page.goto(ORIGIN)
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

  // 6. Ended sessions, an uninvited Google account, signing out everywhere and on this device, the next account.
  await db.prepare('delete from auth_sessions').run()
  await a.page.goto(`${ORIGIN}/coach`)
  await signInPage(a.page).waitFor()
  check('after a session ends, a reload shows the sign-in page, not the app', true)
  const e = await device()
  await e.page.goto(ORIGIN)
  await signIn(e.page, FRIEND)
  await onboard(e.page)
  await e.page.goto(`${ORIGIN}/profile`)
  await e.page.getByText('Personal account · Google sign-in.').waitFor()
  // Installing the app on a phone: Chrome reads the manifest (with the sign-in cookie) and the logo images.
  const cdp = await e.page.context().newCDPSession(e.page)
  const manifest = await cdp.send('Page.getAppManifest')
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
  check('signed in, Chrome reads the manifest and finds nothing stopping an install', !manifest.errors.length && /"short_name"/.test(manifest.data ?? '') && !installabilityErrors.some((x) => x.errorId !== 'in-incognito'),
    installabilityErrors.map((x) => x.errorId).filter((x) => x !== 'in-incognito').join(', '))
  const logo = await fetch(`${ORIGIN}/icons/icon-192.png`)
  check('the logo is served without a session (for the installer); the manifest is not', logo.status === 200 && logo.headers.get('content-type') === 'image/png' && (await fetch(`${ORIGIN}/manifest.webmanifest`)).status === 401)
  await e.page.getByRole('link', { name: 'Coach' }).first().click()
  await e.page.getByTestId('coach-mode').waitFor()
  await e.page.getByRole('link', { name: 'Training' }).first().click()
  await db.prepare('delete from auth_sessions').run()
  // In-app navigation (no reload): the Coach checks the gateway, gets 401 and says so.
  await e.page.getByRole('link', { name: 'Coach' }).first().click()
  await e.page.getByTestId('coach-mode').getByText(/Your session ended/).waitFor({ timeout: 15_000 })
  check('after the session ends, the Coach says so and offers "Sign in again"', await e.page.getByRole('button', { name: 'Sign in again' }).isVisible())
  // A screen not loaded yet: its script file is refused too.
  await e.page.getByRole('link', { name: 'Food' }).first().click()
  await e.page.getByRole('heading', { name: 'Sign in again' }).waitFor({ timeout: 15_000 })
  check('a screen that can\'t load after the session ended asks to sign in again, not "Aura-Up was updated"', !(await e.page.getByText('Aura-Up was updated').count()))
  await shot(e.page, '5-signed-out')
  await e.page.getByRole('button', { name: 'Sign in again' }).click()
  await signInPage(e.page).waitFor()

  // A Google account that isn't invited: refused on the sign-in page, no session.
  const s = await device()
  await s.page.goto(ORIGIN)
  if (publicGoogle) {
    check('public landing page accurately describes open registration',anonHtml.includes('start your own fitness journal'))
    await signIn(s.page, STRANGER)
    const newcomer = await s.page.evaluate(async () => (await fetch('/api/me')).json())
    check('a new verified account has independent quotas and no owner or consent privileges', newcomer.email===STRANGER && newcomer.owner===false && newcomer.usage.today===0 && newcomer.usage.perDay===10 && !newcomer.consent.latest && !('everyoneToday' in newcomer.usage))
  } else {
  await signIn(s.page, STRANGER, { expectApp: false })
  await s.page.getByText(/isn’t invited to the Aura-Up beta/).waitFor()
  check('a Google account that isn\'t invited is refused on the sign-in page and gets no session', !(await s.context.cookies()).some((c) => c.name === '__Host-aura_session'))
  await shot(s.page, '6-not-invited')
  }

  // Sign out everywhere: one device ends the friend's other device too.
  await signIn(e.page, FRIEND)
  await a.page.goto(ORIGIN)
  await signIn(a.page, FRIEND)
  await e.page.goto(`${ORIGIN}/profile`)
  await e.page.getByRole('button', { name: 'Sign out everywhere' }).click()
  await signInPage(e.page).waitFor()
  await a.page.goto(`${ORIGIN}/profile`)
  await signInPage(a.page).waitFor()
  check('"Sign out everywhere" ends the friend\'s other device too', true)

  // Sign out on this device, then the owner signs in on the same browser: the friend's data never shows.
  await signIn(a.page, FRIEND)
  await a.page.goto(`${ORIGIN}/profile`)
  await a.page.getByText('Personal account · Google sign-in.').waitFor()
  await a.page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await signInPage(a.page).waitFor()
  const afterOut = await a.page.evaluate(async () => (await fetch('/api/me')).status)
  check('"Sign out" returns to the sign-in page and the session is gone', afterOut === 401)
  await signIn(a.page, OWNER)
  await a.page.getByRole('button', { name: 'Get started' }).waitFor()
  const leaked = await a.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('fitnessapp:v1')).map((k) => [k, (localStorage.getItem(k) ?? '').includes('Test Friend')]))
  check('the next account on the same browser starts empty and never sees the previous account\'s data', !(await a.page.getByText('Test Friend').count()) && leaked.some(([k, has]) => has && k.includes(':user:cf-')), JSON.stringify(leaked.map(([k, has]) => `${k.replace(/[0-9a-f]{64}/, '…')}=${has}`)))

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
