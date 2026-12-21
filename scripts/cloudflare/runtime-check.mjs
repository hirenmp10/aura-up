// Runs the AI gateway (cloudflare/functions) in Cloudflare's own runtime, workerd, on this machine: Wrangler bundles it
// exactly as a Pages deploy would, and Miniflare runs the bundle with a local D1 database. Every outbound request is
// answered here (Access keys, and a stand-in at Groq's address), so no Cloudflare service or AI provider is called.
//
// Wrangler and Miniflare are installed into a temporary folder at pinned versions, so the app's dependencies stay
// unchanged. Needs network access to the npm registry the first time.
//
//   node scripts/cloudflare/runtime-check.mjs
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const WRANGLER = '4.176.1'
const MINIFLARE = '4.20260730.0'
const work = join(tmpdir(), 'aura-up-cf-runtime')
// Separate folders: Wrangler brings its own newer runtime, which this Miniflare version does not expect.
const tools = { wrangler: join(work, `wrangler-${WRANGLER}`), miniflare: join(work, `miniflare-${MINIFLARE}`) }
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
for (const [name, dir] of Object.entries(tools)) {
  if (existsSync(join(dir, 'node_modules', name, 'package.json'))) continue
  mkdirSync(dir, { recursive: true })
  execFileSync(npm, ['install', '--prefix', dir, '--no-audit', '--no-fund', '--loglevel=error', `${name}@${name === 'wrangler' ? WRANGLER : MINIFLARE}`], { stdio: 'inherit', shell: process.platform === 'win32' })
}
execFileSync(process.execPath, [join(tools.wrangler, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'pages', 'functions', 'build', 'functions', '--outdir', join(work, 'out')], {
  cwd: 'cloudflare', stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
})
const { Miniflare } = await import(pathToFileURL(join(tools.miniflare, 'node_modules', 'miniflare', 'dist', 'src', 'index.js')).href)

const TEAM = 'https://aura-test.cloudflareaccess.com', AUD = 'a'.repeat(64), ORIGIN = 'https://aura-up.pages.dev'
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' }
const b64 = (d) => Buffer.from(d).toString('base64url')
async function token(claims = {}) {
  const h = b64(JSON.stringify({ alg: 'RS256', kid: 'k1' }))
  const p = b64(JSON.stringify({ iss: TEAM, aud: [AUD], email: 'friend@example.com', exp: Math.floor(Date.now() / 1000) + 600, ...claims }))
  const s = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${h}.${p}`))
  return `${h}.${p}.${b64(new Uint8Array(s))}`
}
const GOOD = { text: 'Add one set to your squats this week.', actions: [], followUps: [] }
let providerCalls = 0, providerAuth = ''
const mf = new Miniflare({
  modules: true, modulesRoot: join(work, 'out'), scriptPath: join(work, 'out', 'index.js'), compatibilityDate: '2025-09-01',
  d1Databases: { DB: 'local-db' },
  bindings: { AI_ENABLED: 'true', AI_PROVIDER: 'groq', AI_API_KEY: 'test-not-a-key', AI_MODEL: 'openai/gpt-oss-120b', ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, BETA_EMAILS: 'friend@example.com', APP_ORIGIN: ORIGIN },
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
const db = await mf.getD1Database('DB')
const sql = readFileSync('cloudflare/migrations/0001_coach.sql', 'utf8').replace(/--.*$/gm, '')
await db.batch(sql.split(';').map((s) => s.trim()).filter(Boolean).map((s) => db.prepare(s)))

const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`) }
const call = async (path, { body, jwt, headers = {} } = {}) => {
  const h = { 'content-type': 'application/json', ...headers }
  if (jwt) h['cf-access-jwt-assertion'] = jwt
  const res = await mf.dispatchFetch(`${ORIGIN}${path}`, { method: body ? 'POST' : 'GET', headers: h, body: body && JSON.stringify(body) })
  return { status: res.status, body: await res.json().catch(() => null) }
}
const jwt = await token()
const ASK = { version: 1, question: 'How should I progress my squats?', history: [], context: {} }

check('no Access token → 401', (await call('/api/coach', { body: ASK })).status === 401)
check('a stranger\'s valid token → 401', (await call('/api/coach', { body: ASK, jwt: await token({ email: 'x@example.com' }) })).status === 401)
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
await db.prepare('update ai_settings set enabled = 0').run()
check('owner switch pauses it', (await call('/api/coach', { body: ASK, jwt })).body?.error === 'paused' && providerCalls === 1)
check('other paths fall through to the app', (await mf.dispatchFetch(`${ORIGIN}/progress`)).status === 200)
await mf.dispose()
console.log(`\n${results.filter(Boolean).length}/${results.length} runtime checks passed`)
process.exit(results.every(Boolean) ? 0 : 1)
