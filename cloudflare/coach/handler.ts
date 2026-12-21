/**
 * Aura-Up's AI gateway as a Cloudflare Pages Function, on the same origin as the app:
 *   /api/coach     GET status, POST a question or a Stop (the shared gateway)
 *   /api/consent   GET the latest consent, POST a change
 *   /api/me        GET who is signed in, their consent and today's usage; DELETE what the server holds about them
 *   /api/admin/ai  POST {enabled, reason}: the owner's emergency switch for everyone (OWNER_EMAILS only)
 * It reuses the Supabase gateway's core unchanged (supabase/functions/_shared: request and answer checks, safety
 * screens, limits, Stop and duplicate handling); only who-is-asking (Cloudflare Access), the state (D1) and the
 * provider (Workers AI, or Groq/Gemini/OpenRouter through the OpenAI-compatible adapter) differ.
 *
 * Fails closed: without valid Access settings, an allow-list, the app's origin and a database, every request is
 * refused before any provider call. Nothing here stores or logs a question, an answer, fitness data or an email.
 */
import { handle, readConfig, readLimits, type Config, type Deps, type Provider } from '../../supabase/functions/_shared/gateway.ts'
import { CONSENT_VERSION } from '../../supabase/functions/_shared/protocol.ts'
import { OPENAI_COMPATIBLE, openaiCompatibleFromEnv } from '../../supabase/functions/_shared/openai-compatible.ts'
import { readAccess, verifyIdentity, type Identity } from './access.ts'
import { d1Store } from './store.ts'
import { DEFAULT_MODEL, JSON_MODE_MODELS, workersAiProvider } from './workers-ai.ts'
import type { GatewayEnv } from './types.ts'

/**
 * Lower defaults than the Supabase gateway: the free Workers AI allowance (10,000 Neurons a day) is shared by every
 * user. With Llama 3.3 70B at 26,668 Neurons per million input tokens and 204,805 per million output tokens, a
 * typical Coach question (~3,500 tokens in, ~350 out) is about 165 Neurons, and the largest allowed one (~8,000 in,
 * 900 out) about 400. 40 questions a day for everyone keeps typical use near 6,600 Neurons.
 */
const WORKER_DEFAULTS: Record<string, string> = { AI_PER_DAY: '10', AI_MAX_OUTPUT_TOKENS: '900', AI_PER_DAY_TOTAL: '40' }
const ROUTES = ['/api/coach', '/api/consent', '/api/me', '/api/admin/ai']

export interface Options { fetch?: typeof fetch; clock?: () => number; log?: (event: unknown) => void }

const strings = (env: GatewayEnv) => {
  const out: Record<string, string | undefined> = { ...WORKER_DEFAULTS }
  for (const [k, v] of Object.entries(env)) if (typeof v === 'string') out[k] = v
  return out
}

/** The provider and its settings, or nulls when AI is off or the settings are unusable (the app then stays offline). */
export function readProvider(env: GatewayEnv, fetchFn: typeof fetch): { config: Config | null; provider: Provider | null } {
  const e = strings(env)
  if (e.AI_ENABLED !== 'true') return { config: null, provider: null }
  const limits = readLimits(e)
  if (e.AI_PROVIDER === 'workers-ai') {
    const model = e.AI_MODEL || DEFAULT_MODEL
    if (!env.AI || !JSON_MODE_MODELS.includes(model)) return { config: null, provider: null }
    return {
      config: { provider: 'workers-ai', apiKey: '', model, endpoint: { kind: 'official', url: '', host: 'workers-ai' }, simulated: false, limits },
      provider: workersAiProvider(env.AI, model, e.AI_GATEWAY_ID),
    }
  }
  // A key-based provider through the shared OpenAI-compatible adapter. A local Ollama can't be reached from Cloudflare.
  const config = readConfig(e)
  if (!config || !(config.provider in OPENAI_COMPATIBLE) || config.provider === 'ollama') return { config: null, provider: null }
  return { config: { ...config, limits }, provider: openaiCompatibleFromEnv(fetchFn, e, config.apiKey, config.model) }
}

const reply = (status: number, body: unknown, origin: string) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': origin, vary: 'origin' },
})

/** Daily per-person and whole-app request limits as the gateway applies them. */
function dailyLimits(env: GatewayEnv) {
  const e = strings(env)
  return { perDay: readLimits(e).perDay, perDayTotal: Math.min(1000, Math.max(0, Number(e.AI_PER_DAY_TOTAL) || 0)) }
}

