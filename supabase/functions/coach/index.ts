/**
 * Supabase Edge Function entry point (Deno). Not deployed, and not part of the app build.
 * Secrets are set with `supabase secrets set` and never reach the browser.
 */
// deno-lint-ignore-file
// Exact versions: a moved "latest" can't change what is deployed. Update deliberately, then rerun the integration suite.
import Anthropic from 'npm:@anthropic-ai/sdk@1.23.0'
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { anthropicProvider } from '../_shared/anthropic.ts'
import { handle, readConfig, type Deps, type Provider, type Reservation } from '../_shared/gateway.ts'
import { OPENAI_COMPATIBLE, openaiCompatibleFromEnv } from '../_shared/openai-compatible.ts'

declare const Deno: { env: { toObject(): Record<string, string> }; serve(h: (r: Request) => Promise<Response>): void }

const env = Deno.env.toObject()
const config = readConfig(env)

/** Add a provider here to make it selectable with AI_PROVIDER. Anthropic is the default; the others are optional. */
const providers: Record<string, (apiKey: string, model: string) => Provider | null> = {
  anthropic: (apiKey, model) => anthropicProvider(new Anthropic({ apiKey }) as never, model),
  ...Object.fromEntries(Object.keys(OPENAI_COMPATIBLE).map((name) => [name, (apiKey: string, model: string) => openaiCompatibleFromEnv(fetch, env, apiKey, model)])),
}

// Tokens held while a request is in flight, so parallel requests can't overshoot a budget.
const hold = config?.limits.maxOutputTokens ?? 0

// Both are provided by Supabase to every Edge Function.
const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

const deps: Deps = {
  config,
  provider: config && providers[config.provider] ? (providers[config.provider](config.apiKey, config.model) ?? null) : null,
  allowedOrigin: env.ALLOWED_ORIGIN ?? 'http://localhost:5173',
  // Shown under Edge Functions → coach → Logs in the Supabase dashboard. No user id, question or answer.
  log: (event) => console.warn(JSON.stringify({ fn: 'coach', ...event })),
  async authenticate(token) {
    const { data, error } = await admin.auth.getUser(token)
    return error ? null : (data.user?.id ?? null)
  },
  async hasConsent(userId, version) {
    const { data, error } = await admin
      .from('ai_consent_records').select('granted, version').eq('user_id', userId)
      .order('id', { ascending: false }).limit(1)
    if (error) throw error
    return !!data?.[0]?.granted && data[0].version === version
  },
  async reserve(userId, limits) {
    const { data, error } = await admin.rpc('ai_reserve_usage', {
      p_user: userId, p_per_minute: limits.perMinute, p_per_day: limits.perDay,
      p_user_tokens: limits.monthlyTokensPerUser, p_total_tokens: limits.monthlyTokensTotal, p_reserve: hold,
    })
    if (error) throw error
    return data as Reservation
  },
  async markRequest(userId, requestId) {
    const { data, error } = await admin.rpc('ai_begin_request', { p_user: userId, p_request: requestId })
    if (error) throw error
    return data === true
  },
  async beginRequest(userId, requestId) {
    const { data, error } = await admin.rpc('ai_begin_request_once', { p_user: userId, p_request: requestId })
    if (error) throw error
    if (data !== 'new' && data !== 'cancelled' && data !== 'duplicate') throw new Error('unexpected ai_begin_request_once result')
    return data
  },
  async aiPaused() {
    const { data, error } = await admin.from('ai_settings').select('enabled').eq('id', true).maybeSingle()
    if (error) throw error
    // No row means the owner never switched it off.
    return data ? data.enabled === false : false
  },
  async isCancelled(userId, requestId) {
    const { data, error } = await admin.rpc('ai_request_cancelled', { p_user: userId, p_request: requestId })
    if (error) throw error
    return data === true
  },
  async cancel(userId, requestId) {
    const { error } = await admin.rpc('ai_cancel_request', { p_user: userId, p_request: requestId })
    if (error) throw error
  },
  async recordTokens(userId, tokens) {
    // Replace the held amount with what was actually used.
    const { error } = await admin.rpc('ai_add_tokens', { p_user: userId, p_tokens: tokens - hold })
    if (error) throw error
  },
}

Deno.serve((request) => handle(request, deps))
