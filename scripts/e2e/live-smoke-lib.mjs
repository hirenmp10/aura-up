// Guards and verdicts for scripts/e2e/live-smoke.mjs, kept separate so they can be unit-tested without running it.
//
// A model name proves nothing: anything can be called "claude-…" or "gpt-…". The verdict rests only on what the
// gateway itself reports from its server-side configuration and from the provider's response:
//   - `simulated`: true only when the function was started with AI_SIMULATED=true (a declared stand-in);
//   - `endpoint`: "official" only for the provider's own documented address (see supabase/functions/_shared/endpoint.ts);
//   - `evidence`: the provider's request id, response id and reported model, read from its response.
// The smoke test also has to pass every end-to-end check before anything is called LIVE_VERIFIED.

/** Every verdict, from weakest to strongest claim. */
export const STATES = {
  OFFLINE: 'OFFLINE', // the gateway says AI is off or paused: the app answers with its offline coach
  UNKNOWN: 'UNKNOWN', // the gateway's report is missing, malformed, contradictory or from an undeclared address
  SIMULATED: 'SIMULATED', // a declared stand-in answered; no AI provider was involved
  CONFIGURED: 'CONFIGURED', // a real provider address is configured; nothing has been sent yet
  PROVIDER_RESPONSE: 'PROVIDER_RESPONSE', // the configured provider answered, with its own identifiers
  LIVE_VERIFIED: 'LIVE_VERIFIED', // as above, at the official address, with a request id, and every check passed
  FAILED: 'FAILED', // a request was made and the answer was an error or invalid, or a check failed
}

const ENDPOINTS = ['official', 'simulated', 'local', 'custom']
const text = (v) => typeof v === 'string' && v.length > 0 && v.length <= 120

/** The verdict from the gateway's GET report alone, before any question is sent. */
export function classifyStatus(status) {
  if (!status || typeof status !== 'object') return { state: STATES.UNKNOWN, reason: 'no readable status from the gateway' }
  if (status.configured === false) return { state: STATES.OFFLINE, reason: status.paused ? 'AI is paused by the owner' : 'AI is not configured' }
  if (status.configured !== true || !text(status.provider) || !text(status.model)) return { state: STATES.UNKNOWN, reason: 'status lacks provider or model' }
  const base = { provider: status.provider, model: status.model, endpoint: status.endpoint }
  if (typeof status.simulated !== 'boolean' || !ENDPOINTS.includes(status.endpoint)) return { ...base, state: STATES.UNKNOWN, reason: 'status lacks endpoint or simulation metadata (older gateway?)' }
  if (status.simulated) {
    return status.endpoint === 'simulated'
      ? { ...base, state: STATES.SIMULATED, reason: 'declared simulation (AI_SIMULATED=true)' }
      : { ...base, state: STATES.UNKNOWN, reason: 'simulated flag with a non-simulated endpoint' }
  }
  if (status.endpoint === 'simulated') return { ...base, state: STATES.UNKNOWN, reason: 'simulated endpoint without the simulated flag' }
  if (status.endpoint === 'custom') return { ...base, state: STATES.UNKNOWN, reason: 'custom endpoint: cannot be verified as the provider' }
  return { ...base, state: STATES.CONFIGURED, reason: status.endpoint === 'local' ? 'local model (Ollama) configured' : 'official provider address configured' }
}

/**
 * The verdict for one Coach reply, given the status verdict. `reply` is { status, body } from the browser.
 * Returns PROVIDER_RESPONSE at most: LIVE_VERIFIED also needs the end-to-end checks (see finalVerdict).
 */
export function classifyReply(statusVerdict, reply) {
  if (!reply) return { state: STATES.FAILED, reason: 'no reply was captured' }
  const body = reply.body ?? {}
  if (reply.status !== 200) return { state: STATES.FAILED, reason: `HTTP ${reply.status}${typeof body.error === 'string' ? ` · ${body.error}` : ''}` }
  if (typeof body.text !== 'string' || !Array.isArray(body.actions) || !Array.isArray(body.followUps)) return { state: STATES.FAILED, reason: 'reply does not match the Coach schema' }
  const meta = body.meta
  if (!meta || typeof meta !== 'object') return { state: STATES.UNKNOWN, reason: 'reply has no server metadata' }
  if (meta.simulated === true || meta.endpoint === 'simulated') {
    return statusVerdict.state === STATES.SIMULATED
      ? { state: STATES.SIMULATED, reason: 'answered by the declared stand-in', evidence: pick(meta.evidence && typeof meta.evidence === 'object' ? meta.evidence : {}) }
      : { state: STATES.UNKNOWN, reason: 'reply says simulated but status did not' }
  }
  if (statusVerdict.state !== STATES.CONFIGURED) return { state: STATES.UNKNOWN, reason: `status was ${statusVerdict.state}, reply claims a provider` }
  if (meta.simulated !== false || meta.endpoint !== statusVerdict.endpoint || meta.provider !== statusVerdict.provider || meta.model !== statusVerdict.model) {
    return { state: STATES.UNKNOWN, reason: 'reply metadata does not match the gateway status' }
  }
  const evidence = meta.evidence && typeof meta.evidence === 'object' ? meta.evidence : {}
  if (!text(evidence.requestId) && !text(evidence.responseId)) return { state: STATES.UNKNOWN, reason: 'no provider request or response id' }
  return { state: STATES.PROVIDER_RESPONSE, reason: 'answered by the configured provider', evidence: pick(evidence) }
}

