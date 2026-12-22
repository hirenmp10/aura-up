import { networkFailure, reached } from './connection'
/**
 * Browser side of the friends-only Cloudflare deployment (VITE_AI_GATEWAY=cloudflare). The whole site sits behind
 * Sign in with Google: the server checks the Google ID token once and sets its own session cookie (HttpOnly, so this
 * code never sees it). The app needs no password, key or token of its own: it calls /api/* on its own origin and the
 * browser sends the session cookie with it.
 *
 * Any 401 means the session has ended (expired, signed out elsewhere, or the invitation was withdrawn): that is
 * 'signed_out', and the app keeps working offline from this device's data until the person signs in again.
 *
 * Each account's data on this device is kept under its own storage key (see openCloudOwner), so two friends sharing
 * a browser never see each other's records.
 */
import { create } from 'zustand'
import { openOwner } from './owner'
import { storage } from './storage'
import { CONSENT_VERSION } from '../../supabase/functions/_shared/protocol'
import type { CoachRequest } from '../../supabase/functions/_shared/protocol'

export const CLOUDFLARE = import.meta.env.VITE_AI_GATEWAY === 'cloudflare'

/** Which account's data this device opens: set by the sign-in page and checked against /api/me. */
export const ACCOUNT_KEY = 'fitnessapp:cf-account'
const isAccount = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)
const ownerFor = (account: string | null) => `cf-${account ?? 'unknown'}`

/** Opens the signed-in account's data on this device. Call before the app first renders. */
export function openCloudOwner(): void {
  if (!CLOUDFLARE) return
  const account = storage.getItem(ACCOUNT_KEY) as string | null
  openOwner(ownerFor(isAccount(account) ? account : null))
}

export interface Me {
  email: string
  /** Opaque id for this Google account (a hash), used only to keep its data on this device apart. */
  account?: string
  owner: boolean
  consent: { current: number; latest: { version: number; granted: boolean } | null }
  usage: { today: number; perDay: number; everyoneToday?: number; perDayTotal?: number }
  ai: { configured: boolean; paused: boolean; provider?: string; model?: string }
}

/** signed_out: no valid session (expired, signed out, or no longer invited). */
export type Problem = 'signed_out' | 'offline' | 'error'
type Result<T> = { ok: true; status: number; body: T } | { ok: false; problem: Problem; status?: number; error?: string }

export async function api<T = Record<string, unknown>>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal; keepalive?: boolean } = {}): Promise<Result<T>> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return {ok:false, problem:'offline'}
  let res: Response
  try {
    res = await fetch(path, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      credentials: 'same-origin',
      // The API never redirects; a redirect would mean something else answered, so it is not followed.
      redirect: 'manual',
      cache: 'no-store',
      headers: { accept: 'application/json', ...(init.body !== undefined && { 'content-type': 'application/json' }) },
      ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
      signal: init.signal,
      keepalive: init.keepalive,
    })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    if (!init.signal?.aborted) networkFailure()
    return { ok: false, problem: 'offline' }
  }
  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) return { ok: false, problem: 'error', status: res.status }
  if (res.status === 401 || res.headers.get('content-type')?.includes('application/json')) reached()
  if (res.status === 401) return { ok: false, problem: 'signed_out', status: 401 }
  const json = (res.headers.get('content-type') ?? '').includes('application/json')
  const body = json ? await res.json().catch(() => null) : null
  // Anything that isn't the API's JSON (an error page) means the request never reached the API.
  if (!body) return { ok: false, problem: 'error', status: res.status }
  if (res.ok) return { ok: true, status: res.status, body: body as T }
  const error = typeof body.error === 'string' ? body.error : undefined
  return { ok: false, problem: 'error', status: res.status, error }
}

interface AccountState {
  me: Me | null
  problem: Problem | null
  loading: boolean
}

export const useCloudAccount = create<AccountState>(() => ({ me: null, problem: null, loading: false }))

