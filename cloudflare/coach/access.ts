/**
 * Who is asking: Cloudflare Access puts a signed token (RS256 JWT) in the Cf-Access-Jwt-Assertion header of every
 * request that passed its login. This checks the signature against the team's published keys, the issuer, the
 * application's audience tag, the time window and the email, and returns a stable key for the user. The email
 * itself is never stored: the key is the SHA-256 of the lower-cased address.
 *
 * Belt and braces: the email must also be on BETA_EMAILS, so a too-broad Access policy can't open the AI to
 * everyone with an email address.
 */
const encoder = new TextEncoder()

export interface AccessSettings {
  /** https://<team>.cloudflareaccess.com */
  teamDomain: string
  /** the Access application's audience (AUD) tags; a token must carry one of them */
  audiences: string[]
  /** lower-cased emails allowed to use the AI (owners included) */
  allowed: Set<string>
  /** lower-cased emails that may also pause the AI for everyone (OWNER_EMAILS) */
  owners: Set<string>
}

export interface Identity {
  /** SHA-256 of the lower-cased email: the only form stored */
  key: string
  /** shown back to the same person only; never stored or logged */
  email: string
  owner: boolean
}

const emails = (v: unknown) => new Set(String(v ?? '').split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))

/** null unless the team domain, the audience tag and at least one invited email are set and well formed. */
export function readAccess(env: Record<string, unknown>): AccessSettings | null {
  const team = String(env.ACCESS_TEAM_DOMAIN ?? '').trim().replace(/\/+$/, '')
  const audiences = String(env.ACCESS_AUD ?? '').split(/[,\s]+/).map((a) => a.trim()).filter(Boolean)
  const owners = emails(env.OWNER_EMAILS)
  const allowed = new Set([...emails(env.BETA_EMAILS), ...owners])
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || audiences.length === 0 || !audiences.every((a) => /^[a-f0-9]{64}$/.test(a)) || allowed.size === 0) return null
  return { teamDomain: team, audiences, allowed, owners }
}

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0))
const json = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)))

interface Jwk { kid?: string; kty: string; n: string; e: string; alg?: string }
type KeyCache = { keys: Map<string, CryptoKey>; fetchedAt: number }
const caches = new Map<string, KeyCache>()

/** The team's signing keys, cached for an hour; an unknown key id refetches at most once a minute (keys rotate). */
async function keyFor(team: string, kid: string, fetchFn: typeof fetch, now: number): Promise<CryptoKey | null> {
  let cache = caches.get(team)
  const stale = !cache || now - cache.fetchedAt > 3_600_000 || (!cache.keys.has(kid) && now - cache.fetchedAt > 60_000)
  if (stale) {
    const res = await fetchFn(`${team}/cdn-cgi/access/certs`)
    if (!res.ok) throw new Error(`Access keys unavailable (${res.status})`)
    const { keys } = (await res.json()) as { keys?: Jwk[] }
    const map = new Map<string, CryptoKey>()
    for (const k of keys ?? []) {
      if (k.kty !== 'RSA' || !k.kid) continue
      map.set(k.kid, await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']))
    }
    cache = { keys: map, fetchedAt: now }
    caches.set(team, cache)
  }
  return cache!.keys.get(kid) ?? null
}

/** For tests: forget cached keys. */
export function clearAccessKeys() { caches.clear() }

export async function userKey(email: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(email.trim().toLowerCase()))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** The user's key for a valid, allowed token; null for anything else. Never throws on a bad token. */
export async function verifyAccess(token: string, settings: AccessSettings, fetchFn: typeof fetch = fetch, now = Date.now()): Promise<string | null> {
  return (await verifyIdentity(token, settings, fetchFn, now))?.key ?? null
}

/** Who a valid, allowed token belongs to; null for anything else. Never throws on a bad token. */
export async function verifyIdentity(token: string, settings: AccessSettings, fetchFn: typeof fetch = fetch, now = Date.now()): Promise<Identity | null> {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const header = json(parts[0]) as { alg?: string; kid?: string }
    if (header.alg !== 'RS256' || !header.kid) return null
    const key = await keyFor(settings.teamDomain, header.kid, fetchFn, now)
    if (!key) return null
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), encoder.encode(`${parts[0]}.${parts[1]}`))
    if (!valid) return null
    const claims = json(parts[1]) as { iss?: string; aud?: string | string[]; exp?: number; nbf?: number; email?: string }
    const seconds = now / 1000
    if (claims.iss !== settings.teamDomain) return null
    if (!(Array.isArray(claims.aud) ? claims.aud : [claims.aud]).some((a) => typeof a === 'string' && settings.audiences.includes(a))) return null
    if (typeof claims.exp !== 'number' || claims.exp <= seconds) return null
    if (typeof claims.nbf === 'number' && claims.nbf > seconds + 60) return null
    const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : ''
    if (!email || !settings.allowed.has(email)) return null
    return { key: await userKey(email), email, owner: settings.owners.has(email) }
  } catch {
    return null
  }
}
