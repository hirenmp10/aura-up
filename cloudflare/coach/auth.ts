/**
 * Who is signed in: Sign in with Google (Google Identity Services) gives the browser an ID token, which the
 * server checks once (signature against Google's published keys, issuer, audience = our client ID, time window,
 * verified email, the sign-in page's nonce) and then swaps for its own session. Checks follow Google's
 * "Verify the Google ID token on your server side" guide; the JWT itself is verified with `jose`.
 *
 * By default only invited people get a session: the verified email must be on BETA_EMAILS or OWNER_EMAILS, and it is
 * checked again on every request, so removing someone from the list signs them out. Everything fails closed:
 * without a well-formed client ID and at least one invited email nobody can sign in.
 *
 * Sessions are random 256-bit tokens in an HttpOnly, Secure, SameSite=Lax `__Host-` cookie. D1 keeps only the
 * token's SHA-256, the user key, the email (needed to re-check the invite list; deleted with the session) and times.
 */
import { createLocalJWKSet, errors, jwtVerify, type JSONWebKeySet } from 'jose'
import type { D1Database } from './types.ts'

export const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com']
export const GOOGLE_CERTS = 'https://www.googleapis.com/oauth2/v3/certs'
export const SESSION_COOKIE = '__Host-aura_session'
export const NONCE_COOKIE = '__Host-aura_nonce'
const CLIENT_ID = /^[0-9]{6,30}-[a-z0-9]{10,64}\.apps\.googleusercontent\.com$/
const encoder = new TextEncoder()

export interface AuthSettings {
  clientId: string
  /** lower-cased emails that may sign in (owners included) */
  allowed: Set<string>
  publicGoogle: boolean
  /** lower-cased emails that also get the owner controls */
  owners: Set<string>
  /** absolute session lifetime */
  sessionMs: number
  /** a session unused for this long ends */
  idleMs: number
}

export interface Identity {
  /** SHA-256 of "google:" + Google's stable account id (sub): the key every other table uses */
  key: string
  /** shown back to the same person only */
  email: string
  owner: boolean
  /** SHA-256 of the session token */
  session: string
  expiresAt: number
}

export const emailsFrom = (v: unknown) => new Set(String(v ?? '').split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))
const clamp = (v: unknown, def: number, min: number, max: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(max, Math.max(min, n)) : def }

/** null unless a Google client ID and at least one invited email are set and well formed. */
export function readAuth(env: Record<string, unknown>): AuthSettings | null {
  const clientId = String(env.GOOGLE_CLIENT_ID ?? '').trim()
  const owners = emailsFrom(env.OWNER_EMAILS)
  const publicGoogle = env.PUBLIC_GOOGLE_SIGNIN === 'true'
  if (publicGoogle && owners.size === 0) return null
  const allowed = new Set([...emailsFrom(env.BETA_EMAILS), ...owners])
  if (!CLIENT_ID.test(clientId) || allowed.size === 0) return null
  return {
    clientId,
    allowed,
    publicGoogle,
    owners,
    sessionMs: clamp(env.SESSION_DAYS, 7, 1, 30) * 86_400_000,
    idleMs: clamp(env.SESSION_IDLE_HOURS, 72, 1, 720) * 3_600_000,
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export const userKeyFor = (sub: string) => sha256Hex(`google:${sub}`)

/** 32 random bytes, base64url: session tokens and sign-in nonces. */
export function randomToken(bytes = 32): string {
  const raw = crypto.getRandomValues(new Uint8Array(bytes))
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) {
      const v = part.slice(i + 1).trim()
      return /^[A-Za-z0-9_-]{16,128}$/.test(v) ? v : null
    }
  }
  return null
}

export const cookie = (name: string, value: string, maxAgeSeconds: number) =>
  `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`

// ---- Google's signing keys ----
type KeyCache = { set: JSONWebKeySet; fetchedAt: number; maxAge: number }
let keys: KeyCache | null = null

/** For tests: forget cached keys. */
export function clearGoogleKeys() { keys = null }

/** Google's keys, cached for as long as Google's Cache-Control allows (5 min to 24 h); refetched at most once a minute. */
async function googleKeys(fetchFn: typeof fetch, now: number, refresh: boolean): Promise<JSONWebKeySet> {
  const fresh = keys && now - keys.fetchedAt < keys.maxAge
  if (keys && (fresh && !refresh || now - keys.fetchedAt < 60_000)) return keys.set
  const res = await fetchFn(GOOGLE_CERTS)
  if (!res.ok) throw new Error(`Google keys unavailable (${res.status})`)
  const set = (await res.json()) as JSONWebKeySet
  if (!Array.isArray(set?.keys)) throw new Error('Google keys malformed')
  const age = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1]) * 1000
  keys = { set, fetchedAt: now, maxAge: Math.min(86_400_000, Math.max(300_000, age || 3_600_000)) }
  return set
}

export type SignInResult = { ok: true; sub: string; email: string; jti: string; exp: number } | { ok: false; error: 'invalid_credential' | 'not_invited' | 'unverified_email' }

