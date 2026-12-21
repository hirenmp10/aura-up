// The friends-only Cloudflare deployment: Cloudflare Access (email one-time codes for the invited emails only), the
// D1 database for the AI gateway, the Pages configuration, a "protected before published" gate and rollback.
//
//   node scripts/hosted/cloudflare-private.mjs check      read-only: what exists and what is missing
//   node scripts/hosted/cloudflare-private.mjs setup      creates what is missing (only with DRY_RUN=false)
//   node scripts/hosted/cloudflare-private.mjs config     writes cloudflare/wrangler.toml and the secrets file
//   node scripts/hosted/cloudflare-private.mjs gate URL…  fails unless every URL sends a visitor to the Access login
//   node scripts/hosted/cloudflare-private.mjs rollback   puts the previous production deployment back (DRY_RUN=false)
//   node scripts/hosted/cloudflare-private.mjs evidence   read-only: Cloudflare's own log of recent Workers AI calls
//
// Settings come from the environment (the GitHub "hosted" environment in the deploy workflow):
//   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_PROJECT_NAME, APP_URL (https://<project>.pages.dev),
//   BETA_EMAILS and OWNER_EMAILS (comma-separated; never printed), optional AI_* limits.
// The token goes only to api.cloudflare.com in a header. Emails go only to Cloudflare (the Access policy) and to the
// Pages secrets; the log shows how many there are, never which.
import { appendFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const API = 'https://api.cloudflare.com/client/v4'
export const APP_NAME = 'Aura-Up (friends only)'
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
  return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), put: (p, b) => call('PUT', p, b) }
}

const denied = (r) => r.status === 401 || r.status === 403 || (r.body?.errors ?? []).some((e) => e.code === 10000 || e.code === 9109)
/** Cloudflare's own reason for a refusal (status, error code, message): never a token or a value of ours. */
const said = (r) => {
  const e = (r.body?.errors ?? [])[0]
  const msg = e?.message ? ` "${String(e.message).replace(/[\r\n"]/g, ' ').slice(0, 120)}"` : ''
  return ` (Cloudflare said: HTTP ${r.status}${e?.code ? `, code ${e.code}` : ''}${msg})`
}
const hostOf = (url) => { try { return new URL(url).host } catch { return '' } }

/** Does an Access application protect this host and every subdomain (preview deployments)? */
export function coversHost(app, host) {
  const uris = [app.domain, ...(app.self_hosted_domains ?? []), ...(app.destinations ?? []).filter((d) => d.type === 'public').map((d) => d.uri)]
    .filter(Boolean).map((u) => String(u).replace(/\/\*?$/, '').toLowerCase())
  return { root: uris.includes(host), previews: uris.includes(`*.${host}`) }
}

/** The Access application this deploy manages: ours by name, or one that already protects the host. */
const findApp = (apps, host) => apps.find((a) => a.name === APP_NAME) ?? apps.find((a) => a.type === 'self_hosted' && coversHost(a, host).root)

/** What the Access application should look like: the site and its previews, email codes only, invited emails only. */
export function appBody({ host, otpId, emails, existing }) {
  return {
    name: APP_NAME,
    type: 'self_hosted',
    domain: host,
    destinations: [{ type: 'public', uri: host }, { type: 'public', uri: `*.${host}` }],
    allowed_idps: [otpId],
    auto_redirect_to_identity: true,
    app_launcher_visible: false,
    session_duration: '168h',
    http_only_cookie_attribute: true,
    same_site_cookie_attribute: 'lax',
    policies: [{
      ...(existing?.policies?.[0]?.id && { id: existing.policies[0].id }),
      name: 'Invited friends',
      decision: 'allow',
      include: emails.map((email) => ({ email: { email } })),
      precedence: 1,
    }],
  }
}

