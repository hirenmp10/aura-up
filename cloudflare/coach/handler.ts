import { reports } from './reports.ts'
/**
 * Aura-Up's AI gateway as a Cloudflare Pages Function, on the same origin as the app:
 *   /api/coach     GET status, POST a question or a Stop (the shared gateway)
 *   /api/consent   GET the latest consent, POST a change
 *   /api/me        GET who is signed in, their consent and today's usage; DELETE what the server holds about them
 *   /api/admin/ai  POST {enabled, reason}: the owner's emergency switch for everyone (OWNER_EMAILS only)
 *   /api/auth/google      POST {credential}: swaps a Google ID token from the sign-in page for a session
 *   /api/auth/logout      POST: ends this session
 *   /api/auth/logout-all  POST: ends all of this person's sessions
 *   /api/admin/sessions   POST: the owner signs everyone out
 *   /api/vision    POST {task, image}: names the foods or ingredients in a photo (Workers AI only; see vision.ts)
 * It reuses the Supabase gateway's core unchanged (supabase/functions/_shared: request and answer checks, safety
 * screens, limits, Stop and duplicate handling); only who-is-asking (Sign in with Google, then a session), the
 * state (D1) and the provider (Workers AI, or Groq/Gemini/OpenRouter through the OpenAI-compatible adapter) differ.
 *
 * Fails closed: without a Google client ID, an invite list, the app's origin and a database, every request is
 * refused before any provider call. Nothing here stores or logs a question, an answer or fitness data; an email is
 * kept only with an active session.
 */
import { handle, readConfig, readLimits, type Config, type Deps, type Provider } from '../../supabase/functions/_shared/gateway.ts'
import { CONSENT_VERSION } from '../../supabase/functions/_shared/protocol.ts'
import { OPENAI_COMPATIBLE, openaiCompatibleFromEnv } from '../../supabase/functions/_shared/openai-compatible.ts'
import { NONCE_COOKIE, SESSION_COOKIE, cookie, readAuth, readCookie, sessionStore, userKeyFor, verifyGoogleCredential, type Identity } from './auth.ts'
import { d1Store } from './store.ts'
import { DEFAULT_MODEL, JSON_MODE_MODELS, workersAiProvider } from './workers-ai.ts'
import { MAX_IMAGE_CHARS, parseVisionRequest, recognise, VISION_MODEL } from './vision.ts'
import { parseBrief, invent } from './recipe.ts'
import type { GatewayEnv } from './types.ts'

/**
 * Lower defaults than the Supabase gateway: the free Workers AI allowance (10,000 Neurons a day) is shared by every
 * user. With Llama 3.3 70B at 26,668 Neurons per million input tokens and 204,805 per million output tokens, a
 * typical Coach question (~3,500 tokens in, ~350 out) is about 165 Neurons, and the largest allowed one (~8,000 in,
 * 900 out) about 400. 40 questions a day for everyone keeps typical use near 6,600 Neurons.
 */
const WORKER_DEFAULTS: Record<string, string> = { AI_PER_DAY: '10', AI_MAX_OUTPUT_TOKENS: '900', AI_PER_DAY_TOTAL: '40' }
const ROUTES = ['/api/reports', '/api/coach', '/api/consent', '/api/me', '/api/admin/ai', '/api/auth/google', '/api/auth/logout', '/api/auth/logout-all', '/api/admin/sessions', '/api/vision']

export interface Options { fetch?: typeof fetch; clock?: () => number; log?: (event: unknown) => void }

