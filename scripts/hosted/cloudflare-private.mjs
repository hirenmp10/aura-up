// The friends-only Cloudflare deployment: the D1 database for the AI gateway and its sign-in sessions, the Pages
// configuration (Sign in with Google is built into the site's own functions), "fail closed" when the free daily
// request allowance runs out, a gate that checks the published site really asks for sign-in, and rollback.
//
//   node scripts/hosted/cloudflare-private.mjs check      read-only: what exists and what is missing
//   node scripts/hosted/cloudflare-private.mjs setup      creates or fixes what is missing (only with DRY_RUN=false)
//   node scripts/hosted/cloudflare-private.mjs config     writes cloudflare/wrangler.toml, dist/_routes.json and the secrets file
//   node scripts/hosted/cloudflare-private.mjs gate URL…  fails unless every URL asks a visitor to sign in
//   node scripts/hosted/cloudflare-private.mjs rollback   puts the previous production deployment back (DRY_RUN=false)
//   node scripts/hosted/cloudflare-private.mjs evidence   read-only: Cloudflare's own log of recent Workers AI calls
//
// Settings come from the environment (the GitHub "hosted" environment in the deploy workflow):
//   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_PROJECT_NAME, APP_URL (https://<project>.pages.dev),
//   GOOGLE_CLIENT_ID (a variable: the Web client ID from Google Cloud; it is public, not a secret),
//   BETA_EMAILS and OWNER_EMAILS (comma-separated; never printed), optional AI_* limits.
// The token goes only to api.cloudflare.com in a header. Emails go only to the Pages secrets; the log shows how many
// there are, never which. No Cloudflare Access / Zero Trust feature is used (Sprint 10).
import { appendFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const API = 'https://api.cloudflare.com/client/v4'
export const D1_NAME = 'aura-up-coach'
export const COMPATIBILITY_DATE = '2025-09-01'

const EMAIL = /^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/
/** Lower-cased, unique, valid emails from any number of comma/space separated lists. */
export function emailsFrom(...lists) {
  return [...new Set(lists.flatMap((l) => String(l ?? '').split(/[,;\s]+/)).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL.test(e)))].sort()
}

const describe = (body) => (body?.errors ?? []).map((e) => `${e.code}: ${e.message}`).join('; ') || 'no details'

function client({ token, accountId, fetch = globalThis.fetch }) {
  const call = async (method, path, body) => {
    let res
    try {
      res = await fetch(`${API}/accounts/${accountId}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) }),
      })
    } catch (e) {
      return { status: 0, body: { errors: [{ code: 'network', message: String(e?.message ?? e) }] } }
    }
    let json = null
    try { json = await res.json() } catch { /* not JSON */ }
    return { status: res.status, body: json }
  }
  return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), put: (p, b) => call('PUT', p, b), patch: (p, b) => call('PATCH', p, b) }
}

const denied = (r) => r.status === 401 || r.status === 403 || (r.body?.errors ?? []).some((e) => e.code === 10000 || e.code === 9109)
/** Cloudflare's own reason for a refusal (status, error code, message): never a token or a value of ours. */
const said = (r) => {
  const e = (r.body?.errors ?? [])[0]
  const msg = e?.message ? ` "${String(e.message).replace(/[\r\n"]/g, ' ').slice(0, 120)}"` : ''
  return ` (Cloudflare said: HTTP ${r.status}${e?.code ? `, code ${e.code}` : ''}${msg})`
}
const hostOf = (url) => { try { return new URL(url).host } catch { return '' } }

export const GOOGLE_CLIENT = /^[0-9]{6,30}-[a-z0-9]{10,64}\.apps\.googleusercontent\.com$/
const PROJECT = /^[a-z0-9][a-z0-9-]{0,57}$/

/**
 * Reads what exists. Returns { ok, lines, outputs, state } and never changes anything. `ok` is false only for
 * problems a setup run can't fix by itself (missing token permissions, no Google client ID, no emails).
 */
