// Runs the AI gateway and the site-wide sign-in gate (cloudflare/functions) in Cloudflare's own runtime, workerd, on
// this machine: Wrangler bundles them exactly as a Pages deploy would, and Miniflare runs the bundle with a local D1
// database. Every outbound request is answered here (a stand-in for Google's signing keys, and one at Groq's
// address), so no Cloudflare, Google or AI provider service is called.
//
// Wrangler and Miniflare come from local-stack.mjs, pinned and outside the app's dependencies.
//
//   node scripts/cloudflare/runtime-check.mjs
import { buildFunctions, migrate, testGoogle } from './local-stack.mjs'

const ORIGIN = 'https://aura-up.pages.dev'
const { Miniflare, options } = await buildFunctions()
const google = await testGoogle()
const GOOD = { text: 'Add one set to your squats this week.', actions: [], followUps: [] }
let providerCalls = 0, providerAuth = '', assetsServed = 0
const mf = new Miniflare({
  ...options,
  bindings: { AI_ENABLED: 'true', AI_PROVIDER: 'groq', AI_API_KEY: 'test-not-a-key', AI_MODEL: 'openai/gpt-oss-120b', GOOGLE_CLIENT_ID: google.clientId, BETA_EMAILS: 'friend@example.com', OWNER_EMAILS: 'owner@example.com', APP_ORIGIN: ORIGIN },
  serviceBindings: { ASSETS: () => { assetsServed++; return new Response('<!doctype html><title>the app</title>', { status: 200, headers: { 'content-type': 'text/html' } }) } },
  outboundService: async (req) => {
    const url = new URL(req.url)
    if (url.href === google.certs) return Response.json({ keys: [google.jwk] }, { headers: { 'cache-control': 'public, max-age=21600' } })
    if (url.href === 'https://api.groq.com/openai/v1/chat/completions') {
      providerCalls++; providerAuth = req.headers.get('authorization')
      return Response.json({ id: 'chatcmpl-local', model: 'openai/gpt-oss-120b', choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(GOOD) } }], usage: { total_tokens: 700 } }, { headers: { 'x-request-id': 'req_local' } })
    }
    return new Response('blocked', { status: 599 })
  },
})
const db = await migrate(mf)