/**
 * Checks a Google ID token from the sign-in page. `nonce` is the value this browser's sign-in page gave Google
 * (kept in an HttpOnly cookie), so a token obtained anywhere else can't be replayed here. Never throws.
 */
export async function verifyGoogleCredential(credential: string, settings: AuthSettings, nonce: string | null, fetchFn: typeof fetch = fetch, now = Date.now()): Promise<SignInResult> {
  if (!nonce || typeof credential !== 'string' || credential.length > 4096) return { ok: false, error: 'invalid_credential' }
  const verify = async (refresh: boolean) => jwtVerify(credential, createLocalJWKSet(await googleKeys(fetchFn, now, refresh)), {
    issuer: GOOGLE_ISSUERS,
    audience: settings.clientId,
    algorithms: ['RS256'],
    currentDate: new Date(now),
    clockTolerance: 300,
    maxTokenAge: 3600,
    requiredClaims: ['sub', 'iat', 'exp', 'jti'],
  })
  try {
    let payload
    try {
      payload = (await verify(false)).payload
    } catch (e) {
      // Google rotates its keys: an unknown key id fetches the current set once and tries again.
      if (!(e instanceof errors.JWKSNoMatchingKey)) throw e
      payload = (await verify(true)).payload
    }
    if (payload.nonce !== nonce) return { ok: false, error: 'invalid_credential' }
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : ''
    if (typeof payload.sub !== 'string' || !payload.sub || !email || typeof payload.jti !== 'string' || !payload.jti || typeof payload.exp !== 'number') return { ok: false, error: 'invalid_credential' }
    if (payload.email_verified !== true) return { ok: false, error: 'unverified_email' }
    if (settings.publicGoogle && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: 'invalid_credential' }
    // Do not grant an owner role based on an external mailbox that Google cannot vouch for.
    if (settings.publicGoogle && settings.owners.has(email) && !email.endsWith('@gmail.com') &&
        !(typeof payload.hd === 'string' && payload.hd.toLowerCase() === email.split('@')[1])) return { ok: false, error: 'unverified_email' }
    if (!settings.publicGoogle && !settings.allowed.has(email)) return { ok: false, error: 'not_invited' }
    return { ok: true, sub: payload.sub, email, jti: payload.jti, exp: payload.exp }
  } catch {
    return { ok: false, error: 'invalid_credential' }
  }
}

// ---- sessions in D1 ----
export function sessionStore(db: D1Database, clock: () => number) {
  return {
    async create(sub: string, email: string, settings: AuthSettings): Promise<{ token: string; expiresAt: number }> {
      const token = randomToken()
      const now = clock()
      const expiresAt = now + settings.sessionMs
      await db.prepare('insert into auth_sessions (id_hash, user_key, email, created_at, expires_at, last_seen) values (?1, ?2, ?3, ?4, ?5, ?4)')
        .bind(await sha256Hex(token), await userKeyFor(sub), email, now, expiresAt).run()
      return { token, expiresAt }
    },

    /** The signed-in person for a session token, or null. Ends sessions that expired, idled out or lost their invitation. */
    async identify(token: string | null, settings: AuthSettings): Promise<Identity | null> {
      if (!token) return null
      const hash = await sha256Hex(token)
      const row = await db.prepare('select user_key, email, expires_at, last_seen from auth_sessions where id_hash = ?1').bind(hash)
        .first<{ user_key: string; email: string; expires_at: number; last_seen: number }>()
      if (!row) return null
      const now = clock()
      if (row.expires_at <= now || now - row.last_seen > settings.idleMs || (!settings.publicGoogle && !settings.allowed.has(row.email))) {
        await db.prepare('delete from auth_sessions where id_hash = ?1').bind(hash).run()
        return null
      }
      // At most one write every ten minutes per session for the idle timer.
      if (now - row.last_seen > 600_000) await db.prepare('update auth_sessions set last_seen = ?2 where id_hash = ?1').bind(hash, now).run()
      return { key: row.user_key, email: row.email, owner: settings.owners.has(row.email), session: hash, expiresAt: row.expires_at }
    },

    /** True the first time a Google ID token is used; false for a replay. Kept until the token's own expiry (+ clock skew). */
    async claimToken(jti: string, exp: number): Promise<boolean> {
      const row = await db.prepare('insert into auth_used_tokens (jti_hash, expires_at) values (?1, ?2) on conflict (jti_hash) do nothing returning jti_hash')
        .bind(await sha256Hex(`google-jti:${jti}`), exp * 1000 + 300_000).first()
      return row !== null
    },

    end: (hash: string) => db.prepare('delete from auth_sessions where id_hash = ?1').bind(hash).run(),
    endAllFor: (userKey: string) => db.prepare('delete from auth_sessions where user_key = ?1').bind(userKey).run(),
    /** The owner's "sign everyone out". */
    endEveryone: () => db.prepare('delete from auth_sessions where id_hash is not null').run(),
    cleanup: () => db.batch([
      db.prepare('delete from auth_sessions where expires_at <= ?1').bind(clock()),
      db.prepare('delete from auth_used_tokens where expires_at <= ?1').bind(clock()),
    ]),
  }
}