export async function checkPrivate({ token, accountId, appUrl, expectedOrigin, project = 'aura-up', clientId, beta, owners, fetch }) {
  const lines = []
  const ok = (m) => lines.push(`ok  ${m}`)
  const todo = (m) => lines.push(`--  ${m}`)
  const errors = []
  const fail = (m) => { errors.push(m); lines.push(`::error::${m}`) }
  const warn = (m) => lines.push(`::warning::${m}`)
  const api = client({ token, accountId, fetch })
  const host = hostOf(appUrl)
  const emails = emailsFrom(beta, owners)
  const state = { host, emails, project, d1: null, pages: null, failOpen: null }

  if (!/^[0-9a-f]{32}$/.test(accountId ?? '')) fail('CLOUDFLARE_ACCOUNT_ID should be the 32-character account ID')
  if (!/^https:\/\/[a-z0-9][a-z0-9-]*\.pages\.dev$/.test(appUrl ?? '')) fail(`APP_URL must be the project's https://<name>.pages.dev address (got "${host || appUrl}")`)
  if (!PROJECT.test(project ?? '')) fail('CLOUDFLARE_PROJECT_NAME should be a Pages project name (lower-case letters, digits and dashes)')
  if (errors.length) return { ok: false, lines, outputs: {}, state }
  // Each problem is reported and the account is still checked, so one dry run lists everything missing.
  if (emails.length === 0) fail('BETA_EMAILS is empty: add the invited emails (comma-separated) as a secret in the hosted environment')
  else ok(`${emails.length} invited email(s), ${emailsFrom(owners).length} owner(s)`)
  if (!clientId) fail('GOOGLE_CLIENT_ID is missing: create a Web OAuth client in Google Cloud (Authorized JavaScript origin: ' + `https://${host}` + ') and add its client ID as a variable in the hosted environment')
  else if (!GOOGLE_CLIENT.test(clientId)) fail('GOOGLE_CLIENT_ID doesn\'t look like a Google Web client ID (…-….apps.googleusercontent.com)')
  else ok('Google client ID is set')

  // A Google client ID does not reveal its registered origins. Compare the operator's
  // expected origin to the actual Pages address before any database or policy writes.
  if (expectedOrigin && expectedOrigin !== appUrl) {
    fail(`Pages assigned ${appUrl}. Confirm this address in your Pages account, then set the Google JavaScript origin and hosted APP_URL to it before retrying.`)
  }
  const d1 = await api.get(`/d1/database?name=${D1_NAME}`)
  if (denied(d1)) fail('The token can\'t read D1. Add "D1 · Edit" to CLOUDFLARE_API_TOKEN' + said(d1))
  else {
    state.d1 = (d1.body?.result ?? []).find((d) => d.name === D1_NAME) ?? null
    state.d1 ? ok(`D1 database ${D1_NAME} exists`) : todo(`will create the D1 database ${D1_NAME} (free plan: up to 10 databases, 5 GB)`)
  }

  // Fail closed: on Workers Free, when the daily request allowance runs out, "fail open" would serve the static app
  // without running the sign-in gate. It must be off for production and previews.
  const pages = await api.get(`/pages/projects/${project}`)
  if (denied(pages)) fail('The token can\'t read Pages. Add "Cloudflare Pages · Edit" to CLOUDFLARE_API_TOKEN' + said(pages))
  else if (pages.body?.success) {
    state.pages = pages.body.result
    const configs = state.pages.deployment_configs ?? {}
    state.failOpen = ['production', 'preview'].filter((e) => configs[e]?.fail_open !== false)
    state.failOpen.length ? todo(`will set ${state.failOpen.join(' and ')} to fail closed when the free daily request allowance runs out`) : ok('production and previews fail closed when the free daily request allowance runs out')
  } else todo(`will set the new project ${project} to fail closed when the free daily request allowance runs out`)

  // Only the live-evidence check reads AI Gateway; a deploy works without it, so a missing permission is a warning.
  const gateways = await api.get('/ai-gateway/gateways?per_page=50')
  if (denied(gateways)) warn('The token can\'t read AI Gateway. Add "AI Gateway · Read" to CLOUDFLARE_API_TOKEN for the live-evidence check (a deploy works without it)' + said(gateways))
  else if (gateways.body?.success) {
    const found = (gateways.body.result ?? []).some((g) => g.id === 'default')
    ok(`the token can read AI Gateway (${found ? 'gateway "default" exists' : 'Cloudflare creates gateway "default" on the first AI request'})`)
  }

  // Access is no longer used. A token that can still read it has permissions left over from Sprint 09: say so, once.
  const access = await api.get('/access/apps?per_page=1')
  if (access.body?.success) warn('CLOUDFLARE_API_TOKEN still has Cloudflare Access permissions, which nothing uses any more. Remove "Access: Apps and Policies · Edit" and "Access: Organizations, Identity Providers, and Groups · Edit" from the token')
  return {
    ok: errors.length === 0,
    lines,
    state,
    outputs: { d1_id: state.d1?.uuid ?? '' },
  }
}

