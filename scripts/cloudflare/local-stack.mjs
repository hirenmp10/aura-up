// The local Cloudflare stack shared by the runtime check and the friends-only browser test: Wrangler bundles the
// AI gateway (cloudflare/functions) exactly as a Pages deploy would, and Miniflare runs the bundle in workerd with a
// local D1 database. A test key signs ID tokens shaped like Google's (Sign in with Google). Nothing here calls
// Cloudflare or Google.
//
// Wrangler and Miniflare are installed into a temporary folder at pinned versions, so the app's dependencies stay
// unchanged. Needs network access to the npm registry the first time.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const WRANGLER = '4.176.1'
export const MINIFLARE = '4.20260730.0'
const work = join(tmpdir(), 'aura-up-cf-runtime')
// Separate folders: Wrangler brings its own newer runtime, which this Miniflare version does not expect.
const tools = { wrangler: join(work, `wrangler-${WRANGLER}`), miniflare: join(work, `miniflare-${MINIFLARE}`) }

/** Installs the pinned tools if needed, bundles the Functions and returns Miniflare and the bundle's folder. */
export async function buildFunctions() {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  for (const [name, dir] of Object.entries(tools)) {
    if (existsSync(join(dir, 'node_modules', name, 'package.json'))) continue
    mkdirSync(dir, { recursive: true })
    execFileSync(npm, ['install', '--prefix', dir, '--no-audit', '--no-fund', '--loglevel=error', `${name}@${name === 'wrangler' ? WRANGLER : MINIFLARE}`], { stdio: 'inherit', shell: process.platform === 'win32' })
  }
  const out = join(work, 'out')
  execFileSync(process.execPath, [join(tools.wrangler, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'pages', 'functions', 'build', 'functions', '--outdir', out], {
    cwd: 'cloudflare', stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
  })
  const { Miniflare } = await import(pathToFileURL(join(tools.miniflare, 'node_modules', 'miniflare', 'dist', 'src', 'index.js')).href)
  return { Miniflare, out, options: { modules: true, modulesRoot: out, scriptPath: join(out, 'index.js'), compatibilityDate: '2025-09-01', d1Databases: { DB: 'local-db' } } }
}

/** Applies every D1 migration, in order, to Miniflare's local database. */
export async function migrate(mf) {
  const db = await mf.getD1Database('DB')
  for (const file of readdirSync('cloudflare/migrations').filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(join('cloudflare/migrations', file), 'utf8').replace(/--.*$/gm, '')
    await db.batch(sql.split(';').map((s) => s.trim()).filter(Boolean).map((s) => db.prepare(s)))
  }
  return db
}

export const GOOGLE_CERTS = 'https://www.googleapis.com/oauth2/v3/certs'
export const TEST_CLIENT_ID = '123456789012-localtestclientidonlyxxxxxxxxxxxx.apps.googleusercontent.com'

/**
 * A stand-in for Google's signing key: ID tokens shaped like the ones Sign in with Google returns (RS256, issuer
 * accounts.google.com, audience = the client ID, the sign-in page's nonce, a verified email). Serve `jwk` at
 * GOOGLE_CERTS to the code under test; nothing reaches Google.
 */
export async function testGoogle(clientId = TEST_CLIENT_ID) {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }
  const b64 = (d) => Buffer.from(d).toString('base64url')
  async function token({ nonce, ...claims } = {}) {
    const email = claims.email ?? 'friend@example.com'
    const now = Math.floor(Date.now() / 1000)
    const h = b64(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' }))
    const p = b64(JSON.stringify({ iss: 'https://accounts.google.com', aud: clientId, sub: `local-${email}`, email, email_verified: true, nonce, iat: now, exp: now + 3600, jti: crypto.randomUUID(), ...claims }))
    const s = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${h}.${p}`))
    return `${h}.${p}.${b64(new Uint8Array(s))}`
  }
  return { clientId, jwk, token, certs: GOOGLE_CERTS }
}
