/**
 * Browser side of the AI gateway. It holds no provider key. Two transports:
 *  - the friends-only Cloudflare site (VITE_AI_GATEWAY=cloudflare): /api/coach on the same origin, behind
 *    Sign in with Google and a server session (see cloudflareGateway.ts);
 *  - otherwise the `coach` Supabase Edge Function with the signed-in user's session.
 * Without either, or before the gateway is deployed and configured, the app is simply offline.
 */
import { CONSENT_VERSION } from '../../supabase/functions/_shared/protocol'
import { CoachUnavailable, type CoachProvider } from './ai'
import { CLOUDFLARE, MESSAGES as CLOUD_MESSAGES, cloudComplete, cloudConsent, cloudStatus, cloudStop } from './cloudflareGateway'
import { supabase } from './supabase'

export type GatewayStatus = 'connected' | 'offline'

const MESSAGES: Record<string, string> = {
  unauthorised: 'Your session expired. Sign in again.',
  not_configured: 'No AI provider is set up.',
  no_consent: 'The server has no record of your consent. Switch it off and on again.',
  rate_limited: 'Too many requests. Wait a minute.',
  quota_exceeded: 'You’ve reached the AI usage limit.',
  timeout: 'The AI took too long.',
  provider_error: 'The provider could not complete this request.',
  server_error: 'The gateway could not process this request.',
  too_large: 'The request was too large.',
  invalid_request: 'The gateway rejected the request format.',
  cancelled: 'The request was cancelled.',
  refused: 'The AI declined to answer that.',
  invalid_response: 'The AI’s answer didn’t pass the app’s checks.',
  unsafe_response: 'The AI’s answer didn’t pass the app’s safety checks.',
  paused: 'The AI Coach is paused for now.',
  duplicate: 'That question was already sent once.',
}

async function signedIn() {
  return !!(await supabase?.auth.getSession())?.data.session
}

export async function gatewayStatus(): Promise<GatewayStatus> {
  try {
    if (CLOUDFLARE) return await withTimeout(cloudStatus(), 'offline')
    if (!(await signedIn())) return 'offline'
    // A question may be waiting on this check, so a slow network counts as offline after 8 s.
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 8000) })
    const result = await Promise.race([supabase!.functions.invoke('coach', { method: 'GET' }), timeout]).finally(() => clearTimeout(timer))
    return result && !result.error && result.data?.configured === true ? 'connected' : 'offline'
  } catch {
    return 'offline'
  }
}

async function withTimeout<T>(p: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), 8000) })
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer))
}

// PostgREST runs independently of the busy Coach function. Don't reuse the
// aborted signal or wait for the RPC in the UI. The deadline remains a fallback.
export function stopRequest(requestId: string): void {
  if (CLOUDFLARE) return cloudStop(requestId)
  void Promise.resolve(supabase?.rpc('ai_cancel_own_request', { p_request: requestId })).catch(() => {})
}

export const gatewayProvider: CoachProvider = {
  async complete(request, signal) {
    if (!supabase && !CLOUDFLARE) throw new CoachUnavailable('No AI provider is set up.')
    // Without a random id (very old browsers) Stop still works for the user, but not for the server.
    const requestId = globalThis.crypto?.randomUUID?.()
    const stop = () => requestId && stopRequest(requestId)
    signal.addEventListener('abort', stop, { once: true })
    try {
      return await send(request, requestId, signal)
    } finally {
      signal.removeEventListener('abort', stop)
    }
  },
}

async function send(request: Parameters<CoachProvider['complete']>[0], requestId: string | undefined, signal: AbortSignal) {
  if (CLOUDFLARE) {
    try {
      return await cloudComplete(requestId ? { ...request, requestId } : request, signal)
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e
      const code = (e as { code?: string }).code ?? ''
      throw new CoachUnavailable(CLOUD_MESSAGES[code] ?? MESSAGES[code] ?? 'The AI service couldn’t be reached.')
    }
  }
  const { data, error } = await supabase!.functions.invoke('coach', { body: requestId ? { ...request, requestId } : request, signal })
  if (!error) return data
  const body = await (error as { context?: Response }).context?.json?.().catch(() => null)
  throw new CoachUnavailable(MESSAGES[body?.error] ?? 'The AI service couldn’t be reached.')
}

/**
 * Keeps the server's consent record in step with the switch. The server refuses requests
 * without one. Returns false if it couldn't be saved.
 */
export async function recordConsent(granted: boolean): Promise<boolean> {
  try {
    if (CLOUDFLARE) return await cloudConsent(granted)
    if (!supabase) return true
    const user = (await supabase.auth.getSession()).data.session?.user
    if (!user) return true
    const { error } = await supabase.from('ai_consent_records').insert({ user_id: user.id, version: CONSENT_VERSION, granted })
    return !error
  } catch {
    return false
  }
}