/**
 * Reads what exists. Returns { ok, lines, outputs, state } and never changes anything. `ok` is false only for
 * problems a setup run can't fix by itself (no Zero Trust organisation, missing token permissions, no emails).
 */
export async function checkPrivate({ token, accountId, appUrl, beta, owners, fetch }) {
  const lines = []
  const ok = (m) => lines.push(`ok  ${m}`)
  const todo = (m) => lines.push(`--  ${m}`)
  const errors = []
  const fail = (m) => { errors.push(m); lines.push(`::error::${m}`) }
  const warn = (m) => lines.push(`::warning::${m}`)
  const api = client({ token, accountId, fetch })
  const host = hostOf(appUrl)
  const emails = emailsFrom(beta, owners)
  const state = { host, emails, teamDomain: null, otpId: null, app: null, d1: null }

  if (!/^[0-9a-f]{32}$/.test(accountId ?? '')) fail('CLOUDFLARE_ACCOUNT_ID should be the 32-character account ID')
  if (!host.endsWith('.pages.dev')) fail(`APP_URL must be the project's https://<name>.pages.dev address (got "${host || appUrl}")`)
  if (errors.length) return { ok: false, lines, outputs: {}, state }
  // An empty invite list is reported, but the account is still checked so one dry run lists everything missing.
  if (emails.length === 0) fail('BETA_EMAILS is empty: add the invited emails (comma-separated) as a secret in the hosted environment')
  else ok(`${emails.length} invited email(s), ${emailsFrom(owners).length} owner(s)`)

  const org = await api.get('/access/organizations')
  // Without Zero Trust, Cloudflare answers 403 "access.api.error.not_enabled" (code 9999): not a missing permission.
  const notEnabled = (org.body?.errors ?? []).some((e) => /not_enabled/.test(String(e.message)))
  if (notEnabled) fail('Cloudflare Zero Trust isn\'t set up for this account yet. Open Zero Trust in the Cloudflare dashboard once, pick a team name and the Free plan (Cloudflare asks for payment details even for Free; it isn\'t charged)' + said(org))
  else if (denied(org)) fail('The token can\'t read Cloudflare Access. Add "Access: Organizations, Identity Providers, and Groups · Edit" and "Access: Apps and Policies · Edit" to CLOUDFLARE_API_TOKEN' + said(org))
  else if (!org.body?.success || !org.body.result?.auth_domain) fail('Cloudflare Zero Trust isn\'t set up for this account yet. Open Zero Trust in the Cloudflare dashboard once, pick a team name and the Free plan (Cloudflare asks for payment details even for Free; it isn\'t charged)')
  else {
    state.teamDomain = `https://${org.body.result.auth_domain}`
    ok(`Zero Trust team: ${state.teamDomain}`)
    const idps = await api.get('/access/identity_providers')
    if (denied(idps)) fail('The token can\'t read Access login methods. Add "Access: Organizations, Identity Providers, and Groups · Edit" to CLOUDFLARE_API_TOKEN' + said(idps))
    else {
      state.otpId = (idps.body?.result ?? []).find((p) => p.type === 'onetimepin')?.id ?? null
      state.otpId ? ok('email one-time codes are on') : todo('will switch on email one-time codes (One-time PIN)')
    }
    const apps = await api.get('/access/apps?per_page=100')
    if (denied(apps)) fail('The token can\'t read Access applications. Add "Access: Apps and Policies · Edit" to CLOUDFLARE_API_TOKEN' + said(apps))
    else {
      state.app = findApp(apps.body?.result ?? [], host) ?? null
      if (!state.app) todo(`will create the Access application for ${host} and its previews`)
      else {
        const cover = coversHost(state.app, host)
        const invited = new Set((state.app.policies ?? []).flatMap((p) => (p.decision === 'allow' ? p.include ?? [] : [])).map((r) => r.email?.email?.toLowerCase()).filter(Boolean))
        const same = invited.size === emails.length && emails.every((e) => invited.has(e))
        ok(`Access application "${state.app.name}" exists`)
        if (!cover.root || !cover.previews) todo(`will make it protect ${host} and *.${host}`)
        if (!same) todo('will update its invite list to match BETA_EMAILS and OWNER_EMAILS')
      }
    }
  }
  const d1 = await api.get(`/d1/database?name=${D1_NAME}`)
  if (denied(d1)) fail('The token can\'t read D1. Add "D1 · Edit" to CLOUDFLARE_API_TOKEN' + said(d1))
  else {
    state.d1 = (d1.body?.result ?? []).find((d) => d.name === D1_NAME) ?? null
    state.d1 ? ok(`D1 database ${D1_NAME} exists`) : todo(`will create the D1 database ${D1_NAME} (free plan: up to 10 databases, 5 GB)`)
  }
  // Only the live-evidence check reads AI Gateway; a deploy works without it, so a missing permission is a warning.
  const gateways = await api.get('/ai-gateway/gateways?per_page=50')
  if (denied(gateways)) warn('The token can\'t read AI Gateway. Add "AI Gateway · Read" to CLOUDFLARE_API_TOKEN for the live-evidence check (a deploy works without it)' + said(gateways))
  else if (gateways.body?.success) {
    const found = (gateways.body.result ?? []).some((g) => g.id === 'default')
    ok(`the token can read AI Gateway (${found ? 'gateway "default" exists' : 'Cloudflare creates gateway "default" on the first AI request'})`)
  }
  return {
    ok: errors.length === 0,
    lines,
    state,
    outputs: { team_domain: state.teamDomain ?? '', aud: state.app?.aud ?? '', d1_id: state.d1?.uuid ?? '' },
  }
}

