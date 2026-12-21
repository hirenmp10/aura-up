/**
 * How the project tells a genuine provider answer from a simulated, unknown or failed one. A model name proves
 * nothing: verdicts rest on the gateway's server-side configuration and the provider's own identifiers.
 * Mock providers, fake fetch functions and fixtures only; no request leaves this machine.
 */
import { describe, expect, it, vi } from 'vitest'
import { classifyReply, classifyStatus, finalVerdict, requestBlock, sameModel, STATES } from '../scripts/e2e/live-smoke-lib.mjs'
import { anthropicProvider } from '../supabase/functions/_shared/anthropic'
import { endpointProblem, resolveEndpoint } from '../supabase/functions/_shared/endpoint'
import { cleanEvidence, handle, readConfig, type Deps, type Provider } from '../supabase/functions/_shared/gateway'
import { openaiCompatibleFromEnv } from '../supabase/functions/_shared/openai-compatible'

const REQUEST = { version: 1, question: 'How should I think about my training?', history: [], context: {} }
const GOOD = { text: 'Keep going.', actions: [], followUps: [] }
const options = { maxOutputTokens: 1000, signal: new AbortController().signal }

// ---- fixtures for the verdict functions ----
const groqStatus = { configured: true, provider: 'groq', model: 'openai/gpt-oss-120b', endpoint: 'official', simulated: false }
const simStatus = { configured: true, provider: 'anthropic', model: 'synthetic-model', endpoint: 'simulated', simulated: true }
const reply = (meta: Record<string, unknown> | undefined, status = 200, body: Record<string, unknown> = GOOD) => ({ status, body: { ...body, ...(meta && { meta }) } })
const groqMeta = (evidence: Record<string, unknown> = { requestId: 'req_01abc', responseId: 'chatcmpl-1', responseModel: 'openai/gpt-oss-120b' }) =>
  ({ provider: 'groq', model: 'openai/gpt-oss-120b', ms: 900, endpoint: 'official', simulated: false, host: 'api.groq.com', evidence })

describe('verdict from the gateway status', () => {
  it('ignores misleading model names: only the server-side flags count', () => {
    // A stand-in that calls itself a real model is still a simulation.
    expect(classifyStatus({ ...simStatus, model: 'claude-sonnet-5-5' }).state).toBe(STATES.SIMULATED)
    expect(classifyStatus({ ...simStatus, provider: 'groq', model: 'openai/gpt-oss-120b' }).state).toBe(STATES.SIMULATED)
    // A real address with a "synthetic" model name is not a simulation either.
    expect(classifyStatus({ ...groqStatus, model: 'synthetic-model' }).state).toBe(STATES.CONFIGURED)
  })
  it('says CONFIGURED, never live, before anything is sent', () => {
    expect(classifyStatus(groqStatus)).toMatchObject({ state: STATES.CONFIGURED, provider: 'groq', endpoint: 'official' })
    expect(classifyStatus({ ...groqStatus, provider: 'ollama', endpoint: 'local' }).state).toBe(STATES.CONFIGURED)
  })
  it('is UNKNOWN when metadata is missing, malformed or contradictory', () => {
    expect(classifyStatus(null).state).toBe(STATES.UNKNOWN)
    expect(classifyStatus('ok').state).toBe(STATES.UNKNOWN)
    // An older gateway reported only provider and model: not enough to know anything.
    expect(classifyStatus({ configured: true, provider: 'groq', model: 'openai/gpt-oss-120b' }).state).toBe(STATES.UNKNOWN)
    expect(classifyStatus({ ...groqStatus, endpoint: 'somewhere' }).state).toBe(STATES.UNKNOWN)
    expect(classifyStatus({ ...groqStatus, simulated: 'false' }).state).toBe(STATES.UNKNOWN)
    expect(classifyStatus({ ...groqStatus, simulated: true }).state).toBe(STATES.UNKNOWN)
    expect(classifyStatus({ ...simStatus, simulated: false }).state).toBe(STATES.UNKNOWN)
    expect(classifyStatus({ ...groqStatus, provider: 'openai-compatible', endpoint: 'custom' }).state).toBe(STATES.UNKNOWN)
    expect(classifyStatus({ ...groqStatus, model: '' }).state).toBe(STATES.UNKNOWN)
  })
  it('is OFFLINE when AI is off or paused', () => {
    expect(classifyStatus({ configured: false }).state).toBe(STATES.OFFLINE)
    expect(classifyStatus({ configured: false, paused: true, provider: 'groq', model: 'x' })).toMatchObject({ state: STATES.OFFLINE, reason: /paused/ })
  })
})