const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`) }
const page = (url, headers = {}) => mf.dispatchFetch(url, { headers: { accept: 'text/html', 'sec-fetch-dest': 'document', ...headers } })
// Browsers send Origin on every same-origin POST and DELETE; `origin: null` leaves it out.
const call = async (path, { body, cookie, method = body ? 'POST' : 'GET', origin = ORIGIN, headers = {} } = {}) => {
  const h = { 'content-type': 'application/json', ...(method !== 'GET' && origin && { origin }), ...(cookie && { cookie }), ...headers }
  const res = await mf.dispatchFetch(`${ORIGIN}${path}`, { method, headers: h, body: body && JSON.stringify(body) })
  return { status: res.status, body: await res.json().catch(() => null), cookies: res.headers.getSetCookie() }
}
/** Signs in the way the sign-in page does: its nonce cookie, then Google's credential. Returns the session cookie. */
const signIn = async (claims = {}) => {
  const res = await page(`${ORIGIN}/`)
  const nonceCookie = res.headers.getSetCookie().find((c) => c.startsWith('__Host-aura_nonce='))?.split(';')[0]
  const nonce = nonceCookie?.split('=')[1]
  const r = await call('/api/auth/google', { body: { credential: await google.token({ nonce, ...claims }) }, cookie: nonceCookie })
  return { ...r, session: r.cookies.find((c) => c.startsWith('__Host-aura_session=') && !c.includes('Max-Age=0'))?.split(';')[0] }
}

// ---- the site-wide gate ----
const front = await page(`${ORIGIN}/`)
const html = await front.text()
check('a signed-out visitor gets the Google sign-in page, never the app', front.status === 401 && html.includes('data-aura-signin="google"') && assetsServed === 0)
check('the sign-in page allows only Google\'s library and its own nonce script', /script-src 'nonce-[A-Za-z0-9_-]+' https:\/\/accounts\.google\.com\/gsi\/client/.test(front.headers.get('content-security-policy') ?? '') && front.headers.get('cache-control') === 'no-store')
check('a built file without a session → 401', (await mf.dispatchFetch(`${ORIGIN}/assets/index-abc.js`)).status === 401 && assetsServed === 0)
const preview = await page('https://1a2b3c4d.aura-up.pages.dev/')
check('a preview address stays locked and offers no sign-in', preview.status === 401 && (await preview.text()).includes('This address is private'))

// ---- signing in ----
check('a stranger\'s valid Google token → refused, no session', (await signIn({ email: 'x@example.com' })).status === 403)
check('an unverified email → refused', (await signIn({ email_verified: false })).status === 403)
check('a token for another app → refused', (await signIn({ aud: '999999999999-someoneelsesclientidxxxxxxxx.apps.googleusercontent.com' })).status === 401)
const friend = await signIn()
const cookie = friend.session
check('an invited friend signs in with Google and gets an HttpOnly session cookie', friend.status === 200 && !!cookie && friend.cookies.some((c) => /^__Host-aura_session=.*HttpOnly.*Secure|^__Host-aura_session=.*Secure.*HttpOnly/.test(c)))
check('the session cookie opens the app', (await page(`${ORIGIN}/coach`, { cookie })).status === 200 && assetsServed === 1)
const stored = await db.prepare('select id_hash from auth_sessions').all()
check('only a hash of the session token is stored', stored.results.length === 1 && stored.results[0].id_hash !== cookie.split('=')[1])

// ---- the AI gateway ----
const ASK = { version: 1, question: 'How should I progress my squats?', history: [], context: {} }
check('no session → 401', (await call('/api/coach', { body: ASK })).status === 401)
check('a POST without Origin (not a browser on this site) → 403', (await call('/api/coach', { body: ASK, cookie, origin: null })).body?.error === 'forbidden_origin')
check('another website → 403', (await call('/api/coach', { body: ASK, cookie, headers: { origin: 'https://evil.example' } })).status === 403)
check('status for an allowed user', JSON.stringify((await call('/api/coach', { cookie })).body) === JSON.stringify({ configured: true, provider: 'groq', model: 'openai/gpt-oss-120b', endpoint: 'official', simulated: false }))
check('no consent → 403 before the provider', (await call('/api/coach', { body: ASK, cookie })).body?.error === 'no_consent' && providerCalls === 0)
check('consent saved in D1', (await call('/api/consent', { body: { version: 1, granted: true }, cookie })).body?.result === 'saved')
const answer = await call('/api/coach', { body: ASK, cookie })
check('a real round trip through the provider adapter', answer.status === 200 && answer.body.text === GOOD.text && answer.body.meta?.evidence?.requestId === 'req_local', JSON.stringify(answer.body?.meta ?? answer.body))
check('the key is sent only to the provider, in its header', providerAuth === 'Bearer test-not-a-key')
check('the reply never contains the key', !JSON.stringify(answer.body).includes('test-not-a-key'))
const usage = await db.prepare('select requests, tokens from ai_usage').first()
check('usage counted in D1 (real tokens, hold released)', usage?.requests === 1 && usage?.tokens === 700, JSON.stringify(usage))
const me = (await call('/api/me', { cookie })).body
check('/api/me shows the signed-in friend their own account and usage', me?.email === 'friend@example.com' && me.owner === false && /^[0-9a-f]{64}$/.test(me.account ?? '') && me.consent?.latest?.granted === true && me.consent.latest.version === me.consent.current && me.usage?.today === 1 && !('everyoneToday' in me.usage), JSON.stringify(me))
const owner = (await signIn({ email: 'owner@example.com' })).session
const vault=(session,body)=>call('/api/reports',{cookie:session,body:{account:me.account,...body}})
check('report sync requires authentication',(await vault(null,{action:'read'})).status===401)
check('another signed-in account cannot fetch reports',(await vault(owner,{action:'read'})).status===403)
const v0=(await vault(cookie,{action:'read'})).body
const push={action:'append',generation:v0.generation,revision:v0.revision,records:['A'.repeat(96)]}
check('report sync rejects plaintext',(await vault(cookie,{...push,records:['Weight 70 kg']})).status===400)
const v1=await vault(cookie,push)
check('opaque record round trip',v1.status===200 && (await vault(cookie,{action:'read'})).body.records[0]===push.records[0])
check('stale report writes conflict',(await vault(cookie,push)).status===409)
const cleared=await vault(cookie,{...push,action:'erase',revision:1})
check('erase rotates generation and blocks stale replays',cleared.status===200&&cleared.body.records.length===0&&(await vault(cookie,{...push,revision:2})).status===409)
check('only the owner can pause the AI', (await call('/api/admin/ai', { body: { enabled: false }, cookie })).status === 403)
check('owner switch pauses it', (await call('/api/admin/ai', { body: { enabled: false, reason: 'runtime check' }, cookie: owner })).status === 200 &&
  (await call('/api/coach', { body: ASK, cookie })).body?.error === 'paused' && providerCalls === 1)
check('owner switch resumes it', (await call('/api/admin/ai', { body: { enabled: true }, cookie: owner })).status === 200 && (await call('/api/me', { cookie })).body?.ai?.paused === false)
const deleted = await call('/api/me', { method: 'DELETE', cookie })
check('a friend can delete their AI records; consent is gone, this month\'s quota stays', deleted.body?.deleted === true &&
  (await call('/api/coach', { body: ASK, cookie })).body?.error === 'no_consent' && (await db.prepare('select requests from ai_usage').first())?.requests === 1 && providerCalls === 1)

// ---- signing out ----
const out = await call('/api/auth/logout', { method: 'POST', cookie })
check('sign-out ends the session and clears the cookie', out.status === 200 && out.cookies.some((c) => c.startsWith('__Host-aura_session=;') && c.includes('Max-Age=0')) &&
  (await call('/api/me', { cookie })).status === 401 && (await page(`${ORIGIN}/`, { cookie })).status === 401)
check('only the owner can sign everyone out', (await call('/api/admin/sessions', { method: 'POST', cookie: (await signIn()).session })).status === 403)
check('the owner signs everyone out', (await call('/api/admin/sessions', { method: 'POST', cookie: owner })).status === 200 && (await db.prepare('select count(*) as n from auth_sessions').first())?.n === 0)
await mf.dispose()
console.log(`\n${results.filter(Boolean).length}/${results.length} runtime checks passed`)
process.exit(results.every(Boolean) ? 0 : 1)
