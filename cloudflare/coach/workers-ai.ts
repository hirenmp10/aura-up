/**
 * Provider for Cloudflare Workers AI through the AI binding: no API key exists, so there is none to leak.
 * Same system prompt, user message and answer schema as every other provider, so the gateway validates answers the
 * same way. Structured output uses Workers AI's JSON Mode (response_format json_schema), documented for
 * @cf/meta/llama-3.3-70b-instruct-fp8-fast and the Llama 3.1/3 8B models; it can fail with "JSON Mode couldn't be
 * met", which is treated as an unusable answer (the app then answers offline).
 */
import { ProviderError, type Provider } from '../../supabase/functions/_shared/gateway.ts'
import { OUTPUT_SCHEMA, SYSTEM_PROMPT, userMessage } from '../../supabase/functions/_shared/anthropic.ts'
import type { Ai } from './types.ts'

export const DEFAULT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
/** Models whose JSON Mode support Cloudflare documents (developers.cloudflare.com/workers-ai/features/json-mode). */
export const JSON_MODE_MODELS = ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/meta/llama-3.1-8b-instruct', '@cf/meta/llama-3-8b-instruct']

/** Errors worth one retry: capacity or a passing upstream problem. The daily free allowance running out is final. */
const TRANSIENT = /capacity|temporar|overload|timed? ?out|\b3040\b|\b3007\b/i

interface Output { response?: unknown; usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } }

/** AI Gateway ids: letters, digits and dashes. "default" is created automatically on first use (free, logging on). */
const GATEWAY_ID = /^[a-z0-9][a-z0-9-]{0,63}$/

/**
 * With a gateway id, the call goes through Cloudflare AI Gateway, which logs it and returns the log's id in the
 * cf-aig-log-id response header. That id is the provider-side evidence: the owner can find the same entry, with
 * its model and token counts, in the dashboard or through the AI Gateway logs API. Without one, there is none.
 */
export function workersAiProvider(ai: Ai, model: string, gatewayId?: string): Provider {
  const gateway = gatewayId && GATEWAY_ID.test(gatewayId) ? gatewayId : null
  return {
    async complete(request, { maxOutputTokens, signal }) {
      const user = userMessage(request)
      const inputs = {
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: user }],
        max_tokens: maxOutputTokens,
        response_format: { type: 'json_schema', json_schema: OUTPUT_SCHEMA },
      }
      let out: Output
      let logId: string | null = null
      try {
        // The gateway's deadline and Stop end the wait; the signal is also passed on to the binding.
        const run = gateway
          ? ai.run(model, inputs, { gateway: { id: gateway, skipCache: true }, returnRawResponse: true, signal }).then(async (raw) => {
              const response = raw as Response
              logId = response.headers?.get('cf-aig-log-id') ?? response.headers?.get('cf-aig-request-id') ?? null
              const body = await response.json().catch(() => null) as { result?: unknown; errors?: { message?: string; code?: number }[] } | null
              if (!response.ok) throw new Error(`${body?.errors?.[0]?.message ?? 'error'} ${body?.errors?.[0]?.code ?? response.status}`)
              // The REST-style envelope { result, success } or the model output itself.
              return body && typeof body === 'object' && 'result' in body ? body.result : body
            })
          : ai.run(model, inputs)
        out = (await Promise.race([
          run,
          new Promise<never>((_, reject) => {
            if (signal.aborted) reject(new Error('aborted'))
            signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
          }),
        ])) as Output
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        if (/JSON Mode couldn.t be met/i.test(message)) return { output: null, tokens: 0 }
        if (signal.aborted) throw new ProviderError('provider request aborted', false)
        // Only a short, content-free description goes into the gateway's log.
        throw new ProviderError(`workers-ai request failed (${message.match(/\b\d{4}\b/)?.[0] ?? 'error'})`, TRANSIENT.test(message))
      }
      const u = out?.usage ?? {}
      const text = typeof out?.response === 'string' ? out.response : JSON.stringify(out?.response ?? '')
      // Budget accounting only: when the model reports no usage, about 4 characters per token is assumed.
      const tokens = u.total_tokens ?? ((u.prompt_tokens ?? 0) + (u.completion_tokens ?? 0) || Math.ceil((SYSTEM_PROMPT.length + user.length + text.length) / 4))
      // Only the AI Gateway log id counts as evidence. Workers AI reports no model name, so none is claimed.
      const evidence = typeof logId === 'string' && /^[A-Za-z0-9-]{8,80}$/.test(logId) ? { evidence: { requestId: logId } } : {}
      if (out?.response && typeof out.response === 'object') return { output: out.response, tokens, ...evidence }
      try {
        return { output: JSON.parse(text), tokens, ...evidence }
      } catch {
        return { output: null, tokens, ...evidence }
      }
    },
  }
}