/** Reads /api/me into useCloudAccount. Safe to call often; a failure keeps the last known details. */
export async function refreshAccount(): Promise<Me | null> {
  if (!CLOUDFLARE) return null
  useCloudAccount.setState({ loading: true })
  const r = await api<Me>('/api/me')
  if (r.ok) {
    // Another account signed in on this browser: switch to its own data before showing anything.
    const account = r.body.account
    if (isAccount(account) && storage.getItem(ACCOUNT_KEY) !== account) {
      storage.setItem(ACCOUNT_KEY, account)
      openOwner(ownerFor(account))
    }
    useCloudAccount.setState({ me: r.body, problem: null, loading: false })
  } else useCloudAccount.setState({ problem: r.problem, loading: false, ...(r.problem === 'signed_out' && { me: null }) })
  return r.ok ? r.body : null
}

/**
 * Removes this site's offline copies from the browser: the service worker and everything it cached. After signing
 * out the app can't be opened from this device again until someone signs in. Data saved on the device stays; it is
 * deleted under Privacy.
 */
export async function forgetOfflineCopies(): Promise<void> {
  try {
    const regs = await navigator.serviceWorker?.getRegistrations?.() ?? []
    await Promise.all(regs.map((r) => r.unregister()))
  } catch { /* no service worker support */ }
  try {
    if (typeof caches !== 'undefined') await Promise.all((await caches.keys()).map((k) => caches.delete(k)))
  } catch { /* Cache Storage unavailable */ }
}

export type SignOutScope = 'this_device' | 'everywhere' | 'everyone'
const SIGN_OUT_ROUTES: Record<SignOutScope, string> = { this_device: '/api/auth/logout', everywhere: '/api/auth/logout-all', everyone: '/api/admin/sessions' }

/**
 * Ends the session (this device, all of this person's devices, or, for the owner, everyone's), removes the offline
 * copies and goes back to the sign-in page. `go` is replaced in tests.
 */
export async function signOut(scope: SignOutScope = 'this_device', go: (path: string) => void = (p) => location.replace(p)): Promise<Result<unknown>> {
  const r = await api(SIGN_OUT_ROUTES[scope], { method: 'POST' })
  // The session cookie is HttpOnly, so only the server can end it: offline, nothing changes and the caller says so.
  // A session that had already ended (401) still clears this device.
  if (!r.ok && r.problem !== 'signed_out') return r
  await forgetOfflineCopies()
  storage.removeItem(ACCOUNT_KEY)
  useCloudAccount.setState({ me: null, problem: 'signed_out' })
  go('/')
  return r
}

export const MESSAGES: Record<string, string> = {
  signed_out: 'You’re signed out. Reload the page to sign in again.',
  offline: 'You’re offline.',
}

/** Status for the Coach page: connected only when signed in, invited, configured and not paused. */
export async function cloudStatus(): Promise<'connected' | 'offline'> {
  const r = await api<{ configured?: boolean }>('/api/coach')
  if (!r.ok && r.problem === 'signed_out') useCloudAccount.setState({ problem: r.problem })
  return r.ok && r.body.configured === true ? 'connected' : 'offline'
}

/** Sends a question. Throws { code } (a gateway error code or a Problem) when there is no answer. */
export async function cloudComplete(request: CoachRequest & { requestId?: string }, signal: AbortSignal): Promise<unknown> {
  const r = await api('/api/coach', { body: request, signal })
  if (r.ok) return r.body
  if (r.problem === 'signed_out') useCloudAccount.setState({ problem: r.problem })
  const code = r.problem === 'error' ? (r.error ?? 'error') : r.problem
  throw Object.assign(new Error(code), { code })
}

/** Stop: tells the server to drop the request. keepalive lets it finish even if the page is closing. */
export function cloudStop(requestId: string): void {
  void api('/api/coach', { body: { version: 1, cancel: requestId }, keepalive: true }).catch(() => {})
}

export async function cloudConsent(granted: boolean): Promise<boolean> {
  const r = await api('/api/consent', { body: { version: CONSENT_VERSION, granted } })
  if (r.ok) void refreshAccount()
  return r.ok
}

/** Deletes the server's records about this person (consent and request ids). Data on the device is untouched. */
export async function deleteServerRecords(): Promise<Result<unknown>> {
  const r = await api('/api/me', { method: 'DELETE' })
  if (r.ok) void refreshAccount()
  return r
}

/** Owner only: the emergency switch for everyone's AI. */
export async function setAiEnabled(enabled: boolean, reason?: string): Promise<Result<unknown>> {
  const r = await api('/api/admin/ai', { body: { enabled, ...(reason && { reason }) } })
  if (r.ok) void refreshAccount()
  return r
}