/** Sets production and previews to fail closed (Pages "fail_open": false). */
async function failClosed(api, project) {
  const r = await api.patch(`/pages/projects/${project}`, { deployment_configs: { production: { fail_open: false }, preview: { fail_open: false } } })
  const configs = r.body?.result?.deployment_configs ?? {}
  return r.body?.success === true && configs.production?.fail_open === false && configs.preview?.fail_open === false
}

/** Creates or fixes what checkPrivate found missing. Only with apply=true; otherwise it reports the plan. */
export async function setupPrivate(options) {
  const checked = await checkPrivate(options)
  if (!checked.ok || !options.apply) return checked
  const { lines, state } = checked
  const api = client(options)
  const fail = (m) => { lines.push(`::error::${m}`); return { ok: false, lines, state, outputs: {} } }

  if (!state.pages) return fail(`The Pages project ${state.project} doesn't exist yet; create it before setup`)
  if (state.pages.subdomain !== state.host) return fail('Pages returned a different or missing project hostname. Check APP_URL before setup.')
  if (!state.d1) {
    const d = await api.post('/d1/database', { name: D1_NAME })
    if (!d.body?.success) return fail(`Couldn't create the D1 database (${describe(d.body)})`)
    state.d1 = d.body.result
    lines.push(`ok  created the D1 database ${D1_NAME}`)
  }
  if (state.failOpen.length) {
    if (!(await failClosed(api, state.project))) return fail('Couldn\'t set the Pages project to fail closed; nothing was published')
    lines.push('ok  production and previews now fail closed when the free daily request allowance runs out')
  }
  return { ok: true, lines, state, outputs: { d1_id: state.d1.uuid ?? '' } }
}

const LIMIT_VARS = ['AI_PER_MINUTE', 'AI_PER_DAY', 'AI_PER_DAY_TOTAL', 'AI_MONTHLY_TOKENS_PER_USER', 'AI_MONTHLY_TOKENS_TOTAL', 'AI_MAX_OUTPUT_TOKENS', 'AI_TIMEOUT_MS', 'AI_RETRIES']
const tomlString = (v) => JSON.stringify(String(v))

/**
 * The Pages configuration for the deploy (cloudflare/wrangler.toml): the D1 and Workers AI bindings and the
 * non-secret settings. It becomes the source of truth for those in the Pages project. Secrets are separate.
 */
