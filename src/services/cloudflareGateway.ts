/**
 * Browser side of the friends-only Cloudflare deployment (VITE_AI_GATEWAY=cloudflare). The whole site sits behind
 * Cloudflare Access: friends sign in on Cloudflare's page with a one-time code sent to their email, and Access
 * adds a signed token to every request to this origin. So the app needs no password, no key and no token of its
 * own: it calls /api/* on its own origin and the browser sends the Access cookie with it.
 *
 * When the Access session has expired, Access answers with a redirect to its login page instead of the API's
 * JSON. That is reported as 'signed_out', and the app keeps working offline from this device's data.
 */
import { create } from 'zustand'
import { CONSENT_VERSION } from '../../supabase/functions/_shared/protocol'
import type { CoachRequest } from '../../supabase/functions/_shared/protocol'

export const CLOUDFLARE = import.meta.env.VITE_AI_GATEWAY === 'cloudflare'

/** Cloudflare Access's own sign-out address: ends the session on this site. */
export const SIGN_OUT_URL = '/cdn-cgi/access/logout'

export interface Me {
  email: string
  owner: boolean
  consent: { current: number; latest: { version: number; granted: boolean } | null }
  usage: { today: number; perDay: number; everyoneToday?: number; perDayTotal?: number }
  ai: { configured: boolean; paused: boolean; provider?: string; model?: string }
}

/** signed_out: Access wants a new login. not_invited: signed in, but not on the invite list. */
export type Problem = 'signed_out' | 'not_invited' | 'offline' | 'error'
type Result<T> = { ok: true; status: number; body: T } | { ok: false; problem: Problem; status?: number; error?: string }

export async function api<T = Record<string, unknown>>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal; keepalive?: boolean } = {}): Promise<Result<T>> {
  let res: Response
  try {
    res = await fetch(path, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      credentials: 'same-origin',
      // A redirect here is Access sending the browser to its login page; following it inside fetch would fail.
      redirect: 'manual',
      cache: 'no-store',
      headers: { accept: 'application/json', ...(init.body !== undefined && { 'content-type': 'application/json' }) },
      ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
      signal: init.signal,
      keepalive: init.keepalive,
    })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    return { ok: false, problem: 'offline' }
  }
  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) return { ok: false, problem: 'signed_out', status: res.status }
  const json = (res.headers.get('content-type') ?? '').includes('application/json')
  const body = json ? await res.json().catch(() => null) : null
  // Anything that isn't the API's JSON (an Access page, an error page) means the request never reached the API.
  if (!body) return { ok: false, problem: res.status === 401 || res.status === 403 ? 'signed_out' : 'error', status: res.status }
  if (res.ok) return { ok: true, status: res.status, body: body as T }
  const error = typeof body.error === 'string' ? body.error : undefined
  return { ok: false, problem: res.status === 401 && error === 'unauthorised' ? 'not_invited' : 'error', status: res.status, error }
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
  if (r.ok) useCloudAccount.setState({ me: r.body, problem: null, loading: false })
  else useCloudAccount.setState({ problem: r.problem, loading: false, ...((r.problem === 'signed_out' || r.problem === 'not_invited') && { me: null }) })
  return r.ok ? r.body : null
}

export const MESSAGES: Record<string, string> = {
  signed_out: 'Your sign-in has expired. Reload the page to sign in again.',
  not_invited: 'This email isn’t on the invite list for the AI Coach.',
  offline: 'You’re offline.',
}

/** Status for the Coach page: connected only when signed in, invited, configured and not paused. */
export async function cloudStatus(): Promise<'connected' | 'offline'> {
  const r = await api<{ configured?: boolean }>('/api/coach')
  if (!r.ok && (r.problem === 'signed_out' || r.problem === 'not_invited')) useCloudAccount.setState({ problem: r.problem })
  return r.ok && r.body.configured === true ? 'connected' : 'offline'
}

/** Sends a question. Throws { code } (a gateway error code or a Problem) when there is no answer. */
export async function cloudComplete(request: CoachRequest & { requestId?: string }, signal: AbortSignal): Promise<unknown> {
  const r = await api('/api/coach', { body: request, signal })
  if (r.ok) return r.body
  if (r.problem === 'signed_out' || r.problem === 'not_invited') useCloudAccount.setState({ problem: r.problem })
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