const strings = (env: GatewayEnv) => {
  const out: Record<string, string | undefined> = { ...WORKER_DEFAULTS }
  for (const [k, v] of Object.entries(env)) if (typeof v === 'string') out[k] = v
  if (env.PUBLIC_GOOGLE_SIGNIN === 'true') {
    // Default ceilings for open registration. Never relax a smaller configured allowance.
    for (const [key, ceiling] of Object.entries({ AI_PER_DAY: 10, AI_PER_DAY_TOTAL: 40, AI_PER_MINUTE: 5 })) {
      const n = Number(out[key])
      out[key] = String(Number.isSafeInteger(n) && n >= 0 ? Math.min(n, ceiling) : ceiling)
    }
  }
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

const reply = (status: number, body: unknown, origin: string, cookies: string[] = []) => {
  const headers = new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': origin, vary: 'origin' })
  for (const c of cookies) headers.append('set-cookie', c)
  return new Response(JSON.stringify(body), { status, headers })
}
const clearSession = cookie(SESSION_COOKIE, '', 0)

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
  const auth = readAuth(env)

  if (!ROUTES.includes(path)) return reply(404, { error: 'not_found' }, appOrigin)
  if (!auth || !/^https:\/\/[^/]+$/.test(appOrigin) || !env.DB) {
    log({ error: 'not_configured', detail: !auth ? 'auth' : !/^https:\/\/[^/]+$/.test(appOrigin) ? 'app_origin' : 'database' })
    return reply(503, { error: 'not_configured' }, appOrigin)
  }
  // Browsers send Origin on cross-site requests; only the app's own pages may call the gateway. Anything that
  // changes state must also say where it came from, so a page elsewhere can't ride on the session cookie.
  const origin = request.headers.get('origin')
  if (origin && origin !== appOrigin) return reply(403, { error: 'forbidden_origin' }, appOrigin)
  if (!origin && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return reply(403, { error: 'forbidden_origin' }, appOrigin)

  // Identity comes only from the session cookie this server set after Sign in with Google. Anything the browser
  // sent as Authorization is dropped, so it can never stand in for the session.
  const sessions = sessionStore(env.DB, clock)
  const session = readCookie(request, SESSION_COOKIE)
  const headers = new Headers(request.headers)
  headers.delete('authorization')
  headers.delete('cookie')
  if (session) headers.set('authorization', `Bearer ${session}`)

  const store = d1Store(env.DB, clock)
  const identify = async (token: string | null) => { try { return await sessions.identify(token, auth) } catch { return null } }
  const authenticate = async (token: string) => (await identify(token))?.key ?? null

  if (path === '/api/auth/google') return signIn(request, auth, sessions, appOrigin, fetchFn, clock, log)
  if (path === '/api/auth/logout' || path === '/api/auth/logout-all' || path === '/api/admin/sessions') {
    if (request.method !== 'POST') return reply(405, { error: 'method' }, appOrigin)
    const who = await identify(session)
    if (path === '/api/auth/logout') {
      if (who) await sessions.end(who.session)
      return reply(200, { signedOut: true }, appOrigin, [clearSession])
    }
    if (!who) return reply(401, { error: 'signed_out' }, appOrigin, [clearSession])
    if (path === '/api/auth/logout-all') {
      await sessions.endAllFor(who.key)
      return reply(200, { signedOut: true }, appOrigin, [clearSession])
    }
    if (!who.owner) return reply(403, { error: 'forbidden' }, appOrigin)
    await sessions.endEveryone()
    log({ event: 'signed_everyone_out' })
    return reply(200, { signedOut: true }, appOrigin, [clearSession])
  }
  // Built only past the sign-in routes: copying a request uses up its body.
  const forwarded = new Request(request, { headers })
  if (path === '/api/consent') return consent(forwarded, store, authenticate, appOrigin)
  if (path === '/api/me' || path === '/api/admin/ai') {
    const who = await identify(session)
    if (!who) return reply(401, { error: 'signed_out' }, appOrigin, session ? [clearSession] : [])
    if (path === '/api/me' && request.method === 'GET') await sessions.cleanup().catch(() => {})
    return path === '/api/me' ? me(forwarded, env, who, store, appOrigin, fetchFn) : admin(forwarded, who, store, appOrigin, log)
  }

  if (path === '/api/reports') {
    const who = await identify(session)
    if (!who) return reply(401, { error: 'unauthorised' }, appOrigin)
    try { return await reports(env.DB,who.key,forwarded) } catch (error) { return reply(error instanceof SyntaxError ? 400 : 503,{error:'reports_unavailable'},appOrigin) }
  }
  if (path === '/api/vision') {
    if (request.method !== 'POST') return reply(405, { error: 'method' }, appOrigin)
    const who = await identify(session)
    if (!who) return reply(401, { error: 'unauthorised' }, appOrigin, session ? [clearSession] : [])
    return vision(forwarded, env, who, store, appOrigin, log)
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

/** Sign in with Google: a verified, invited Google account gets a new session; the sign-in nonce is used up either way. */
async function signIn(request: Request, auth: NonNullable<ReturnType<typeof readAuth>>, sessions: ReturnType<typeof sessionStore>, origin: string, fetchFn: typeof fetch, clock: () => number, log: (e: unknown) => void): Promise<Response> {
  if (request.method !== 'POST') return reply(405, { error: 'method' }, origin)
  const usedNonce = cookie(NONCE_COOKIE, '', 0)
  const body = await readJson(request, 4096)
  if (body === 'too_large') return reply(413, { error: 'too_large' }, origin, [usedNonce])
  if (!body || typeof body.credential !== 'string') return reply(400, { error: 'invalid_request' }, origin, [usedNonce])
  const result = await verifyGoogleCredential(body.credential, auth, readCookie(request, NONCE_COOKIE), fetchFn, clock())
  if (!result.ok) {
    log({ event: 'sign_in_refused', reason: result.error })
    return reply(result.error === 'invalid_credential' ? 401 : 403, { error: result.error }, origin, [usedNonce])
  }
  if (!(await sessions.claimToken(result.jti, result.exp))) {
    log({ event: 'sign_in_refused', reason: 'replayed' })
    return reply(401, { error: 'invalid_credential' }, origin, [usedNonce])
  }
  const { token, expiresAt } = await sessions.create(result.sub, result.email, auth)
  // `account` is an opaque id (a hash of Google's account id) the app uses to keep each person's on-device data apart.
  return reply(200, { signedIn: true, expiresAt, account: await userKeyFor(result.sub) }, origin, [usedNonce, cookie(SESSION_COOKIE, token, (expiresAt - clock()) / 1000)])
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
    account: who.key,
    owner: who.owner,
    session: { expiresAt: who.expiresAt },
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

/** Hold for a photo request until the real token count is known: an image is roughly 1,500 tokens to the model. */
const VISION_HOLD = 2000

/**
 * POST {task: "meal" | "pantry", image: data URL}: the foods or ingredients the model sees. Workers AI only (the
 * photo never leaves Cloudflare); counts as one request against the same daily limits as the Coach.
 */
async function vision(request: Request, env: GatewayEnv, who: Identity, store: ReturnType<typeof d1Store>, origin: string, log: (e: unknown) => void): Promise<Response> {
  const e = strings(env)
  if (e.AI_ENABLED !== 'true' || e.AI_PROVIDER !== 'workers-ai' || !env.AI || e.AI_VISION === 'false') return reply(503, { error: 'not_configured' }, origin)
  if (await store.paused()) return reply(503, { error: 'paused' }, origin)
  if (!(await store.hasConsent(who.key, CONSENT_VERSION))) return reply(403, { error: 'no_consent' }, origin)
  const text = await request.text()
  if (text.length > MAX_IMAGE_CHARS + 200) return reply(413, { error: 'too_large' }, origin)
  let body: unknown
  try { body = JSON.parse(text) } catch { return reply(400, { error: 'invalid_request' }, origin) }
  const parsed = parseVisionRequest(body) ?? parseBrief(body)
  if (!parsed) return reply(400, { error: 'invalid_request' }, origin)
  const limits = readLimits(e)
  const reservation = await store.reserve(who.key, { ...limits, perDayTotal: dailyLimits(env).perDayTotal }, VISION_HOLD)
  if (reservation === 'minute') return reply(429, { error: 'rate_limited' }, origin)
  if (reservation !== 'ok') return reply(429, { error: 'quota_exceeded' }, origin)
  try {
    const { items, tokens } = parsed.task === 'recipe' ? await invent(env.AI, parsed, AbortSignal.timeout(limits.timeoutMs)) : await recognise(env.AI, parsed, AbortSignal.timeout(limits.timeoutMs))
    await store.addTokens(who.key, tokens - VISION_HOLD).catch(() => {})
    // Only the task and a count: never the photo or what was in it.
    log({ event: 'vision', task: parsed.task, items: items?.length ?? null })
    if (!items) return reply(502, { error: 'invalid_response' }, origin)
    return reply(200, { version: 1, task: parsed.task, items, model: VISION_MODEL, estimate: true }, origin)
  } catch (err) {
    await store.addTokens(who.key, -VISION_HOLD).catch(() => {})
    const message = err instanceof Error ? err.message : String(err)
    log({ event: 'vision_failed', detail: /timeout|abort/i.test(message) ? 'timeout' : message.match(/\b\d{4}\b/)?.[0] ?? 'error' })
    return reply(/timeout|abort/i.test(message) ? 504 : 502, { error: /timeout|abort/i.test(message) ? 'timeout' : 'provider_error' }, origin)
  }
}
