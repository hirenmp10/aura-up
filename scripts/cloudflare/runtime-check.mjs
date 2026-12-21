// Runs the AI gateway (cloudflare/functions) in Cloudflare's own runtime, workerd, on this machine: Wrangler bundles it
// exactly as a Pages deploy would, and Miniflare runs the bundle with a local D1 database. Every outbound request is
// answered here (Access keys, and a stand-in at Groq's address), so no Cloudflare service or AI provider is called.
//
// Wrangler and Miniflare come from local-stack.mjs, pinned and outside the app's dependencies.
//
//   node scripts/cloudflare/runtime-check.mjs
import { buildFunctions, migrate, testAccess } from './local-stack.mjs'

const ORIGIN = 'https://aura-up.pages.dev'
const { Miniflare, options } = await buildFunctions()
const access = await testAccess()
const { team: TEAM, aud: AUD, jwk, token } = access
const GOOD = { text: 'Add one set to your squats this week.', actions: [], followUps: [] }
let providerCalls = 0, providerAuth = ''
const mf = new Miniflare({
  ...options,
  bindings: { AI_ENABLED: 'true', AI_PROVIDER: 'groq', AI_API_KEY: 'test-not-a-key', AI_MODEL: 'openai/gpt-oss-120b', ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, BETA_EMAILS: 'friend@example.com', OWNER_EMAILS: 'owner@example.com', APP_ORIGIN: ORIGIN },
  serviceBindings: { ASSETS: () => new Response('asset', { status: 200 }) },
  outboundService: async (req) => {
    const url = new URL(req.url)
    if (url.href === `${TEAM}/cdn-cgi/access/certs`) return Response.json({ keys: [jwk] })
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
// Browsers send Origin on every same-origin POST and DELETE; `origin: null` leaves it out.
const call = async (path, { body, jwt, method = body ? 'POST' : 'GET', origin = ORIGIN, headers = {} } = {}) => {
  const h = { 'content-type': 'application/json', ...(method !== 'GET' && origin && { origin }), ...headers }
  if (jwt) h['cf-access-jwt-assertion'] = jwt
  const res = await mf.dispatchFetch(`${ORIGIN}${path}`, { method, headers: h, body: body && JSON.stringify(body) })
  return { status: res.status, body: await res.json().catch(() => null) }
}
const jwt = await token()
const ASK = { version: 1, question: 'How should I progress my squats?', history: [], context: {} }

check('no Access token → 401', (await call('/api/coach', { body: ASK })).status === 401)
check('a stranger\'s valid token → 401', (await call('/api/coach', { body: ASK, jwt: await token({ email: 'x@example.com' }) })).status === 401)
check('a POST without Origin (not a browser on this site) → 403', (await call('/api/coach', { body: ASK, jwt, origin: null })).body?.error === 'forbidden_origin')
check('another website → 403', (await call('/api/coach', { body: ASK, jwt, headers: { origin: 'https://evil.example' } })).status === 403)
check('status for an allowed user', JSON.stringify((await call('/api/coach', { jwt })).body) === JSON.stringify({ configured: true, provider: 'groq', model: 'openai/gpt-oss-120b', endpoint: 'official', simulated: false }))
check('no consent → 403 before the provider', (await call('/api/coach', { body: ASK, jwt })).body?.error === 'no_consent' && providerCalls === 0)
check('consent saved in D1', (await call('/api/consent', { body: { version: 1, granted: true }, jwt })).body?.result === 'saved')
const answer = await call('/api/coach', { body: ASK, jwt })
check('a real round trip through the provider adapter', answer.status === 200 && answer.body.text === GOOD.text && answer.body.meta?.evidence?.requestId === 'req_local', JSON.stringify(answer.body?.meta ?? answer.body))
check('the key is sent only to the provider, in its header', providerAuth === 'Bearer test-not-a-key')
check('the reply never contains the key', !JSON.stringify(answer.body).includes('test-not-a-key'))
const usage = await db.prepare('select requests, tokens from ai_usage').first()
check('usage counted in D1 (real tokens, hold released)', usage?.requests === 1 && usage?.tokens === 700, JSON.stringify(usage))
const me = (await call('/api/me', { jwt })).body
check('/api/me shows the signed-in friend their own account and usage', me?.email === 'friend@example.com' && me.owner === false && me.consent?.latest?.granted === true && me.consent.latest.version === me.consent.current && me.usage?.today === 1 && !('everyoneToday' in me.usage), JSON.stringify(me))
const owner = await token({ email: 'owner@example.com' })
check('only the owner can pause the AI', (await call('/api/admin/ai', { body: { enabled: false }, jwt })).status === 403)
check('owner switch pauses it', (await call('/api/admin/ai', { body: { enabled: false, reason: 'runtime check' }, jwt: owner })).status === 200 &&
  (await call('/api/coach', { body: ASK, jwt })).body?.error === 'paused' && providerCalls === 1)
check('owner switch resumes it', (await call('/api/admin/ai', { body: { enabled: true }, jwt: owner })).status === 200 && (await call('/api/me', { jwt })).body?.ai?.paused === false)
const deleted = await call('/api/me', { method: 'DELETE', jwt })
check('a friend can delete their AI records; consent is gone, this month\'s quota stays', deleted.body?.deleted === true &&
  (await call('/api/coach', { body: ASK, jwt })).body?.error === 'no_consent' && (await db.prepare('select requests from ai_usage').first())?.requests === 1 && providerCalls === 1)
check('other paths fall through to the app', (await mf.dispatchFetch(`${ORIGIN}/progress`)).status === 200)
await mf.dispose()
console.log(`\n${results.filter(Boolean).length}/${results.length} runtime checks passed`)
process.exit(results.every(Boolean) ? 0 : 1)
