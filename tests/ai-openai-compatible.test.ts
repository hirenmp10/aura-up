/** The optional OpenAI-compatible adapter, with a fake fetch only. No real AI service is ever called. */
import { describe, expect, it } from 'vitest'
import { OUTPUT_SCHEMA, SYSTEM_PROMPT } from '../supabase/functions/_shared/anthropic'
import { handle, readConfig, type Deps } from '../supabase/functions/_shared/gateway'
import { OPENAI_COMPATIBLE, openaiCompatibleFromEnv, openaiCompatibleProvider, safeBaseUrl } from '../supabase/functions/_shared/openai-compatible'

const GOOD = { text: 'Keep going.', actions: [], followUps: [] }
const request = { question: 'How am I doing?', history: [], context: {} }
const options = { maxOutputTokens: 1000, signal: new AbortController().signal }
const completion = (finish: string | null, content: string, extra: Record<string, unknown> = {}) => ({
  choices: [{ finish_reason: finish, message: { content, ...extra } }],
  usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
})
function fakeFetch(reply: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit; body: any }[] = []
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init, body: JSON.parse(String(init.body)) })
    return reply(url, init)
  }) as unknown as typeof fetch
  return { fn, calls }
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const provider = (f: typeof fetch, extra = {}) => openaiCompatibleProvider(f, { baseUrl: 'https://api.example.test/v1', apiKey: 'test-not-a-key', model: 'm', ...extra })

