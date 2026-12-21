/**
 * Optional adapter for providers that speak the OpenAI Chat Completions format with JSON-schema structured output:
 * Groq, Gemini (its OpenAI-compatible endpoint), OpenRouter and a local Ollama. The Anthropic adapter stays the default.
 * It uses the same system prompt, user message and output schema as anthropic.ts, so the gateway validates every answer
 * the same way. No SDK: `fetch` is passed in, which keeps the file dependency-free and testable.
 */
import { ProviderError, type Provider } from './gateway.ts'
import { OUTPUT_SCHEMA, SYSTEM_PROMPT, userMessage } from './anthropic.ts'

/** AI_PROVIDER values this adapter serves, with their documented base URLs. AI_BASE_URL overrides them. */
export const OPENAI_COMPATIBLE: Record<string, string> = {
  groq: 'https://api.groq.com/openai/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  openrouter: 'https://openrouter.ai/api/v1',
  // The Edge Functions run in Docker; this name reaches Ollama on the host machine (Docker Desktop).
  ollama: 'http://host.docker.internal:11434/v1',
  // Any other compatible service: AI_BASE_URL is required.
  'openai-compatible': '',
}

export interface OpenAICompatibleOptions {
  baseUrl: string
  apiKey: string
  model: string
  /** constrained decoding where the provider supports it (Groq gpt-oss models); default true */
  strict?: boolean
  /** passed as reasoning_effort when set (for example "low" on gpt-oss or Gemini) */
  reasoningEffort?: string
  /**
   * The output-limit field. Groq's official SDK marks `max_tokens` deprecated in favour of
   * `max_completion_tokens`; the other services here document `max_tokens`.
   */
  tokenField?: 'max_tokens' | 'max_completion_tokens'
}

/** Temporary technical failures. Anything else (bad request, bad key, unsupported schema) is never retried. */
const TRANSIENT = new Set([408, 429, 500, 502, 503, 504])

/**
 * The key may only travel over HTTPS. Plain HTTP is allowed solely for a model on this machine (Ollama).
 * Returns the normalised base URL, or null when it is missing or unsafe.
 */
export function safeBaseUrl(raw: string | undefined): string | null {
  if (!raw) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  const local = ['localhost', '127.0.0.1', '[::1]', 'host.docker.internal'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null
  if (url.username || url.password || url.search || url.hash) return null
  return url.href.replace(/\/+$/, '')
}

interface Completion {
  choices?: { finish_reason?: string | null; message?: { content?: string | null; refusal?: string | null } }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
}

export function openaiCompatibleProvider(fetchFn: typeof fetch, options: OpenAICompatibleOptions): Provider {
  const endpoint = `${options.baseUrl}/chat/completions`
  return {
    async complete(request, { maxOutputTokens, signal }) {
      const body: Record<string, unknown> = {
        model: options.model,
        [options.tokenField ?? 'max_tokens']: maxOutputTokens,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userMessage(request) },
        ],
        response_format: { type: 'json_schema', json_schema: { name: 'coach_reply', strict: options.strict !== false, schema: OUTPUT_SCHEMA } },
        ...(options.reasoningEffort && { reasoning_effort: options.reasoningEffort }),
      }
      let response: Response
      try {
        response = await fetchFn(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${options.apiKey}` },
          body: JSON.stringify(body),
          signal,
        })
      } catch {
        // No response at all: the connection failed. A deliberate cancellation is not retried.
        throw new ProviderError('provider request failed (network)', !signal.aborted)
      }
      if (!response.ok) {
        await response.body?.cancel()
        throw new ProviderError(`provider request failed (${response.status})`, TRANSIENT.has(response.status))
      }
      let data: Completion
      try {
        data = (await response.json()) as Completion
      } catch {
        return { output: null, tokens: 0 }
      }
      const u = data.usage ?? {}
      const tokens = u.total_tokens ?? (u.prompt_tokens ?? 0) + (u.completion_tokens ?? 0)
      const choice = data.choices?.[0]
      // A refusal is final: reported as such, never rephrased, retried or sent elsewhere.
      if (choice?.message?.refusal || choice?.finish_reason === 'content_filter') return { output: null, tokens, refused: true }
      // A cut-off answer is invalid output, with its cost.
      if (choice?.finish_reason !== 'stop') return { output: null, tokens }
      try {
        return { output: JSON.parse(choice.message?.content ?? ''), tokens }
      } catch {
        return { output: null, tokens }
      }
    },
  }
}

/** Builds the adapter from the function's environment, or null if the provider name or base URL is unusable. */
export function openaiCompatibleFromEnv(fetchFn: typeof fetch, env: Record<string, string | undefined>, apiKey: string, model: string): Provider | null {
  const name = env.AI_PROVIDER ?? ''
  if (!(name in OPENAI_COMPATIBLE)) return null
  const baseUrl = safeBaseUrl(env.AI_BASE_URL || OPENAI_COMPATIBLE[name])
  if (!baseUrl) return null
  return openaiCompatibleProvider(fetchFn, {
    baseUrl, apiKey, model, strict: env.AI_STRICT_SCHEMA !== 'false', reasoningEffort: env.AI_REASONING_EFFORT || undefined,
    tokenField: name === 'groq' ? 'max_completion_tokens' : 'max_tokens',
  })
}