export function wranglerToml({ project, appUrl, clientId, d1Id, env = {} }) {
  if (!PROJECT.test(project ?? '')) throw new Error('bad project name')
  if (!GOOGLE_CLIENT.test(clientId ?? '')) throw new Error('the Google client ID is missing')
  if (!/^[0-9a-f-]{36}$/.test(d1Id ?? '')) throw new Error('the D1 database id is missing')
  const vars = {
    APP_ORIGIN: new URL(appUrl).origin,
    GOOGLE_CLIENT_ID: clientId,
    PUBLIC_GOOGLE_SIGNIN: env.PUBLIC_GOOGLE_SIGNIN === 'true' ? 'true' : 'false',
    ...(/^\d{1,2}$/.test(env.SESSION_DAYS ?? '') && { SESSION_DAYS: env.SESSION_DAYS }),
    ...(/^\d{1,3}$/.test(env.SESSION_IDLE_HOURS ?? '') && { SESSION_IDLE_HOURS: env.SESSION_IDLE_HOURS }),
    AI_ENABLED: env.AI_ENABLED === 'false' ? 'false' : 'true',
    AI_PROVIDER: env.AI_PROVIDER || 'workers-ai',
    AI_GATEWAY_ID: env.AI_GATEWAY_ID ?? 'default',
    ...(env.AI_MODEL && { AI_MODEL: env.AI_MODEL }),
    ...Object.fromEntries(LIMIT_VARS.filter((k) => /^\d{1,10}$/.test(env[k] ?? '')).map((k) => [k, env[k]])),
  }
  return [
    '# Written by scripts/hosted/cloudflare-private.mjs during a deploy. Not committed.',
    `name = ${tomlString(project)}`,
    'pages_build_output_dir = "../dist"',
    `compatibility_date = ${tomlString(COMPATIBILITY_DATE)}`,
    '',
    '[vars]',
    ...Object.entries(vars).map(([k, v]) => `${k} = ${tomlString(v)}`),
    '',
    '[[d1_databases]]',
    'binding = "DB"',
    `database_name = ${tomlString(D1_NAME)}`,
    `database_id = ${tomlString(d1Id)}`,
    'migrations_dir = "migrations"',
    '',
    '[ai]',
    'binding = "AI"',
    '',
  ].join('\n')
}

/**
 * dist/_routes.json: every request runs the functions, so the sign-in gate sees every page, file and preview.
 * (Without Functions in the path a static file would be served without a session check.)
 */
export const ROUTES = { version: 1, include: ['/*'], exclude: [] }

/** The Pages secrets: the invite list, the owners and, for a key-based provider, its key. */
export function secrets(env) {
  const out = { BETA_EMAILS: emailsFrom(env.BETA_EMAILS, env.OWNER_EMAILS).join(','), OWNER_EMAILS: emailsFrom(env.OWNER_EMAILS).join(',') }
  if (env.AI_API_KEY) out.AI_API_KEY = env.AI_API_KEY
  return out
}

/**
 * The gate: every URL must ask a visitor who isn't signed in to sign in, and show nothing else. Pages get the Google
 * sign-in page (the app's own address) or "This address is private" (any other address of the project), the API
 * answers 401 JSON and a built file a bare 401. A 200, a redirect or a "not set up" page means it isn't safe.
 */
export async function checkProtected({ urls, publicGoogle = false, fetch = globalThis.fetch }) {
  const lines = []
  let ok = true
  for (const url of urls) {
    let res
    let path = ''
    try { path = new URL(url).pathname } catch { /* checked below */ }
    const api = path.startsWith('/api/')
    try {
      res = await fetch(url, { redirect: 'manual', headers: { accept: api ? 'application/json' : 'text/html' }, cache: 'no-store' })
    } catch (e) {
      ok = false
      lines.push(`::error::${url} could not be reached (${e?.message ?? e})`)
      continue
    }
    const text = await res.text().catch(() => '')
    if (publicGoogle && url === urls[0] && !(res.status === 401 && text.includes('data-aura-signin="google"') && text.includes('start your own fitness journal'))) {
      ok = false
      lines.push('::error::Expected verified Google registration at the production origin')
      continue
    }
    const what = api ? (res.status === 401 && /"error":\s*"signed_out"/.test(text) ? 'refuses without a session' : '')
      : res.status !== 401 ? ''
      : text.includes('data-aura-signin="google"') ? 'shows the Google sign-in page'
      : text.includes('This address is private') ? 'is locked (only the app\'s own address can sign in)'
      : text.trim() === 'Sign in required' ? 'refuses without a session'
      : ''
    const store = res.headers.get('cache-control') ?? ''
    if (what && /no-store/.test(store)) lines.push(`ok  ${url} ${what}`)
    else {
      ok = false
      const why = res.status === 503 ? ' (the site says it isn\'t set up: check GOOGLE_CLIENT_ID, the invite list and the D1 binding)' : ''
      lines.push(`::error::${url} is NOT protected: answered ${res.status}${res.headers.get('location') ? ' with a redirect' : ''}${what ? ' without no-store' : ''} instead of asking to sign in${why}`)
    }
  }
  return { ok, lines }
}