describe('OpenAI-compatible adapter', () => {
  it('sends the shared prompt and output schema as a strict JSON schema, with the key only in the header', async () => {
    const { fn, calls } = fakeFetch(() => json(200, completion('stop', JSON.stringify(GOOD))))
    expect(await provider(fn).complete(request, options)).toEqual({ output: GOOD, tokens: 15 })
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://api.example.test/v1/chat/completions')
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer test-not-a-key')
    expect(calls[0].body).toMatchObject({
      model: 'm', max_tokens: 1000,
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user' }],
      response_format: { type: 'json_schema', json_schema: { name: 'coach_reply', strict: true, schema: OUTPUT_SCHEMA } },
    })
    expect(JSON.stringify(calls[0].body)).not.toContain('test-not-a-key')
    expect(calls[0].body).not.toHaveProperty('reasoning_effort')
  })

  it('can relax strict mode and set reasoning effort', async () => {
    const { fn, calls } = fakeFetch(() => json(200, completion('stop', JSON.stringify(GOOD))))
    await provider(fn, { strict: false, reasoningEffort: 'low' }).complete(request, options)
    expect(calls[0].body.response_format.json_schema.strict).toBe(false)
    expect(calls[0].body.reasoning_effort).toBe('low')
  })

  it('reports refusals as final and treats cut-offs or bad JSON as unusable, with their cost', async () => {
    const cases: [unknown, object][] = [
      [completion('stop', '', { refusal: 'no' }), { output: null, tokens: 15, refused: true }],
      [completion('content_filter', ''), { output: null, tokens: 15, refused: true }],
      [completion('length', '{"te'), { output: null, tokens: 15 }],
      [completion('stop', 'not json'), { output: null, tokens: 15 }],
      [{ choices: [] }, { output: null, tokens: 0 }],
    ]
    for (const [body, expected] of cases) {
      const { fn } = fakeFetch(() => json(200, body))
      expect(await provider(fn).complete(request, options)).toEqual(expected)
    }
  })

  it('marks only temporary failures as retryable, and never retries a cancellation', async () => {
    for (const [status, retryable] of [[429, true], [503, true], [401, false], [400, false], [404, false]] as const) {
      const { fn } = fakeFetch(() => json(status, { error: { message: 'x' } }))
      await expect(provider(fn).complete(request, options)).rejects.toMatchObject({ retryable })
    }
    const down = (async () => { throw new TypeError('connection refused') }) as unknown as typeof fetch
    await expect(provider(down).complete(request, options)).rejects.toMatchObject({ retryable: true })
    const stopped = new AbortController(); stopped.abort()
    await expect(provider(down).complete(request, { ...options, signal: stopped.signal })).rejects.toMatchObject({ retryable: false })
  })

  it('only sends the key over HTTPS, except to a model on this machine', () => {
    expect(safeBaseUrl('https://api.groq.com/openai/v1/')).toBe('https://api.groq.com/openai/v1')
    expect(safeBaseUrl('http://localhost:11434/v1')).toBe('http://localhost:11434/v1')
    expect(safeBaseUrl('http://host.docker.internal:11434/v1')).toBe('http://host.docker.internal:11434/v1')
    for (const bad of ['http://api.example.com/v1', 'ftp://x', 'https://user:pass@x.test/v1', 'https://x.test/v1?key=1', 'not a url', '', undefined]) {
      expect(safeBaseUrl(bad), String(bad)).toBeNull()
    }
  })

  it('is chosen by AI_PROVIDER with documented URLs; a generic name needs AI_BASE_URL', async () => {
    const f = fakeFetch(() => json(200, {})).fn
    for (const name of ['groq', 'gemini', 'openrouter', 'ollama']) expect(openaiCompatibleFromEnv(f, { AI_PROVIDER: name }, 'k', 'm'), name).not.toBeNull()
    // Groq's official SDK: max_tokens is deprecated in favour of max_completion_tokens; gpt-oss takes low, medium or high effort.
    const sent: Record<string, unknown>[] = []
    const capture = (async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response(JSON.stringify(completion('stop', JSON.stringify(GOOD)))) }) as unknown as typeof fetch
    for (const name of ['groq', 'gemini']) await openaiCompatibleFromEnv(capture, { AI_PROVIDER: name, AI_REASONING_EFFORT: 'low' }, 'k', 'openai/gpt-oss-120b')!.complete(request, options)
    expect(sent[0]).toMatchObject({ max_completion_tokens: 1000, reasoning_effort: 'low' })
    expect(sent[0]).not.toHaveProperty('max_tokens')
    expect(sent[1]).toMatchObject({ max_tokens: 1000 })
    expect(openaiCompatibleFromEnv(f, { AI_PROVIDER: 'openai-compatible' }, 'k', 'm')).toBeNull()
    // A generic address must also be approved by name, so a typo or copied setting can't send the key elsewhere.
    expect(openaiCompatibleFromEnv(f, { AI_PROVIDER: 'openai-compatible', AI_BASE_URL: 'https://x.test/v1' }, 'k', 'm')).toBeNull()
    expect(openaiCompatibleFromEnv(f, { AI_PROVIDER: 'openai-compatible', AI_BASE_URL: 'https://x.test/v1', AI_ENDPOINT_APPROVED: 'x.test' }, 'k', 'm')).not.toBeNull()
    expect(openaiCompatibleFromEnv(f, { AI_PROVIDER: 'groq', AI_BASE_URL: 'http://evil.test/v1' }, 'k', 'm')).toBeNull()
    expect(openaiCompatibleFromEnv(f, { AI_PROVIDER: 'anthropic' }, 'k', 'm')).toBeNull()
    expect(Object.values(OPENAI_COMPATIBLE).filter(Boolean).every((u) => safeBaseUrl(u) === u)).toBe(true)
  })

  it('goes through the same gateway checks as the default provider', async () => {
    // An answer that breaks the protocol is rejected by the gateway, whichever provider produced it.
    const { fn } = fakeFetch(() => json(200, completion('stop', JSON.stringify({ text: 'x', followUps: [], actions: [{ type: 'delete_everything' }] }))))
    const env = { AI_ENABLED: 'true', AI_PROVIDER: 'groq', AI_API_KEY: 'test-not-a-key', AI_MODEL: 'openai/gpt-oss-120b' }
    const deps: Deps = {
      config: readConfig(env), provider: openaiCompatibleFromEnv(fn, env, env.AI_API_KEY, env.AI_MODEL),
      authenticate: async () => 'user-1', hasConsent: async () => true, reserve: async () => 'ok', recordTokens: async () => {},
      allowedOrigin: 'http://localhost:5173', sleep: async () => {},
    }
    const res = await handle(new Request('http://x/coach', { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ version: 1, ...request }) }), deps)
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'invalid_response' })
    const info = await handle(new Request('http://x/coach', { headers: { authorization: 'Bearer t' } }), deps)
    expect(await info.json()).toEqual({ configured: true, provider: 'groq', model: 'openai/gpt-oss-120b', endpoint: 'official', simulated: false })
  })
})
