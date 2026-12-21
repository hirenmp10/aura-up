/**
 * Provider-independent AI gateway. Pure: everything it touches (auth, database, model)
 * is injected, so it can be tested without a server. It never logs request content.
 */
import { CONSENT_VERSION, MAX_BODY_BYTES, parseCancel, parseRequest, parseResponse, type CoachRequest, type CoachResponse } from './protocol.ts'
import { isUnsafeAnswer, screenQuestion } from './safety.ts'
import { resolveEndpoint, type Endpoint } from './endpoint.ts'

export interface ProviderResult {
  /** the model's parsed JSON, not yet trusted */
  output: unknown
  tokens: number
  /** the provider declined on safety or policy grounds */
  refused?: boolean
  /**
   * What the provider itself said about this response: its request id (from a response header), its response or
   * message id and the model it reports. Identifiers only, never content or credentials. Missing when unavailable.
   */
  evidence?: ProviderEvidence
}

export interface ProviderEvidence { requestId?: string; responseId?: string; responseModel?: string }

/** { evidence } with only the identifiers the provider gave, or {} when it gave none: absence stays visible. */
export function withEvidence(e: { requestId?: string | null; responseId?: string | null; responseModel?: string | null }): { evidence?: ProviderEvidence } {
  const out = Object.fromEntries(Object.entries(e).filter(([, v]) => typeof v === 'string' && v.length > 0)) as ProviderEvidence
  return Object.keys(out).length ? { evidence: out } : {}
}

/** Keeps an identifier only if it looks like one: short, no spaces, no markup. */
const ident = (v: unknown) => (typeof v === 'string' && /^[\w.:/@-]{1,120}$/.test(v) ? v : undefined)
export function cleanEvidence(e: ProviderEvidence | undefined, secret = ''): ProviderEvidence {
  const out: ProviderEvidence = {}
  // Belt and braces: a provider (or stand-in) echoing the key never gets it into a reply.
  const safe = (v: unknown) => { const x = ident(v); return x && !(secret.length >= 8 && x.includes(secret)) ? x : undefined }
  const requestId = safe(e?.requestId), responseId = safe(e?.responseId), responseModel = safe(e?.responseModel)
  if (requestId) out.requestId = requestId
  if (responseId) out.responseId = responseId
  if (responseModel) out.responseModel = responseModel
  return out
}

export interface Provider {
  complete(request: CoachRequest, options: { maxOutputTokens: number; signal: AbortSignal }): Promise<ProviderResult>
}

export class ProviderError extends Error {
  retryable: boolean
  constructor(message: string, retryable: boolean) {
    super(message)
    this.name = 'ProviderError'
    this.retryable = retryable
  }
}

export interface Limits {
  perMinute: number
  perDay: number
  monthlyTokensPerUser: number
  monthlyTokensTotal: number
  maxOutputTokens: number
  timeoutMs: number
  retries: number
  /** how often a running request checks whether the user pressed Stop */
  cancelPollMs: number
}

export interface Config {
  provider: string
  apiKey: string
  model: string
  /** where requests go; see endpoint.ts */
  endpoint: Endpoint
  /** true only when AI_SIMULATED=true declared a stand-in provider */
  simulated: boolean
  limits: Limits
}

/** null when credentials are missing or AI is switched off: the app then stays offline. */
export function readConfig(env: Record<string, string | undefined>): Config | null {
  const { AI_PROVIDER: provider, AI_API_KEY: apiKey, AI_MODEL: model } = env
  if (env.AI_ENABLED !== 'true' || !provider || !apiKey || !model) return null
  const endpoint = resolveEndpoint(env)
  if (!endpoint) return null
  return { provider, apiKey, model, endpoint, simulated: endpoint.kind === 'simulated', limits: readLimits(env) }
}