async function readJson(request: Request, max: number): Promise<Record<string, unknown> | null | 'too_large'> {
  const text = await request.text()
  if (text.length > max) return 'too_large'
  try {
    const v = JSON.parse(text)
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

export async function handleRequest(request: Request, env: GatewayEnv, options: Options = {}): Promise<Response> {
  const fetchFn = options.fetch ?? fetch
  const clock = options.clock ?? Date.now
  const log = options.log ?? ((event: unknown) => console.warn(JSON.stringify({ fn: 'coach', ...(event as object) })))
  const path = new URL(request.url).pathname.replace(/\/+$/, '')
  const appOrigin = typeof env.APP_ORIGIN === 'string' ? env.APP_ORIGIN.replace(/\/+$/, '') : ''
  const access = readAccess(env)

  if (!ROUTES.includes(path)) return reply(404, { error: 'not_found' }, appOrigin)
  if (!access || !/^https:\/\/[^/]+$/.test(appOrigin) || !env.DB) {
    log({ error: 'not_configured', detail: !access ? 'access' : !/^https:\/\/[^/]+$/.test(appOrigin) ? 'app_origin' : 'database' })
    return reply(503, { error: 'not_configured' }, appOrigin)
  }
  // Browsers send Origin on cross-site requests; only the app's own pages may call the gateway. Anything that
  // changes state must also say where it came from, so a page elsewhere can't ride on the Access cookie.
  const origin = request.headers.get('origin')
  if (origin && origin !== appOrigin) return reply(403, { error: 'forbidden_origin' }, appOrigin)
  if (!origin && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return reply(403, { error: 'forbidden_origin' }, appOrigin)

  // Identity comes only from the header Cloudflare Access adds after its login. Anything the browser sent as
  // Authorization is dropped, so it can never stand in for that header.
  const headers = new Headers(request.headers)
  headers.delete('authorization')
  headers.delete('cookie')
  const assertion = request.headers.get('cf-access-jwt-assertion')
  if (assertion) headers.set('authorization', `Bearer ${assertion}`)
  const forwarded = new Request(request, { headers })

  const store = d1Store(env.DB, clock)
  const identify = (token: string) => verifyIdentity(token, access, fetchFn, clock())
  const authenticate = async (token: string) => (await identify(token))?.key ?? null

  if (path === '/api/consent') return consent(forwarded, store, authenticate, appOrigin)
  if (path === '/api/me' || path === '/api/admin/ai') {
    const who = assertion ? await identify(assertion) : null
    if (!who) return reply(401, { error: 'unauthorised' }, appOrigin)
    return path === '/api/me' ? me(forwarded, env, who, store, appOrigin, fetchFn) : admin(forwarded, who, store, appOrigin, log)
  }

  const { config, provider } = readProvider(env, fetchFn)
  const hold = config?.limits.maxOutputTokens ?? 0
  const { perDayTotal } = dailyLimits(env)
  const deps: Deps = {
    config,
    provider,
    allowedOrigin: appOrigin,
    log,
    authenticate,
    hasConsent: (user, version) => store.hasConsent(user, version),
    reserve: (user, limits) => store.reserve(user, { ...limits, perDayTotal }, hold),
    recordTokens: (user, tokens) => store.addTokens(user, tokens - hold),
    beginRequest: (user, id) => store.beginRequest(user, id),
    isCancelled: (user, id) => store.isCancelled(user, id),
    cancel: (user, id) => store.cancel(user, id),
    aiPaused: () => store.paused(),
  }
  return handle(forwarded, deps)
}

/** GET: the latest consent; POST {version, granted}: records a change. Needs the same login as the Coach. */
async function consent(request: Request, store: ReturnType<typeof d1Store>, authenticate: (t: string) => Promise<string | null>, origin: string): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' } })
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
  const user = token ? await authenticate(token) : null
  if (!user) return reply(401, { error: 'unauthorised' }, origin)
  if (request.method === 'GET') return reply(200, { current: CONSENT_VERSION, latest: await store.latestConsent(user) }, origin)
  if (request.method !== 'POST') return reply(405, { error: 'method' }, origin)
  const text = await request.text()
  if (text.length > 200) return reply(413, { error: 'too_large' }, origin)
  let body: { version?: unknown; granted?: unknown }
  try { body = JSON.parse(text) } catch { return reply(400, { error: 'invalid_request' }, origin) }
  // Only the current terms can be agreed to; withdrawing works for any version.
  if (typeof body.granted !== 'boolean' || !Number.isInteger(body.version) || (body.granted && body.version !== CONSENT_VERSION) || (body.version as number) < 1) {
    return reply(400, { error: 'invalid_request' }, origin)
  }
  const result = await store.recordConsent(user, body.version as number, body.granted)
  return result === 'too_many' ? reply(429, { error: 'rate_limited' }, origin) : reply(200, { result }, origin)
}

/** GET: who is signed in, their consent, today's usage and whether the AI is on. DELETE: the server's records of them. */
async function me(request: Request, env: GatewayEnv, who: Identity, store: ReturnType<typeof d1Store>, origin: string, fetchFn: typeof fetch): Promise<Response> {
  if (request.method === 'DELETE') {
    await store.deleteUser(who.key)
    return reply(200, { deleted: true }, origin)
  }
  if (request.method !== 'GET') return reply(405, { error: 'method' }, origin)
  // Housekeeping on a cheap, infrequent route rather than on every question.
  await store.cleanup().catch(() => {})
  const { config, provider } = readProvider(env, fetchFn)
  const [latest, usage, paused] = await Promise.all([store.latestConsent(who.key), store.usageToday(who.key), store.paused()])
  const { perDay, perDayTotal } = dailyLimits(env)
  return reply(200, {
    email: who.email,
    owner: who.owner,
    consent: { current: CONSENT_VERSION, latest },
    usage: { today: usage.mine, perDay, ...(who.owner && { everyoneToday: usage.everyone, perDayTotal }) },
    ai: { configured: !!(config && provider), paused, ...(config && { provider: config.provider, model: config.model }) },
  }, origin)
}

/** The owner's emergency switch. Takes effect on the next request; nothing else changes. */
async function admin(request: Request, who: Identity, store: ReturnType<typeof d1Store>, origin: string, log: (e: unknown) => void): Promise<Response> {
  if (!who.owner) return reply(403, { error: 'forbidden' }, origin)
  if (request.method !== 'POST') return reply(405, { error: 'method' }, origin)
  const body = await readJson(request, 400)
  if (body === 'too_large') return reply(413, { error: 'too_large' }, origin)
  const reason = body?.reason
  if (!body || typeof body.enabled !== 'boolean' || (reason !== undefined && (typeof reason !== 'string' || reason.length > 200))) return reply(400, { error: 'invalid_request' }, origin)
  await store.setEnabled(body.enabled, typeof reason === 'string' && reason.trim() ? reason.trim() : null)
  log({ event: body.enabled ? 'ai_resumed' : 'ai_paused' })
  return reply(200, { enabled: body.enabled }, origin)
}