describe('verdict for one reply', () => {
  const configured = classifyStatus(groqStatus)
  it('needs the provider’s own identifiers for PROVIDER_RESPONSE', () => {
    expect(classifyReply(configured, reply(groqMeta()))).toMatchObject({ state: STATES.PROVIDER_RESPONSE, evidence: { requestId: 'req_01abc' } })
    expect(classifyReply(configured, reply(groqMeta({ responseId: 'chatcmpl-1' }))).state).toBe(STATES.PROVIDER_RESPONSE)
  })
  it('is UNKNOWN when metadata is missing or does not match the status', () => {
    expect(classifyReply(configured, reply(undefined)).state).toBe(STATES.UNKNOWN)
    expect(classifyReply(configured, reply(groqMeta({}))).state).toBe(STATES.UNKNOWN)
    expect(classifyReply(configured, reply({ ...groqMeta(), evidence: undefined })).state).toBe(STATES.UNKNOWN)
    expect(classifyReply(configured, reply({ ...groqMeta(), model: 'openai/gpt-oss-20b' })).state).toBe(STATES.UNKNOWN)
    expect(classifyReply(configured, reply({ ...groqMeta(), endpoint: 'custom' })).state).toBe(STATES.UNKNOWN)
    // A reply that claims to be simulated when the status did not.
    expect(classifyReply(configured, reply({ ...groqMeta(), simulated: true })).state).toBe(STATES.UNKNOWN)
    // A reply that claims a provider when the status was a simulation.
    expect(classifyReply(classifyStatus(simStatus), reply(groqMeta())).state).toBe(STATES.UNKNOWN)
  })
  it('is FAILED for errors and invalid answers', () => {
    expect(classifyReply(configured, null).state).toBe(STATES.FAILED)
    expect(classifyReply(configured, reply(undefined, 502, { error: 'invalid_response' }))).toMatchObject({ state: STATES.FAILED, reason: /502 · invalid_response/ })
    expect(classifyReply(configured, reply(groqMeta(), 200, { text: 'hi' })).state).toBe(STATES.FAILED)
    expect(classifyReply(configured, reply(groqMeta(), 200, { text: 42, actions: [], followUps: [] })).state).toBe(STATES.FAILED)
  })
  it('a declared stand-in stays SIMULATED, with its identifiers kept for the record', () => {
    const sim = classifyStatus(simStatus)
    const meta = { provider: 'anthropic', model: 'synthetic-model', ms: 3, endpoint: 'simulated', simulated: true, evidence: { requestId: 'req_stub_synthetic' } }
    expect(classifyReply(sim, reply(meta))).toMatchObject({ state: STATES.SIMULATED, evidence: { requestId: 'req_stub_synthetic' } })
  })
})

