// Hosted Auth settings for Aura-Up, through the Supabase Management API.
// It reads the project's current settings, works out the few changes Aura-Up
// needs, prints them (never a secret value), and sends them only with --apply.
//
//   SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=… APP_URL=https://… node scripts/hosted/auth-config.mjs [--apply]
//
// What it changes:
// * site_url becomes APP_URL, and APP_URL is added to the redirect allow list (existing entries are kept).
// * The friends-only hook is switched on (FRIENDS_ONLY=false leaves it alone).
// * Custom SMTP from SMTP_* is set only when the project has none yet: an SMTP
//   server set in the dashboard is never replaced.
// It never changes email confirmation, sign-up switches, JWT or provider settings.
import { pathToFileURL } from 'node:url'

export const HOOK_URI = 'pg-functions://postgres/public/hook_friends_only'
const SECRET_FIELDS = new Set(['smtp_pass'])

/** https origin only, no path/query/credentials, e.g. https://aura-up.pages.dev */
export function appOrigin(raw) {
  let url
  try { url = new URL(String(raw ?? '').trim()) } catch { throw new Error('APP_URL must be a full https address such as https://aura-up.pages.dev') }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    throw new Error('APP_URL must be an https origin with no path, query or credentials, such as https://aura-up.pages.dev')
  }
  return url.origin
}

/** Returns { patch, changes, notes }. `current` is the GET /config/auth response. */
export function planAuthConfig(current, env) {
  const origin = appOrigin(env.APP_URL)
  const want = {}
  const notes = []

  want.site_url = origin
  const list = String(current.uri_allow_list ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  for (const entry of [origin, `${origin}/**`]) if (!list.includes(entry)) list.push(entry)
  want.uri_allow_list = list.join(',')

  if (env.FRIENDS_ONLY !== 'false') {
    want.hook_before_user_created_enabled = true
    want.hook_before_user_created_uri = HOOK_URI
  } else {
    notes.push('FRIENDS_ONLY=false: the friends-only hook was left as it is. Anyone with the link can sign up.')
  }

  const smtpGiven = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_ADMIN_EMAIL'].every((k) => env[k])
  if (current.smtp_host) {
    notes.push('Custom SMTP is already set on the project; it was left unchanged.')
  } else if (smtpGiven) {
    Object.assign(want, {
      smtp_host: env.SMTP_HOST,
      smtp_port: String(env.SMTP_PORT),
      smtp_user: env.SMTP_USER,
      smtp_pass: env.SMTP_PASS,
      smtp_admin_email: env.SMTP_ADMIN_EMAIL,
      smtp_sender_name: env.SMTP_SENDER_NAME || 'Aura-Up',
    })
    // Through the API the email limit otherwise stays at the built-in sender's 2 per hour.
    if (!(Number(current.rate_limit_email_sent) >= 30)) want.rate_limit_email_sent = 30
  } else {
    notes.push('No custom SMTP: Supabase\'s built-in sender only mails members of your Supabase organisation (2 per hour), so friends will not get their confirmation email. Add SMTP_* secrets (see docs/sprint-04/HOSTING.md).')
  }

  if (current.mailer_autoconfirm) notes.push('Email confirmation is off on the project (mailer_autoconfirm). This script does not change it.')

  const patch = {}
  const changes = []
  for (const [key, value] of Object.entries(want)) {
    if (current[key] === value) continue
    patch[key] = value
    changes.push(SECRET_FIELDS.has(key) ? `${key}: (secret set)` : `${key}: ${JSON.stringify(current[key] ?? null)} → ${JSON.stringify(value)}`)
  }
  return { patch, changes, notes }
}

/**
 * After --apply: '' when the project now refuses strangers, else the problem. Read back from the Management API,
 * so a PATCH that answered 200 but did not take effect still fails the deploy instead of leaving sign-up open.
 */
export function friendsOnlyProblem(after, env) {
  if (env.FRIENDS_ONLY === 'false') return ''
  if (after?.hook_before_user_created_enabled !== true) return 'the friends-only sign-up hook is not switched on'
  if (after?.hook_before_user_created_uri !== HOOK_URI) return `the sign-up hook points at ${JSON.stringify(after?.hook_before_user_created_uri ?? null)}, not ${HOOK_URI}`
  return ''
}

async function api(method, path, token, body) {
  const res = await fetch(`https://api.supabase.com/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) throw new Error(`Supabase Management API ${method} ${path} answered ${res.status}`)
  return res.json()
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const apply = process.argv.includes('--apply')
  const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_REF: ref } = process.env
  try {
    if (!token || !/^[a-z]{20}$/.test(ref ?? '')) throw new Error('SUPABASE_ACCESS_TOKEN and a 20-letter SUPABASE_PROJECT_REF are required')
    const current = await api('GET', `/projects/${ref}/config/auth`, token)
    const { patch, changes, notes } = planAuthConfig(current, process.env)
    for (const n of notes) console.log(`NOTE  ${n}`)
    if (!changes.length) console.log('Auth settings already match; nothing to change.')
    else {
      console.log(`${apply ? 'Changing' : 'Would change (dry run)'}:`)
      for (const c of changes) console.log(`  ${c}`)
      if (apply) {
        await api('PATCH', `/projects/${ref}/config/auth`, token, patch)
        console.log('Auth settings updated.')
      }
    }
    if (apply) {
      const problem = friendsOnlyProblem(await api('GET', `/projects/${ref}/config/auth`, token), process.env)
      if (problem) throw new Error(`Read back after applying: ${problem}. Anyone with the link could sign up.`)
      if (process.env.FRIENDS_ONLY !== 'false') console.log('Read back: friends-only sign-up hook is on.')
    }
  } catch (err) {
    console.error(err.message)
    process.exit(1)
  }
}
