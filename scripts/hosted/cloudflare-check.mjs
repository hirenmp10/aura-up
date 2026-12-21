// Checks the Cloudflare settings the deploy uses, reading only: the API token is valid and active, it can see
// Cloudflare Pages in CLOUDFLARE_ACCOUNT_ID, and whether the Pages project exists and at which address.
// Nothing is created or changed. The token is sent only in a request header to api.cloudflare.com and is never
// printed; Cloudflare's error codes and messages are printed, and they never contain the token.
//
// Writes exists=true|false, app_url and production_branch to $GITHUB_OUTPUT when that is set.
// Usage: CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_PROJECT_NAME=aura-up node scripts/hosted/cloudflare-check.mjs
import { appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const API = 'https://api.cloudflare.com/client/v4'
const DAY = 86_400_000

const describe = (body) => (body?.errors ?? []).map((e) => `${e.code}: ${e.message}`).join('; ') || 'no details'

/**
 * Runs every check and returns { ok, lines, outputs }. `lines` are what to print (prefixed ok/warning/error),
 * `outputs` what the workflow uses. `fetch` and `now` are injectable for tests.
 */
export async function checkCloudflare({ token, accountId, project, fetch = globalThis.fetch, now = Date.now() }) {
  const lines = []
  const ok = (m) => lines.push(`ok  ${m}`)
  const warn = (m) => lines.push(`::warning::${m}`)
  const fail = (m) => { lines.push(`::error::${m}`); return { ok: false, lines, outputs: {} } }

  if (!token) return fail('CLOUDFLARE_API_TOKEN is empty')
  if (/\s/.test(token)) return fail('CLOUDFLARE_API_TOKEN contains a space or line break: paste it again without them')
  if (!/^[0-9a-f]{32}$/.test(accountId ?? '')) return fail('CLOUDFLARE_ACCOUNT_ID should be the 32-character account ID (letters a–f and digits) from the Cloudflare dashboard')
  if (!/^[a-z0-9][a-z0-9-]{0,57}$/.test(project ?? '')) return fail('CLOUDFLARE_PROJECT_NAME: lowercase letters, digits and dashes')

  const get = async (path) => {
    let res
    try {
      res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } })
    } catch (e) {
      return { status: 0, body: { errors: [{ code: 'network', message: String(e?.message ?? e) }] } }
    }
    let body = null
    try { body = await res.json() } catch { /* not JSON */ }
    return { status: res.status, body }
  }

  // 1. The token itself. User tokens and account-owned tokens have different verify endpoints.
  let verify = await get('/user/tokens/verify')
  let kind = 'user'
  if (!verify.body?.success) {
    const account = await get(`/accounts/${accountId}/tokens/verify`)
    if (account.body?.success) { verify = account; kind = 'account' }
  }
  if (verify.status === 0) return fail(`Cloudflare's API could not be reached (${describe(verify.body)})`)
  if (!verify.body?.success) return fail(`CLOUDFLARE_API_TOKEN was refused by Cloudflare (${describe(verify.body)}). Create a new token and save it again`)
  const t = verify.body.result ?? {}
  if (t.status !== 'active') return fail(`CLOUDFLARE_API_TOKEN is ${t.status ?? 'not active'}`)
  if (t.not_before && Date.parse(t.not_before) > now) return fail('CLOUDFLARE_API_TOKEN is not valid yet (its start date is in the future)')
  if (t.expires_on) {
    const left = Date.parse(t.expires_on) - now
    if (left <= 0) return fail('CLOUDFLARE_API_TOKEN has expired')
    if (left < 14 * DAY) warn(`CLOUDFLARE_API_TOKEN expires in ${Math.ceil(left / DAY)} day(s)`)
  }
  ok(`CLOUDFLARE_API_TOKEN is active (${kind} token${t.expires_on ? `, expires ${t.expires_on.slice(0, 10)}` : ', no expiry'})`)

  // 2. Pages in this account. A token without the Pages permission, or a wrong account ID, fails here.
  const projects = []
  for (let page = 1; page <= 20; page++) {
    const r = await get(`/accounts/${accountId}/pages/projects?page=${page}&per_page=10`)
    if (!r.body?.success) {
      return fail(`The token can't read Cloudflare Pages in CLOUDFLARE_ACCOUNT_ID (HTTP ${r.status}; ${describe(r.body)}). ` +
        'Check that the account ID is right and the token has Account · Cloudflare Pages · Edit for that account')
    }
    const batch = r.body.result ?? []
    projects.push(...batch)
    const info = r.body.result_info ?? {}
    if (!batch.length || (info.total_pages ? page >= info.total_pages : batch.length < 10)) break
  }
  ok(`the token can read Cloudflare Pages in this account (${projects.length} project${projects.length === 1 ? '' : 's'})`)

  // 3. The project.
  const found = projects.find((p) => p.name === project)
  if (!found) {
    ok(`Pages project ${project} doesn't exist yet: a real deploy creates it with production branch main`)
    lines.push(`    Its address will be https://${project}.pages.dev, or with a suffix Cloudflare adds if that name is taken.`)
    return { ok: true, lines, outputs: { exists: 'false', app_url: '', production_branch: '' } }
  }
  const appUrl = `https://${found.subdomain || `${project}.pages.dev`}`
  ok(`Pages project ${project} exists at ${appUrl}`)
  if (found.production_branch && found.production_branch !== 'main') {
    return fail(`Pages project ${project} has production branch "${found.production_branch}", but the workflow deploys --branch=main, ` +
      'which would publish only a preview. Change the production branch to main in the project settings')
  }
  return { ok: true, lines, outputs: { exists: 'true', app_url: appUrl, production_branch: found.production_branch ?? '' } }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const result = await checkCloudflare({
    token: process.env.CLOUDFLARE_API_TOKEN ?? '',
    accountId: (process.env.CLOUDFLARE_ACCOUNT_ID ?? '').trim(),
    project: process.env.CLOUDFLARE_PROJECT_NAME || 'aura-up',
  })
  for (const line of result.lines) console.log(line)
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(result.outputs).map(([k, v]) => `${k}=${v}\n`).join(''))
  }
  process.exit(result.ok ? 0 : 1)
}
