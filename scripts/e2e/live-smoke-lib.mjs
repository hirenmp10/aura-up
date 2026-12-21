// Guards for scripts/e2e/live-smoke.mjs, kept separate so they can be unit-tested without running the smoke test.

/** The provider label, from the gateway's own report only. A model named "synthetic-…" is the local stub. */
export function classify(status) {
  if (!status?.configured || !status.provider || !status.model) return { mode: 'NOT CONFIGURED' }
  return { mode: /^synthetic-/.test(status.model) ? 'SIMULATED' : 'REAL', provider: status.provider, model: status.model }
}

/** Providers that bill per request. Anything not listed here as free is treated as paid. */
export const FREE_TIER_PROVIDERS = ['groq', 'gemini', 'ollama']

/** Why a REAL run may not start, or '' when it may. Checked before any AI request is sent. */
export function realRunBlock({ provider }, env, ledger, now = Date.now()) {
  if (env.LIVE_SMOKE_CONFIRM !== 'one-real-request') return 'This would send one request to a real AI provider. Set LIVE_SMOKE_CONFIRM=one-real-request to allow exactly one.'
  if (!FREE_TIER_PROVIDERS.includes(provider) && env.LIVE_SMOKE_ALLOW_PAID !== 'yes') return `${provider} may bill for requests. Set LIVE_SMOKE_ALLOW_PAID=yes only with a spending approval.`
  const last = ledger?.realRuns?.at(-1)
  if (last && now - Date.parse(last.at) < 24 * 3600_000 && env.LIVE_SMOKE_AGAIN !== 'yes') return `A real smoke run already happened at ${last.at}. Set LIVE_SMOKE_AGAIN=yes to run again.`
  return ''
}

/** Requests allowed to reach the Coach endpoint in one smoke run. */
export const MAX_AI_REQUESTS = 1