describe('final verdict', () => {
  const statusVerdict = classifyStatus(groqStatus)
  const ok = { statusVerdict, replyVerdict: classifyReply(statusVerdict, reply(groqMeta())), checksPassed: true, authorisedReal: true }
  it('is LIVE_VERIFIED only with every condition met', () => {
    expect(finalVerdict(ok).state).toBe(STATES.LIVE_VERIFIED)
  })
  it('stays PROVIDER_RESPONSE when any condition is missing, and says which', () => {
    expect(finalVerdict({ ...ok, authorisedReal: false })).toMatchObject({ state: STATES.PROVIDER_RESPONSE, reason: /authorised/ })
    const noRequestId = classifyReply(statusVerdict, reply(groqMeta({ responseId: 'chatcmpl-1', responseModel: 'openai/gpt-oss-120b' })))
    expect(finalVerdict({ ...ok, replyVerdict: noRequestId })).toMatchObject({ state: STATES.PROVIDER_RESPONSE, reason: /request id/ })
    const otherModel = classifyReply(statusVerdict, reply(groqMeta({ requestId: 'req_1', responseModel: 'llama-3.1-8b-instant' })))
    expect(finalVerdict({ ...ok, replyVerdict: otherModel })).toMatchObject({ state: STATES.PROVIDER_RESPONSE, reason: /model/ })
    const local = classifyStatus({ ...groqStatus, provider: 'ollama', endpoint: 'local' })
    const localReply = classifyReply(local, reply({ ...groqMeta(), provider: 'ollama', endpoint: 'local' }))
    expect(finalVerdict({ ...ok, statusVerdict: local, replyVerdict: localReply })).toMatchObject({ state: STATES.PROVIDER_RESPONSE, reason: /official/ })
  })
  it('is FAILED when an end-to-end check fails, even after a good reply', () => {
    expect(finalVerdict({ ...ok, checksPassed: false }).state).toBe(STATES.FAILED)
  })
  it('can never turn a simulation, an unknown or an offline gateway into a live result', () => {
    const sim = classifyStatus(simStatus)
    const simReply = classifyReply(sim, reply({ provider: 'anthropic', model: 'synthetic-model', ms: 1, endpoint: 'simulated', simulated: true, evidence: { requestId: 'r' } }))
    expect(finalVerdict({ statusVerdict: sim, replyVerdict: simReply, checksPassed: true, authorisedReal: true }).state).toBe(STATES.SIMULATED)
    const unknown = classifyStatus({ configured: true, provider: 'groq', model: 'm' })
    expect(finalVerdict({ statusVerdict: unknown, replyVerdict: classifyReply(unknown, reply(groqMeta())), checksPassed: true, authorisedReal: true }).state).toBe(STATES.UNKNOWN)
    expect(finalVerdict({ statusVerdict: classifyStatus({ configured: false }), replyVerdict: null, checksPassed: false, authorisedReal: true }).state).toBe(STATES.OFFLINE)
  })
  it('matches a model exactly, or an Anthropic alias to its dated snapshot, nothing looser', () => {
    // Documented forms: alias and dated snapshot (@anthropic-ai/sdk 1.23.0), namespaced Groq ids (groq-sdk).
    expect(sameModel('claude-sonnet-5-5', 'claude-sonnet-5-5', 'anthropic')).toBe(true)
    expect(sameModel('claude-haiku-4-5', 'claude-haiku-4-5-20251001', 'anthropic')).toBe(true)
    expect(sameModel('openai/gpt-oss-120b', 'openai/gpt-oss-120b', 'groq')).toBe(true)
    // Arbitrary suffixes are not versions.
    for (const bad of ['claude-sonnet-5-5-evil', 'claude-sonnet-5-5-1', 'claude-sonnet-5-5-2026120', 'claude-sonnet-5-5-202612011', 'claude-sonnet-5-5-20261301', 'claude-sonnet-5-5-20261200', 'claude-sonnet-5-5-19991201', 'claude-sonnet-5-5-20261201-x', 'claude-sonnet-5-5x20261201', 'Claude-Sonnet-5-5']) {
      expect(sameModel('claude-sonnet-5-5', bad, 'anthropic'), bad).toBe(false)
    }
    // A dated form is accepted only from Anthropic, and only for an alias (not a snapshot of a snapshot).
    expect(sameModel('claude-sonnet-5-5', 'claude-sonnet-5-5-20261201', 'groq')).toBe(false)
    expect(sameModel('claude-sonnet-5-5', 'claude-sonnet-5-5-20261201', undefined)).toBe(false)
    expect(sameModel('claude-haiku-4-5-20251001', 'claude-haiku-4-5-20251001-20251002', 'anthropic')).toBe(false)
    // Namespaces must match: no stripping, adding or swapping.
    expect(sameModel('gpt-oss-120b', 'openai/gpt-oss-120b', 'groq')).toBe(false)
    expect(sameModel('openai/gpt-oss-120b', 'gpt-oss-120b', 'groq')).toBe(false)
    expect(sameModel('openai/gpt-oss-120b', 'evil/openai/gpt-oss-120b', 'groq')).toBe(false)
    expect(sameModel('openai/gpt-oss-120b', 'openai/gpt-oss-120b-preview', 'groq')).toBe(false)
    expect(sameModel('openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'groq')).toBe(false)
    expect(sameModel('claude-sonnet-5-5', 'claude-sonnet-5', 'anthropic')).toBe(false)
    expect(sameModel('m', undefined, 'groq')).toBe(false)
    expect(sameModel('', '', 'groq')).toBe(false)
  })
  it('a look-alike reported model keeps the run below LIVE_VERIFIED, with the reason', () => {
    const status = classifyStatus({ configured: true, provider: 'groq', model: 'openai/gpt-oss-120b', endpoint: 'official', simulated: false })
    const verdict = (responseModel: string) => finalVerdict({
      statusVerdict: status,
      replyVerdict: classifyReply(status, reply({ provider: 'groq', model: 'openai/gpt-oss-120b', ms: 1, endpoint: 'official', simulated: false, evidence: { requestId: 'req_1', responseId: 'chatcmpl-1', responseModel } })),
      checksPassed: true, authorisedReal: true,
    })
    expect(verdict('openai/gpt-oss-120b').state).toBe(STATES.LIVE_VERIFIED)
    for (const m of ['openai/gpt-oss-120b-evil', 'other/openai/gpt-oss-120b', 'gpt-oss-120b']) {
      expect(verdict(m)).toMatchObject({ state: STATES.PROVIDER_RESPONSE, reason: expect.stringMatching(/matching the configured one/) })
    }
  })
})

describe('spending guards before any request', () => {
  const env = { LIVE_SMOKE_CONFIRM: 'one-real-request' }
  it('only a declared simulation is exempt', () => {
    expect(requestBlock(classifyStatus(simStatus), {}, null)).toBe('')
    expect(requestBlock(classifyStatus(groqStatus), {}, null)).toMatch(/LIVE_SMOKE_CONFIRM/)
    expect(requestBlock(classifyStatus(groqStatus), { LIVE_SMOKE_CONFIRM: 'yes' }, null)).toMatch(/LIVE_SMOKE_CONFIRM/)
    expect(requestBlock(classifyStatus({ configured: false }), env, null)).toMatch(/off/)
  })
  it('a free tier counts only at the provider’s official address', () => {
    expect(requestBlock(classifyStatus(groqStatus), env, null)).toBe('')
    expect(requestBlock(classifyStatus({ ...groqStatus, provider: 'ollama', endpoint: 'local' }), env, null)).toBe('')
    for (const status of [{ ...groqStatus, provider: 'anthropic', model: 'claude-sonnet-5-5' }, { ...groqStatus, provider: 'openrouter' }]) {
      expect(requestBlock(classifyStatus(status), env, null)).toMatch(/LIVE_SMOKE_ALLOW_PAID/)
      expect(requestBlock(classifyStatus(status), { ...env, LIVE_SMOKE_ALLOW_PAID: 'yes' }, null)).toBe('')
    }
  })
  it('unknown environments keep every safeguard, even if they name a free provider', () => {
    const unknowns = [null, { configured: true, provider: 'groq', model: 'm' }, { ...groqStatus, endpoint: 'custom' }, { ...groqStatus, simulated: true }]
    for (const status of unknowns) {
      const verdict = classifyStatus(status)
      expect(verdict.state).toBe(STATES.UNKNOWN)
      expect(requestBlock(verdict, {}, null)).toMatch(/LIVE_SMOKE_CONFIRM/)
      expect(requestBlock(verdict, env, null)).toMatch(/LIVE_SMOKE_ALLOW_PAID/)
    }
  })
  it('refuses a second non-simulated run within 24 hours unless asked again', () => {
    const now = Date.parse('2026-12-21T12:00:00Z')
    const ledger = { realRuns: [{ at: '2026-12-21T02:00:00Z' }] }
    const verdict = classifyStatus(groqStatus)
    expect(requestBlock(verdict, env, ledger, now)).toMatch(/already happened/)
    expect(requestBlock(verdict, { ...env, LIVE_SMOKE_AGAIN: 'yes' }, ledger, now)).toBe('')
    expect(requestBlock(verdict, env, { realRuns: [{ at: '2026-12-20T02:00:00Z' }] }, now)).toBe('')
  })
})

describe('controlled provider addresses (server side)', () => {
  const base = { AI_ENABLED: 'true', AI_API_KEY: 'test-not-a-key', AI_MODEL: 'm' }
  it('reports the official address for each provider', () => {
    expect(resolveEndpoint({ AI_PROVIDER: 'groq' })).toEqual({ kind: 'official', url: 'https://api.groq.com/openai/v1', host: 'api.groq.com' })
    expect(resolveEndpoint({ AI_PROVIDER: 'anthropic' })).toMatchObject({ kind: 'official', host: 'api.anthropic.com' })
    expect(resolveEndpoint({ AI_PROVIDER: 'gemini' })).toMatchObject({ kind: 'official', host: 'generativelanguage.googleapis.com' })
    expect(resolveEndpoint({ AI_PROVIDER: 'ollama' })).toMatchObject({ kind: 'local' })
  })
  it('refuses an undeclared address, so a stub or a typo can never pass as the provider', () => {
    // The CI stub override, without the simulation flag, now leaves the Coach offline.
    expect(resolveEndpoint({ AI_PROVIDER: 'anthropic', ANTHROPIC_BASE_URL: 'http://172.17.0.1:54329' })).toBeNull()
    expect(resolveEndpoint({ AI_PROVIDER: 'anthropic', ANTHROPIC_BASE_URL: 'https://proxy.example.test' })).toBeNull()
    expect(endpointProblem({ AI_PROVIDER: 'groq', AI_BASE_URL: 'https://api.groq.com.evil.test/openai/v1' })).toBe('endpoint_not_approved')
    expect(resolveEndpoint({ AI_PROVIDER: 'groq', AI_BASE_URL: 'http://api.groq.com/openai/v1' })).toBeNull()
    expect(resolveEndpoint({ AI_PROVIDER: 'mock' })).toBeNull()
    expect(readConfig({ ...base, AI_PROVIDER: 'anthropic', ANTHROPIC_BASE_URL: 'http://localhost:1' })).toBeNull()
  })
  it('a custom address must be approved by exact host, and is reported as custom', () => {
    const env = { AI_PROVIDER: 'openai-compatible', AI_BASE_URL: 'https://llm.example.test/v1' }
    expect(resolveEndpoint(env)).toBeNull()
    expect(resolveEndpoint({ ...env, AI_ENDPOINT_APPROVED: 'example.test' })).toBeNull()
    expect(resolveEndpoint({ ...env, AI_ENDPOINT_APPROVED: 'llm.example.test' })).toMatchObject({ kind: 'custom' })
  })
  it('a declared simulation may use a local or private address, but never an official one', () => {
    expect(resolveEndpoint({ AI_PROVIDER: 'anthropic', AI_SIMULATED: 'true', ANTHROPIC_BASE_URL: 'http://172.17.0.1:54329' })).toMatchObject({ kind: 'simulated', host: '172.17.0.1' })
    expect(resolveEndpoint({ AI_PROVIDER: 'anthropic', AI_SIMULATED: 'true' })).toBeNull()
    expect(endpointProblem({ AI_PROVIDER: 'groq', AI_SIMULATED: 'true' })).toBe('simulated_official_endpoint')
    expect(resolveEndpoint({ AI_PROVIDER: 'groq', AI_SIMULATED: 'true', AI_BASE_URL: 'http://8.8.8.8/v1' })).toBeNull()
    expect(resolveEndpoint({ AI_PROVIDER: 'mock', AI_SIMULATED: 'true' })).toMatchObject({ kind: 'simulated' })
    // Only the exact value "true" declares a simulation.
    expect(resolveEndpoint({ AI_PROVIDER: 'mock', AI_SIMULATED: 'yes' })).toBeNull()
  })
  it('never falls back to another provider', () => {
    expect(readConfig({ ...base, AI_PROVIDER: '' })).toBeNull()
    expect(readConfig({ ...base, AI_PROVIDER: 'claude' })).toBeNull()
    expect(openaiCompatibleFromEnv(fetch, { AI_PROVIDER: 'groq', AI_BASE_URL: 'https://openrouter.ai/api/v1' }, 'k', 'm')).toBeNull()
  })
})

describe('server-side evidence', () => {
  it('Anthropic: request id from the SDK’s non-enumerable field, plus message id and model', async () => {
    const message = { id: 'msg_01', model: 'claude-sonnet-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(GOOD) }], usage: { input_tokens: 5, output_tokens: 10 } }
    Object.defineProperty(message, '_request_id', { value: 'req_011', enumerable: false })
    const provider = anthropicProvider({ messages: { create: async () => message } }, 'claude-sonnet-5-5')
    expect(await provider.complete(REQUEST as never, options)).toEqual({ output: GOOD, tokens: 15, evidence: { requestId: 'req_011', responseId: 'msg_01', responseModel: 'claude-sonnet-5-5' } })
  })
  it('OpenAI-compatible: x-request-id header, then body id and model; nothing invented when absent', async () => {
    const body = (extra: object) => JSON.stringify({ ...extra, choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(GOOD) } }], usage: { total_tokens: 15 } })
    const env = { AI_PROVIDER: 'groq' }
    const withIds = (async () => new Response(body({ id: 'chatcmpl-9', model: 'openai/gpt-oss-120b' }), { headers: { 'x-request-id': 'req_groq_1' } })) as unknown as typeof fetch
    expect((await openaiCompatibleFromEnv(withIds, env, 'k', 'openai/gpt-oss-120b')!.complete(REQUEST as never, options)).evidence)
      .toEqual({ requestId: 'req_groq_1', responseId: 'chatcmpl-9', responseModel: 'openai/gpt-oss-120b' })
    const bare = (async () => new Response(body({}))) as unknown as typeof fetch
    expect(await openaiCompatibleFromEnv(bare, env, 'k', 'm')!.complete(REQUEST as never, options)).not.toHaveProperty('evidence')
  })
  it('keeps identifiers only: no markup, spaces, oversized values or the key itself', () => {
    expect(cleanEvidence({ requestId: 'req_1', responseId: '<script>x</script>', responseModel: 'a b' })).toEqual({ requestId: 'req_1' })
    expect(cleanEvidence({ requestId: 'x'.repeat(121) })).toEqual({})
    expect(cleanEvidence({ requestId: 'gsk_secretsecret', responseId: 'ok_1' }, 'gsk_secretsecret')).toEqual({ responseId: 'ok_1' })
    expect(cleanEvidence(undefined)).toEqual({})
  })
  it('the gateway reports the address kind, the simulation flag and the cleaned evidence', async () => {
    const env = { AI_ENABLED: 'true', AI_PROVIDER: 'groq', AI_API_KEY: 'test-not-a-key', AI_MODEL: 'openai/gpt-oss-120b' }
    const provider: Provider = { complete: async () => ({ output: GOOD, tokens: 10, evidence: { requestId: 'req_9', responseModel: 'openai/gpt-oss-120b', responseId: 'bad id' } }) }
    const deps: Deps = {
      config: readConfig(env), provider, authenticate: async () => 'u', hasConsent: async () => true, reserve: async () => 'ok', recordTokens: async () => {},
      allowedOrigin: 'http://localhost:5173', sleep: async () => {},
    }
    const res = await handle(new Request('http://x/coach', { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify(REQUEST) }), deps)
    const { meta } = await res.json()
    expect(meta).toEqual({ provider: 'groq', model: 'openai/gpt-oss-120b', ms: expect.any(Number), endpoint: 'official', simulated: false, host: 'api.groq.com', evidence: { requestId: 'req_9', responseModel: 'openai/gpt-oss-120b' } })
    expect(JSON.stringify(meta)).not.toContain('test-not-a-key')
  })
})