/** Puts the newest earlier successful production deployment back. Reports the plan unless apply=true. */
export async function rollbackPrivate({ token, accountId, project, apply, fetch }) {
  const api = client({ token, accountId, fetch })
  const lines = []
  const p = await api.get(`/pages/projects/${project}`)
  if (!p.body?.success) return { ok: false, lines: [`::error::Can't read the Pages project ${project} (${describe(p.body)})`] }
  const current = p.body.result?.canonical_deployment?.id
  const list = await api.get(`/pages/projects/${project}/deployments?env=production&per_page=25`)
  if (!list.body?.success) return { ok: false, lines: [`::error::Can't list deployments (${describe(list.body)})`] }
  const earlier = (list.body.result ?? [])
    .filter((d) => d.id !== current && d.environment === 'production' && d.latest_stage?.name === 'deploy' && d.latest_stage?.status === 'success')
    .sort((a, b) => String(b.created_on).localeCompare(String(a.created_on)))[0]
  if (!earlier) return { ok: false, lines: ['::error::There is no earlier successful production deployment to go back to'] }
  lines.push(`${apply ? 'Rolling back' : 'Dry run: would roll back'} from ${current ?? 'the current deployment'} to ${earlier.id} (${String(earlier.created_on).slice(0, 16)})`)
  if (!apply) return { ok: true, lines }
  const r = await api.post(`/pages/projects/${project}/deployments/${earlier.id}/rollback`)
  if (!r.body?.success) return { ok: false, lines: [...lines, `::error::Rollback failed (${describe(r.body)})`] }
  lines.push(`ok  production now serves ${earlier.id}. The database is unchanged: migrations only ever add, so the older code still works with it`)
  return { ok: true, lines }
}

export const DEFAULT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
const LOG_ID = /^[A-Za-z0-9-]{8,80}$/

/**
 * Live evidence from Cloudflare itself: the AI Gateway's log of the Workers AI calls the coach made in the last
 * `hours`. Only metadata is read (time, model, status, token counts); prompts and answers are never fetched.
 * LIVE_VERIFIED needs at least one uncached, successful Workers AI call with the configured model and output tokens,
 * and, when `ref` is given (the "ref …" an answer in the app shows), a log whose ID ends with it.
 */
export async function liveEvidence({ token, accountId, gateway = 'default', model = DEFAULT_MODEL, ref = '', hours = 24, now = Date.now(), fetch }) {
  const api = client({ token, accountId, fetch })
  const lines = []
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(gateway)) return { ok: false, verified: false, lines: ['::error::AI_GATEWAY_ID is not a gateway ID'] }
  if (ref && !/^[A-Za-z0-9-]{4,80}$/.test(ref)) return { ok: false, verified: false, lines: ['::error::the ref should be the letters and digits after "ref …" in the app'] }
  const since = new Date(now - hours * 3_600_000).toISOString()
  const r = await api.get(`/ai-gateway/gateways/${gateway}/logs?per_page=50&order_by=created_at&order_by_direction=desc&start_date=${encodeURIComponent(since)}`)
  if (denied(r)) return { ok: false, verified: false, lines: ['::error::The token can\'t read AI Gateway logs. Add "AI Gateway · Read" to CLOUDFLARE_API_TOKEN'] }
  if (!r.body?.success) return { ok: false, verified: false, lines: [`::error::Can't read the AI Gateway logs (${describe(r.body)})`] }
  const logs = (r.body.result ?? []).filter((l) => LOG_ID.test(String(l.id ?? '')))
  lines.push(`${logs.length} AI Gateway log(s) in the last ${hours} h for gateway "${gateway}"`)
  for (const l of logs.slice(0, 20)) {
    lines.push(`  ${String(l.created_at).slice(0, 19)}  …${String(l.id).slice(-8)}  ${l.provider}  ${l.model}  ${l.success ? 'ok' : 'failed'} ${l.status_code ?? ''}  in ${l.tokens_in ?? '?'} / out ${l.tokens_out ?? '?'} tokens${l.cached ? '  (cached)' : ''}`)
  }
  const genuine = logs.filter((l) => l.provider === 'workers-ai' && l.model === model && l.success === true && l.cached !== true && Number(l.tokens_out) > 0)
  const matched = ref ? genuine.filter((l) => String(l.id).endsWith(ref)) : genuine
  const verified = matched.length > 0
  if (verified) lines.push(`LIVE_VERIFIED  Cloudflare logged ${matched.length} successful Workers AI call(s) with ${model}${ref ? ` including …${ref}` : ''}`)
  else if (ref && genuine.length) lines.push(`NOT VERIFIED  no successful ${model} call ends with …${ref}`)
  else lines.push(`NOT VERIFIED  no successful, uncached Workers AI call with ${model} in the last ${hours} h. Ask the hosted Coach one question first`)
  return { ok: true, verified, lines }
}

