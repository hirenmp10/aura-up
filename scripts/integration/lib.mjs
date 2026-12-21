// Pure helpers for the real-stack integration check. No network, no processes: unit-tested in tests/integration-lib.test.ts.
import { randomBytes } from 'node:crypto'

/** Every Supabase migration the clean database must have, in order. */
export const MIGRATION_VERSIONS = [
  '20261211000001', '20261211000002', '20261211000003', '20261211000004', '20261211000005',
  '20261211000006', '20261211000007', '20261211000008', '20261211000009', '20261211000010', '20261211000011',
  '20261211000012', '20261211000013', '20261211000014', '20261221000015', '20261221000016',
]

/** Parses `supabase status -o env` output (KEY="value" lines). */
export function parseEnv(text) {
  const out = {}
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line.trim())
    if (m) out[m[1]] = m[2].replace(/^"(.*)"$/, '$1')
  }
  return out
}

/** The connection details the run needs, taken from the running stack. Throws, naming what is missing. */
export function connection(env, fallbackMailUrl) {
  const api = env.API_URL
  const anon = env.ANON_KEY || env.PUBLISHABLE_KEY
  const service = env.SERVICE_ROLE_KEY || env.SECRET_KEY
  const mail = env.INBUCKET_URL || env.MAILPIT_URL || fallbackMailUrl
  const missing = [['API_URL', api], ['ANON_KEY or PUBLISHABLE_KEY', anon], ['SERVICE_ROLE_KEY or SECRET_KEY', service], ['mail inbox URL', mail]].filter(([, v]) => !v).map(([k]) => k)
  if (missing.length) throw new Error(`supabase status did not report: ${missing.join(', ')}`)
  const origin = (u) => new URL(u).origin
  return { api: origin(api), anon, service, mail: origin(mail) }
}

/** Throws unless every migration version is in `output`: one version per line, read from the database's own migration history table. */
export function checkMigrationList(output, versions = MIGRATION_VERSIONS) {
  const applied = new Set(output.split(/\r?\n/).map((l) => l.trim()))
  const missing = versions.filter((v) => !applied.has(v))
  if (missing.length) throw new Error(`migrations not applied to the database: ${missing.join(', ')}`)
}

/** A password that is random every run and meets the app's rules. Never stored in the repository. */
export const syntheticPassword = () => `${randomBytes(12).toString('base64url')}aA1!`

export const syntheticEmail = (runId, who) => `it-${who}-${runId}@example.test`

/** First action link in an email body (text or html). Returned to the caller only: never log it. */
export function extractLink(body, path) {
  const text = body.replaceAll('&amp;', '&')
  const pattern = new RegExp(`https?://[^\\s"'<>)]+${path.replaceAll('/', '\\/')}[^\\s"'<>)]*`)
  return pattern.exec(text)?.[0] ?? null
}

/**
 * Removes secrets from text before it reaches a log, a summary or an artifact.
 * Known values (passwords, keys) are replaced exactly; patterns catch tokens and email action links.
 */
export function createRedactor() {
  const known = new Set()
  const patterns = [
    [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[token]'],
    [/sb_(?:publishable|secret)_[A-Za-z0-9_-]+/g, '[key]'],
    [/(https?:\/\/[^\s"'<>)]*?)[?#&](?:[^\s"'<>)]*[&?])?(?:token|token_hash|code|access_token|refresh_token|apikey)=[^\s"'<>)]*/gi, '$1?[redacted-link-params]'],
    [/(Bearer|apikey:?)\s+[A-Za-z0-9._~+/=-]{12,}/gi, '$1 [token]'],
    [/(password|passwd|secret|api[_-]?key|service[_-]?role[_-]?key)(["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1$2[redacted]'],
  ]
  const redact = (text) => {
    let out = String(text)
    for (const value of [...known].sort((a, b) => b.length - a.length)) out = out.split(value).join('[redacted]')
    for (const [re, to] of patterns) out = out.replace(re, to)
    return out
  }
  redact.add = (...values) => values.filter((v) => typeof v === 'string' && v.length >= 6).forEach((v) => known.add(v))
  return redact
}

/** The URL without its query string or fragment, for error messages. */
export const bare = (url) => {
  try {
    const u = new URL(url)
    return `${u.origin}${u.pathname}`
  } catch {
    return '[invalid url]'
  }
}

export const FUNCTION_DEADLINE_MS = 30_000

// The stub sees receipt just after the gateway starts its timer.
export function nearDeadline(elapsed) {
  return Math.abs(elapsed - FUNCTION_DEADLINE_MS) <= 3000
}

export function promptAbort({ receiptToStop, stopToAbort, receiptToAbort }) {
  return receiptToStop >= 1750 && receiptToStop <= 3000
    && stopToAbort >= 0 && stopToAbort <= 3000 && receiptToAbort < 10_000
}

// Never interpolate arbitrary child output into the step summary. Only these
// elapsed milliseconds and a fixed RPC outcome are safe to publish.
export function coachTimingSummary(t) {
  const ms = (value) => Number.isFinite(value) ? Math.round(value) + ' ms' : 'unobserved'
  const rpc = ['ok', 'failed', 'missing'].includes(t.rpc) ? t.rpc : 'missing'
  return [
    '### Stage 10 Coach Stop',
    '- No-Stop control, receipt to close (30 s deadline) — ' + ms(t.control),
    '- Receipt to Stop — ' + ms(t.receiptToStop),
    '- Stop to UI stopped — ' + ms(t.stopToUi),
    '- Stop to cancellation RPC outcome (' + rpc + ') — ' + ms(t.stopToRpc),
    '- Stop to provider close — ' + ms(t.stopToAbort),
    '- Receipt to provider close with Stop — ' + ms(t.receiptToAbort),
  ].join('\n')
}

/** One row per stage for the end-of-run summary. */
export function summary(stages) {
  const icon = { ok: 'PASS', failed: 'FAIL', skipped: 'SKIPPED' }
  const rows = stages.map((s) => `| ${s.name} | ${icon[s.status]} | ${s.seconds === undefined ? '' : `${s.seconds.toFixed(1)} s`} |`)
  return ['| Stage | Result | Time |', '| --- | --- | --- |', ...rows].join('\n')
}