/** The limits from the environment, each capped; also used by the Cloudflare gateway, whose provider has no key. */
export function readLimits(env: Record<string, string | undefined>): Limits {
  const n = (key: string, fallback: number, max: number) => {
    const v = Number(env[key])
    return Number.isFinite(v) && v >= 0 && env[key] !== '' && env[key] !== undefined ? Math.min(v, max) : fallback
  }
  return {
    perMinute: n('AI_PER_MINUTE', 5, 60),
    perDay: n('AI_PER_DAY', 30, 500),
    monthlyTokensPerUser: n('AI_MONTHLY_TOKENS_PER_USER', 200_000, 10_000_000),
    monthlyTokensTotal: n('AI_MONTHLY_TOKENS_TOTAL', 2_000_000, 1_000_000_000),
    maxOutputTokens: n('AI_MAX_OUTPUT_TOKENS', 4000, 16_000),
    timeoutMs: n('AI_TIMEOUT_MS', 30_000, 60_000),
    retries: n('AI_RETRIES', 1, 2),
    cancelPollMs: Math.max(100, n('AI_CANCEL_POLL_MS', 1000, 10_000)),
  }
}

export type Reservation = 'ok' | 'minute' | 'day' | 'user_budget' | 'total_budget'

export interface Deps {
  config: Config | null
  provider: Provider | null
  /** the user id for a valid access token, else null */
  authenticate(token: string): Promise<string | null>
  /** true only if the user's latest consent record grants this version */
  hasConsent(userId: string, version: number): Promise<boolean>
  /** atomically counts one request against the limits */
  reserve(userId: string, limits: Limits): Promise<Reservation>
  recordTokens(userId: string, tokens: number): Promise<void>
  /**
   * Stop support, all optional: without them Stop still ends the browser's wait, but the provider call runs to its deadline.
   * markRequest registers the request and says whether it was already cancelled; isCancelled is polled while the provider works.
   */
  markRequest?(userId: string, requestId: string): Promise<boolean>
  /**
   * Preferred over markRequest when present (migration 16): also says whether this request id was already sent,
   * so a re-sent request never reaches the provider twice. If it fails, markRequest is used instead.
   */
  beginRequest?(userId: string, requestId: string): Promise<'new' | 'cancelled' | 'duplicate'>
  /** The owner's emergency switch (ai_settings.enabled = false). An error counts as paused. */
  aiPaused?(): Promise<boolean>
  isCancelled?(userId: string, requestId: string): Promise<boolean>
  cancel?(userId: string, requestId: string): Promise<void>
  allowedOrigin: string
  sleep?: (ms: number) => Promise<void>
  /**
   * Operator log for failures the owner must see (provider down, bad key, unusable answers). Never given a user id,
   * the question, the answer or a provider message: only the code, the HTTP status and the provider's status code.
   */
  log?(event: GatewayEvent): void
}

export interface GatewayEvent {
  error: ErrorCode
  status: number
  provider?: string
  model?: string
  /** e.g. "provider request failed (401)", or an exception's class name */
  detail?: string
}

/** Codes caused by the provider or the server, not by the person asking (plus the shared budget running out, below). */
const LOGGED: ReadonlySet<ErrorCode> = new Set(['timeout', 'provider_error', 'refused', 'invalid_response', 'unsafe_response', 'server_error'])

export type ErrorCode =
  | 'method' | 'unauthorised' | 'not_configured' | 'too_large' | 'invalid_request' | 'no_consent'
  | 'rate_limited' | 'quota_exceeded' | 'timeout' | 'cancelled' | 'provider_error' | 'refused' | 'invalid_response' | 'unsafe_response' | 'server_error'
  | 'paused' | 'duplicate'