function output(values) {
  if (!process.env.GITHUB_OUTPUT) return
  for (const [k, v] of Object.entries(values)) if (/^[\w.:/-]*$/.test(String(v))) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`)
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  const env = process.env
  const base = { token: env.CLOUDFLARE_API_TOKEN, accountId: env.CLOUDFLARE_ACCOUNT_ID, appUrl: env.APP_URL, expectedOrigin: env.EXPECTED_APP_ORIGIN, project: env.CLOUDFLARE_PROJECT_NAME || 'aura-up', clientId: env.GOOGLE_CLIENT_ID, beta: env.BETA_EMAILS, owners: env.OWNER_EMAILS }
  let result
  if (command === 'check') result = await checkPrivate(base)
  else if (command === 'setup') result = await setupPrivate({ ...base, apply: env.DRY_RUN === 'false' })
  else if (command === 'config') {
    writeFileSync('cloudflare/wrangler.toml', wranglerToml({ project: env.CLOUDFLARE_PROJECT_NAME, appUrl: env.APP_URL, clientId: env.GOOGLE_CLIENT_ID, d1Id: env.D1_ID, env }))
    writeFileSync('dist/_routes.json', JSON.stringify(ROUTES))
    writeFileSync(rest[0] ?? `${env.RUNNER_TEMP ?? '.'}/pages-secrets.json`, JSON.stringify(secrets(env)), { mode: 0o600 })
    result = { ok: true, lines: ['ok  wrote cloudflare/wrangler.toml, dist/_routes.json and the secrets file'] }
  } else if (command === 'gate') {
    // A new deployment can take a little while to reach every Cloudflare location, so try for up to a minute.
    for (let i = 0; i < 6; i++) {
      result = await checkProtected({ urls: rest, publicGoogle: env.PUBLIC_GOOGLE_SIGNIN === 'true' })
      if (result.ok) break
      await new Promise((r) => setTimeout(r, 10_000))
    }
  } else if (command === 'rollback') result = await rollbackPrivate({ token: env.CLOUDFLARE_API_TOKEN, accountId: env.CLOUDFLARE_ACCOUNT_ID, project: env.CLOUDFLARE_PROJECT_NAME, apply: env.DRY_RUN === 'false' })
  else if (command === 'evidence') result = await liveEvidence({ token: env.CLOUDFLARE_API_TOKEN, accountId: env.CLOUDFLARE_ACCOUNT_ID, gateway: env.AI_GATEWAY_ID || 'default', model: env.AI_MODEL || DEFAULT_MODEL, ref: (rest[0] ?? env.EVIDENCE_REF ?? '').replace(/^…/, '') })
  else { console.error('usage: cloudflare-private.mjs check|setup|config|gate URL…|rollback|evidence [ref]'); process.exit(2) }
  for (const line of result.lines) console.log(line)
  if (result.outputs) output(result.outputs)
  if (!result.ok) process.exit(1)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