const pick = (e) => Object.fromEntries(['requestId', 'responseId', 'responseModel'].filter((k) => text(e[k])).map((k) => [k, e[k]]))

/**
 * Whether the model a provider reports is the one configured. Exact match, plus the one documented version form:
 * Anthropic's dated snapshot of an alias ("claude-haiku-4-5" → "claude-haiku-4-5-20251001", both listed in
 * @anthropic-ai/sdk 1.23.0). Groq ids already carry their namespace ("openai/gpt-oss-120b" in groq-sdk), so they
 * must match exactly; so must every other provider, whose response format has not been checked. Anything else is
 * not a match, and the run stays PROVIDER_RESPONSE with the reason instead of LIVE_VERIFIED.
 */
export function sameModel(configured, reported, provider) {
  if (!text(configured) || !text(reported)) return false
  if (reported === configured) return true
  if (provider !== 'anthropic' || !/^claude-[a-z]+(-\d+){1,2}$/.test(configured)) return false
  const m = reported.slice(configured.length).match(/^-(20\d{2})(\d{2})(\d{2})$/)
  return reported.startsWith(configured) && !!m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31
}

/**
 * The run's final verdict. LIVE_VERIFIED needs all of: a provider response from the official address, the
 * provider's own request id, a reported model matching the configured one, an authorised real run, and every
 * end-to-end check passed. Anything short of that keeps the weaker verdict; a failed check is FAILED.
 */
export function finalVerdict({ statusVerdict, replyVerdict, checksPassed, authorisedReal }) {
  if (statusVerdict.state === STATES.OFFLINE) return { state: STATES.OFFLINE, reason: statusVerdict.reason }
  if (!replyVerdict) return checksPassed ? statusVerdict : { state: STATES.FAILED, reason: 'checks failed before a reply' }
  if (replyVerdict.state === STATES.FAILED || !checksPassed) return { state: STATES.FAILED, reason: replyVerdict.state === STATES.FAILED ? replyVerdict.reason : 'an end-to-end check failed' }
  if (replyVerdict.state !== STATES.PROVIDER_RESPONSE) return replyVerdict
  const e = replyVerdict.evidence ?? {}
  const missing = [
    statusVerdict.endpoint !== 'official' && 'official provider address',
    !text(e.requestId) && "the provider's request id",
    !sameModel(statusVerdict.model, e.responseModel, statusVerdict.provider) && 'a reported model matching the configured one',
    !authorisedReal && 'an authorised real run',
  ].filter(Boolean)
  return missing.length
    ? { ...replyVerdict, reason: `provider answered; not live-verified (missing ${missing.join(', ')})` }
    : { ...replyVerdict, state: STATES.LIVE_VERIFIED, reason: 'official provider answered with its request id; every check passed' }
}

/** Providers with a no-card free tier, when reached at their official address. Everything else counts as paid. */
export const FREE_TIER_PROVIDERS = ['groq', 'gemini']

/**
 * Why a request may not be sent, or '' when it may. Only a declared simulation is exempt; every other state,
 * UNKNOWN included, needs the explicit confirmation, the paid-provider approval unless provably free, and the
 * once-a-day limit. OFFLINE never sends.
 */
export function requestBlock(statusVerdict, env, ledger, now = Date.now()) {
  const { state, provider, endpoint } = statusVerdict
  if (state === STATES.OFFLINE) return 'AI is off on the gateway; nothing to test.'
  if (state === STATES.SIMULATED) return ''
  if (env.LIVE_SMOKE_CONFIRM !== 'one-real-request') return `This may send one request to a real AI provider (${state}). Set LIVE_SMOKE_CONFIRM=one-real-request to allow exactly one.`
  const free = state === STATES.CONFIGURED && ((endpoint === 'official' && FREE_TIER_PROVIDERS.includes(provider)) || (endpoint === 'local' && provider === 'ollama'))
  if (!free && env.LIVE_SMOKE_ALLOW_PAID !== 'yes') return `${provider ?? 'This provider'} (${state}, ${endpoint ?? 'unknown address'}) may bill for requests. Set LIVE_SMOKE_ALLOW_PAID=yes only with a spending approval.`
  const last = ledger?.realRuns?.at(-1)
  if (last && now - Date.parse(last.at) < 24 * 3600_000 && env.LIVE_SMOKE_AGAIN !== 'yes') return `A real smoke run already happened at ${last.at}. Set LIVE_SMOKE_AGAIN=yes to run again.`
  return ''
}

/** Requests allowed to reach the Coach endpoint in one smoke run. */
export const MAX_AI_REQUESTS = 1