export async function handle(request: Request, deps: Deps): Promise<Response> {
  const headers = {
    'content-type': 'application/json',
    'access-control-allow-origin': deps.allowedOrigin,
    'access-control-allow-headers': 'authorization, content-type, apikey, x-client-info',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'cache-control': 'no-store',
    vary: 'origin',
  }
  const send = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers })
  let detail: string | undefined
  const fail = (status: number, error: ErrorCode) => {
    if (LOGGED.has(error) || (error === 'quota_exceeded' && detail === 'total_budget')) {
      try { deps.log?.({ error, status, provider: deps.config?.provider, model: deps.config?.model, ...(detail ? { detail } : {}) }) } catch { /* logging never changes the answer */ }
    }
    return send(status, { error })
  }

  try {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method !== 'GET' && request.method !== 'POST') return fail(405, 'method')

    const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
    const userId = token ? await deps.authenticate(token) : null
    if (!userId) return fail(401, 'unauthorised')

    const { config, provider } = deps
    // Emergency switch: while paused the app answers offline and nothing reaches the provider.
    const paused = config && provider && deps.aiPaused ? await deps.aiPaused().catch(() => true) : false
    // Provider and model names are not secret; they let the app say which model answered.
    if (request.method === 'GET') return send(200, { configured: !!(config && provider) && !paused, ...(paused && { paused: true }), ...(config && provider && { provider: config.provider, model: config.model, endpoint: config.endpoint.kind, simulated: config.simulated }) })
    if (!config || !provider) return fail(503, 'not_configured')
    if (paused) return fail(503, 'paused')

    const raw = await readCapped(request, MAX_BODY_BYTES)
    if (raw === null) return fail(413, 'too_large')
    let body: unknown
    try {
      body = JSON.parse(raw)
    } catch {
      return fail(400, 'invalid_request')
    }
    // Stop: needs a valid login but no consent or quota, and always answers the same, so ids can't be probed.
    const stopId = parseCancel(body)
    if (stopId) {
      try {
        await deps.cancel?.(userId, stopId)
      } catch {
        // The provider call then ends at its deadline instead.
      }
      return send(200, { cancelled: true })
    }
    const parsed = parseRequest(body)
    if (!parsed) return fail(400, 'invalid_request')
    const { requestId, ...input } = parsed
    if (!(await deps.hasConsent(userId, CONSENT_VERSION))) return fail(403, 'no_consent')

    // Safety topics get a fixed answer and never reach the model (so they cost nothing).
    const minor = (input.context.profile as { ageBand?: string } | undefined)?.ageBand === 'under18'
    const hit = screenQuestion(input.question, minor)
    if (hit) return send(200, { version: 1, text: hit.reply, actions: [], followUps: [], safety: hit.category })

    const reservation = await deps.reserve(userId, config.limits)
    if (reservation === 'minute') return fail(429, 'rate_limited')
    if (reservation !== 'ok') {
      detail = reservation
      return fail(429, 'quota_exceeded')
    }

    // Pressed Stop before the call began: nothing was sent to the provider, so the held tokens are released.
    // A request id seen before (a re-send) is refused the same way, so it is never billed twice.
    let start: 'new' | 'cancelled' | 'duplicate' = 'new'
    if (requestId && (deps.beginRequest || deps.markRequest)) {
      try {
        start = deps.beginRequest ? await deps.beginRequest(userId, requestId) : (await deps.markRequest!(userId, requestId)) ? 'cancelled' : 'new'
      } catch {
        try {
          if (deps.beginRequest && deps.markRequest) start = (await deps.markRequest(userId, requestId)) ? 'cancelled' : 'new'
        } catch {
          // Best effort: without the flag, Stop falls back to the deadline.
        }
      }
    }
    if (start !== 'new') {
      await deps.recordTokens(userId, 0)
      return start === 'duplicate' ? fail(409, 'duplicate') : fail(499, 'cancelled')
    }
    const watch = requestId && deps.isCancelled ? { check: () => deps.isCancelled!(userId, requestId), everyMs: config.limits.cancelPollMs } : undefined
    const started = Date.now()
    const result = await callProvider(provider, input, config.limits, request.signal, deps.sleep, watch, (d) => { detail = d })
    if (typeof result === 'string') {
      // A failed call is assumed free; a timed-out or cancelled one may have been billed.
      if (result === 'provider_error') await deps.recordTokens(userId, 0)
      return fail(result === 'timeout' ? 504 : result === 'cancelled' ? 499 : 502, result)
    }
    // Tokens were spent even if the answer turns out to be unusable.
    await deps.recordTokens(userId, result.tokens)
    if (result.refused) return fail(422, 'refused')

    const output = result.output
    const answer: CoachResponse | null = output && typeof output === 'object' ? parseResponse({ ...output, version: 1 }) : null
    if (!answer) return fail(502, 'invalid_response')
    const said = [answer.text, ...answer.followUps, ...answer.actions.map((a) => (a.type === 'remember' ? a.text : ''))]
    if (said.some(isUnsafeAnswer)) return fail(502, 'unsafe_response')
    // Server-side evidence for whoever checks this reply: where it went, whether that was declared a simulation,
    // and the provider's own identifiers. The host is named only for a provider's official address.
    return send(200, {
      ...answer,
      meta: {
        provider: config.provider, model: config.model, ms: Date.now() - started,
        endpoint: config.endpoint.kind, simulated: config.simulated,
        ...(config.endpoint.kind === 'official' && { host: config.endpoint.host }),
        evidence: cleanEvidence(result.evidence, config.apiKey),
      },
    })
  } catch (e) {
    detail = e instanceof Error ? e.name.slice(0, 40) : 'unknown'
    return fail(500, 'server_error')
  }
}