describe('duplicate protection', () => {
  function gateway() {
    const seen = new Set<string>()
    let calls = 0
    const deps: Deps = {
      config: readConfig({ AI_ENABLED: 'true', AI_SIMULATED: 'true', AI_PROVIDER: 'mock', AI_API_KEY: 'test-not-a-key', AI_MODEL: 'mock-model' }),
      provider: { complete: async () => { calls++; return { output: GOOD, tokens: 1 } } },
      authenticate: async () => 'user-a', hasConsent: async () => true, reserve: async () => 'ok', recordTokens: async () => {},
      beginRequest: async (u, id) => { const k = `${u}:${id}`; if (seen.has(k)) return 'duplicate'; seen.add(k); return 'new' },
      allowedOrigin: 'http://localhost:5173', sleep: async () => {},
    }
    const ask = async (requestId: string) => (await handle(new Request('http://x/coach', { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ ...REQUEST, requestId }) }), deps)).status
    return { ask, calls: () => calls }
  }
  it('the same wording asked again is a new question; the same request id is not', async () => {
    const g = gateway()
    expect(await g.ask('11111111-1111-4111-8111-111111111111')).toBe(200)
    expect(await g.ask('22222222-2222-4222-8222-222222222222')).toBe(200)
    expect(g.calls()).toBe(2)
    expect(await g.ask('22222222-2222-4222-8222-222222222222')).toBe(409)
    expect(g.calls()).toBe(2)
  })
  it('the app gives every question its own request id, even with identical wording', async () => {
    const invoke = vi.fn(async () => ({ data: { ...GOOD }, error: null }))
    vi.doMock('../src/services/supabase', () => ({ supabase: { functions: { invoke }, rpc: vi.fn() } }))
    vi.resetModules()
    const { gatewayProvider } = await import('../src/services/aiGateway')
    for (let i = 0; i < 2; i++) await gatewayProvider.complete(REQUEST as never, new AbortController().signal)
    const ids = invoke.mock.calls.map((c) => (c as unknown as [string, { body: { requestId: string; question: string } }])[1].body)
    expect(ids[0].question).toBe(ids[1].question)
    expect(ids[0].requestId).toMatch(/^[0-9a-f-]{36}$/)
    expect(ids[0].requestId).not.toBe(ids[1].requestId)
    vi.doUnmock('../src/services/supabase')
  })
})