/** Creates or updates what checkPrivate found missing. Only with apply=true; otherwise it reports the plan. */
export async function setupPrivate(options) {
  const checked = await checkPrivate(options)
  if (!checked.ok || !options.apply) return checked
  const { lines, state } = checked
  const api = client(options)
  const fail = (m) => { lines.push(`::error::${m}`); return { ok: false, lines, state, outputs: {} } }

  if (!state.otpId) {
    const r = await api.post('/access/identity_providers', { name: 'Email code', type: 'onetimepin', config: {} })
    if (!r.body?.success) return fail(`Couldn't switch on email one-time codes (${describe(r.body)})`)
    state.otpId = r.body.result.id
    lines.push('ok  switched on email one-time codes')
  }
  const body = appBody({ host: state.host, otpId: state.otpId, emails: state.emails, existing: state.app })
  const r = state.app ? await api.put(`/access/apps/${state.app.id}`, body) : await api.post('/access/apps', body)
  if (!r.body?.success) return fail(`Couldn't ${state.app ? 'update' : 'create'} the Access application (${describe(r.body)})`)
  state.app = r.body.result
  lines.push(`ok  Access application protects ${state.host} and *.${state.host} for ${state.emails.length} invited email(s)`)

  if (!state.d1) {
    const d = await api.post('/d1/database', { name: D1_NAME })
    if (!d.body?.success) return fail(`Couldn't create the D1 database (${describe(d.body)})`)
    state.d1 = d.body.result
    lines.push(`ok  created the D1 database ${D1_NAME}`)
  }
  return { ok: true, lines, state, outputs: { team_domain: state.teamDomain, aud: state.app.aud ?? '', d1_id: state.d1.uuid ?? '' } }
}

const LIMIT_VARS = ['AI_PER_MINUTE', 'AI_PER_DAY', 'AI_PER_DAY_TOTAL', 'AI_MONTHLY_TOKENS_PER_USER', 'AI_MONTHLY_TOKENS_TOTAL', 'AI_MAX_OUTPUT_TOKENS', 'AI_TIMEOUT_MS', 'AI_RETRIES']
const tomlString = (v) => JSON.stringify(String(v))

