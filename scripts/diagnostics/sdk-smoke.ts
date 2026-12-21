/**
 * Deno smoke test of the real provider path, with no paid call and no real key:
 * official Anthropic SDK (pinned) → adapter → gateway, against a local stand-in for the Messages endpoint.
 * It proves the SDK loads, the request carries the model, budget and structured-output schema, and the
 * gateway validates the answer. It does NOT prove the hosted API accepts the schema; that needs the
 * authorised live check in docs/sprint-03/AI-INTEGRATION-REPORT.md.
 *
 *   NO_PROXY=127.0.0.1,localhost deno run --allow-net=127.0.0.1 --allow-env --allow-read scripts/diagnostics/sdk-smoke.ts
 */
// deno-lint-ignore-file
import Anthropic from 'npm:@anthropic-ai/sdk@1.23.0'
import { anthropicProvider } from '../../supabase/functions/_shared/anthropic.ts'
import { handle, readConfig, type Deps } from '../../supabase/functions/_shared/gateway.ts'

declare const Deno: any
const seen: { body?: any; headers?: Record<string, string> } = {}
const reply = {
  text: 'Home today: a short full-body session with your tube.',
  followUps: ['Want it shorter?'],
  // Structured outputs fill optional fields with null; the protocol treats null as absent.
  actions: [{ type: 'custom_workout', focus: 'full', minutes: 20, venue: 'home', modes: ['calisthenics', 'tube'], pounds: 15, easier: null }],
}
const server = Deno.serve({ hostname: '127.0.0.1', port: 0, onListen() {} }, async (req: Request) => {
  if (req.method !== 'POST' || !new URL(req.url).pathname.endsWith('/v1/messages')) return new Response('not found', { status: 404 })
  seen.body = await req.json()
  seen.headers = { version: req.headers.get('anthropic-version') ?? '', key: req.headers.get('x-api-key') || req.headers.get('authorization') ? 'present' : 'missing', names: [...req.headers.keys()].join(',') }
  return Response.json({ id: 'msg_local', type: 'message', role: 'assistant', model: seen.body.model, stop_reason: 'end_turn', stop_sequence: null,
    content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 10, output_tokens: 20 } })
})
const baseURL = `http://127.0.0.1:${server.addr.port}`
// A local stand-in, so it is declared as one: the gateway then reports every answer as simulated.
const config = readConfig({ AI_ENABLED: 'true', AI_SIMULATED: 'true', AI_PROVIDER: 'anthropic', AI_API_KEY: 'local-dummy-not-a-key', AI_MODEL: 'stub-model', ANTHROPIC_BASE_URL: baseURL })!
const deps: Deps = {
  config, provider: anthropicProvider(new Anthropic({ apiKey: config.apiKey, baseURL: config.endpoint.url }) as never, config.model), allowedOrigin: 'http://localhost:5173',
  authenticate: async () => 'user-1', hasConsent: async () => true, reserve: async () => 'ok', recordTokens: async () => {},
}
const post = (body: unknown) => handle(new Request('http://local/coach', { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify(body) }), deps)
const checks: [string, boolean][] = []
try {
  const res = await post({ version: 1, question: "I don't have access to the gym today", history: [],
    context: { request: { venue: 'home', scope: 'today' }, draft: ['Home session for today only.'] } })
  const body = await res.json()
  const schema = seen.body?.output_config?.format?.schema
  checks.push(
    ['HTTP 200 from gateway', res.status === 200],
    ['request names the configured model', seen.body?.model === 'stub-model'],
    ['reply is reported as a declared simulation', body.meta?.simulated === true && body.meta?.endpoint === 'simulated'],
    ['reply carries the stand-in message id as evidence', body.meta?.evidence?.responseId === 'msg_local'],
    ['request has a token budget', Number.isInteger(seen.body?.max_tokens) && seen.body.max_tokens > 0],
    ['structured-output JSON schema sent', seen.body?.output_config?.format?.type === 'json_schema' && !!schema],
    ['schema lists custom_workout', JSON.stringify(schema).includes('"custom_workout"')],
    ['context.request/draft reach the model input', JSON.stringify(seen.body?.messages).includes('Home session for today only.')],
    ['SDK sent an API version header', !!seen.headers?.version],
    ['API key sent as header (dummy)', seen.headers?.key === 'present'],
    ['validated action returned, nulls dropped', JSON.stringify(body.actions) === JSON.stringify([{ type: 'custom_workout', focus: 'full', minutes: 20, venue: 'home', modes: ['calisthenics', 'tube'], pounds: 15 }])],
    ['meta names provider and model', body.meta?.provider === 'anthropic' && body.meta?.model === 'stub-model'],
  )
  reply.actions = [{ type: 'set_days', days: 9 } as never]
  const bad = await post({ version: 1, question: 'make it nine days', history: [], context: {} })
  checks.push(['out-of-range action rejected (502 invalid_response)', bad.status === 502 && (await bad.json()).error === 'invalid_response'])
} finally {
  await server.shutdown()
}
for (const [name, ok] of checks) console.log(ok ? 'PASS' : 'FAIL', name)
console.log(`SDK 1.23.0 · API version header ${seen.headers?.version ?? '?'} · headers sent: ${seen.headers?.names}`)
if (checks.some(([, ok]) => !ok)) Deno.exit(1)