/** Reads the body, giving up as soon as it passes the limit. */
async function readCapped(request: Request, max: number): Promise<string | null> {
  if (Number(request.headers.get('content-length') ?? 0) > max) return null
  if (!request.body) return ''
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      return null
    }
    text += decoder.decode(value, { stream: true })
  }
}

/** One overall deadline; retries only errors the adapter marks as temporary. Stops if the caller leaves. */
async function callProvider(
  provider: Provider,
  input: CoachRequest,
  limits: Limits,
  caller: AbortSignal,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  watch?: { check(): Promise<boolean>; everyMs: number },
  /** the reason for the last failed attempt: a ProviderError's own message (status only) or an exception's class name */
  onError?: (detail: string) => void,
): Promise<ProviderResult | 'timeout' | 'cancelled' | 'provider_error'> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve('timeout')
    }, limits.timeoutMs)
  })
  let leave = () => {}
  const cancelled = new Promise<'cancelled'>((resolve) => {
    leave = () => {
      controller.abort()
      resolve('cancelled')
    }
    if (caller.aborted) leave()
    else caller.addEventListener('abort', leave)
  })
  // The browser's disconnect does not always reach the function, so also look for an explicit Stop while the provider works.
  let poller: ReturnType<typeof setInterval> | undefined
  if (watch) {
    let checking = false
    poller = setInterval(async () => {
      if (checking) return
      checking = true
      try {
        if (await watch.check()) leave()
      } catch {
        // A failed check never ends the request: the deadline still applies.
      } finally {
        checking = false
      }
    }, watch.everyMs)
  }
  const attempts = async () => {
    for (let attempt = 0; ; attempt++) {
      if (controller.signal.aborted) return 'provider_error' as const
      try {
        return await provider.complete(input, { maxOutputTokens: limits.maxOutputTokens, signal: controller.signal })
      } catch (e) {
        onError?.(e instanceof ProviderError ? e.message.slice(0, 80) : e instanceof Error ? e.name.slice(0, 40) : 'unknown')
        const retry = e instanceof ProviderError && e.retryable && attempt < limits.retries && !controller.signal.aborted
        if (!retry) return 'provider_error' as const
        await sleep(500 * (attempt + 1))
      }
    }
  }
  try {
    return await Promise.race([cancelled, deadline, attempts()])
  } finally {
    clearTimeout(timer)
    clearInterval(poller)
    caller.removeEventListener('abort', leave)
  }
}