/**
 * The Pages configuration for the deploy (cloudflare/wrangler.toml): the D1 and Workers AI bindings and the
 * non-secret settings. It becomes the source of truth for those in the Pages project. Secrets are separate.
 */
export function wranglerToml({ project, appUrl, teamDomain, aud, d1Id, env = {} }) {
  if (!/^[a-z0-9][a-z0-9-]{0,57}$/.test(project)) throw new Error('bad project name')
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(teamDomain ?? '')) throw new Error('the Zero Trust team domain is missing')
  if (!/^[a-f0-9]{64}$/.test(aud ?? '')) throw new Error('the Access application audience tag is missing')
  if (!/^[0-9a-f-]{36}$/.test(d1Id ?? '')) throw new Error('the D1 database id is missing')
  const vars = {
    APP_ORIGIN: new URL(appUrl).origin,
    ACCESS_TEAM_DOMAIN: teamDomain,
    ACCESS_AUD: aud,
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

/** The Pages secrets: the invite list, the owners and, for a key-based provider, its key. */
export function secrets(env) {
  const out = { BETA_EMAILS: emailsFrom(env.BETA_EMAILS, env.OWNER_EMAILS).join(','), OWNER_EMAILS: emailsFrom(env.OWNER_EMAILS).join(',') }
  if (env.AI_API_KEY) out.AI_API_KEY = env.AI_API_KEY
  return out
}

/**
 * The gate: every URL must send a visitor who isn't signed in to the Access login of this team. A page, an API
 * answer or a redirect anywhere else means the site would be public, so nothing is published.
 */
export async function checkProtected({ urls, teamDomain, fetch = globalThis.fetch }) {
  const lines = []
  let ok = true
  const team = hostOf(teamDomain)
  for (const url of urls) {
    let res
    try {
      res = await fetch(url, { redirect: 'manual', headers: { accept: 'text/html' } })
    } catch (e) {
      ok = false
      lines.push(`::error::${url} could not be reached (${e?.message ?? e})`)
      continue
    }
    const location = res.headers.get('location') ?? ''
    let target = ''
    try { target = new URL(location, url).host } catch { /* none */ }
    const toLogin = [301, 302, 303, 307, 308].includes(res.status) && (target === team || (target === hostOf(url) && location.includes('/cdn-cgi/access/login')))
    if (toLogin) lines.push(`ok  ${url} asks for the Access login`)
    else { ok = false; lines.push(`::error::${url} is NOT protected: answered ${res.status}${location ? ` → ${target}` : ''} instead of the Access login`) }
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
  const base = { token: env.CLOUDFLARE_API_TOKEN, accountId: env.CLOUDFLARE_ACCOUNT_ID, appUrl: env.APP_URL, beta: env.BETA_EMAILS, owners: env.OWNER_EMAILS }
  let result
  if (command === 'check') result = await checkPrivate(base)
  else if (command === 'setup') result = await setupPrivate({ ...base, apply: env.DRY_RUN === 'false' })
  else if (command === 'config') {
    writeFileSync('cloudflare/wrangler.toml', wranglerToml({ project: env.CLOUDFLARE_PROJECT_NAME, appUrl: env.APP_URL, teamDomain: env.ACCESS_TEAM_DOMAIN, aud: env.ACCESS_AUD, d1Id: env.D1_ID, env }))
    writeFileSync(rest[0] ?? `${env.RUNNER_TEMP ?? '.'}/pages-secrets.json`, JSON.stringify(secrets(env)), { mode: 0o600 })
    result = { ok: true, lines: ['ok  wrote cloudflare/wrangler.toml and the secrets file'] }
  } else if (command === 'gate') {
    // Access changes can take a little while to reach every Cloudflare location, so try for up to a minute.
    for (let i = 0; i < 6; i++) {
      result = await checkProtected({ urls: rest, teamDomain: env.ACCESS_TEAM_DOMAIN })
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
