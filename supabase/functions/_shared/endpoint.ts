/**
 * Where AI requests go, decided once from the function's environment and reported with every answer.
 * A provider's own documented address is "official". Anything else must be declared:
 * - AI_SIMULATED=true for a stand-in (local stub, tests). It can never point at an official address.
 * - a local Ollama on this machine is "local".
 * - any other address must be named exactly in AI_ENDPOINT_APPROVED, and is reported as "custom".
 * An undeclared address leaves the Coach offline: a typo or a copied setting can't send questions, keys or money
 * somewhere unexpected, and nothing falls back to another provider.
 */

export type EndpointKind = 'official' | 'simulated' | 'local' | 'custom'
export interface Endpoint { kind: EndpointKind; url: string; host: string }

/** Documented base URLs. Only these hosts count as official for their provider. */
export const PROVIDER_URLS: Record<string, string> = {
  anthropic: 'https://api.anthropic.com',
  groq: 'https://api.groq.com/openai/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  openrouter: 'https://openrouter.ai/api/v1',
  // The Edge Functions run in Docker; this name reaches Ollama on the host machine (Docker Desktop).
  ollama: 'http://host.docker.internal:11434/v1',
  // Any other compatible service: AI_BASE_URL and AI_ENDPOINT_APPROVED are required.
  'openai-compatible': '',
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]', 'host.docker.internal']
const isLocal = (host: string) => LOCAL_HOSTS.includes(host)
/** Docker network gateways and other private addresses: allowed over plain HTTP for a declared simulation only. */
const isPrivate = (host: string) => /^(10\.\d+|172\.(1[6-9]|2\d|3[01])|192\.168)\.\d+\.\d+$/.test(host)

/**
 * The key may only travel over HTTPS. Plain HTTP is allowed solely for this machine (or, when `simulated`, a private
 * network address such as a Docker gateway). No credentials, query or fragment in the URL.
 * Returns the normalised base URL, or null when it is missing or unsafe.
 */
export function safeBaseUrl(raw: string | undefined, simulated = false): string | null {
  if (!raw) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  const plainOk = isLocal(url.hostname) || (simulated && isPrivate(url.hostname))
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && plainOk)) return null
  if (url.username || url.password || url.search || url.hash) return null
  return url.href.replace(/\/+$/, '')
}

/** Why the endpoint was refused, or '' when it is acceptable. For the operator log; never contains the key. */
export function endpointProblem(env: Record<string, string | undefined>): string {
  return resolve(env).problem
}

export function resolveEndpoint(env: Record<string, string | undefined>): Endpoint | null {
  return resolve(env).endpoint
}

function resolve(env: Record<string, string | undefined>): { endpoint: Endpoint | null; problem: string } {
  const provider = env.AI_PROVIDER ?? ''
  const simulated = env.AI_SIMULATED === 'true'
  const known = provider in PROVIDER_URLS
  const override = env.AI_BASE_URL || (provider === 'anthropic' ? env.ANTHROPIC_BASE_URL : '') || ''
  if (!known) {
    // Test doubles may use any name, but only as a declared simulation.
    if (!simulated) return { endpoint: null, problem: 'unknown_provider' }
    const url = override ? safeBaseUrl(override, true) : ''
    if (url === null) return { endpoint: null, problem: 'unsafe_url' }
    return { endpoint: { kind: 'simulated', url, host: url ? new URL(url).hostname : '' }, problem: '' }
  }
  const url = safeBaseUrl(override || PROVIDER_URLS[provider], simulated)
  if (!url) return { endpoint: null, problem: override ? 'unsafe_url' : 'missing_url' }
  const host = new URL(url).hostname
  const officialHost = PROVIDER_URLS[provider] ? new URL(PROVIDER_URLS[provider]).hostname : ''
  const official = host === officialHost && url.startsWith('https://')
  if (simulated) {
    // A "simulation" that reaches the real provider would be billed while reported as fake.
    if (official) return { endpoint: null, problem: 'simulated_official_endpoint' }
    return { endpoint: { kind: 'simulated', url, host }, problem: '' }
  }
  if (official) return { endpoint: { kind: 'official', url, host }, problem: '' }
  if (provider === 'ollama' && isLocal(host)) return { endpoint: { kind: 'local', url, host }, problem: '' }
  if (env.AI_ENDPOINT_APPROVED && env.AI_ENDPOINT_APPROVED === host) return { endpoint: { kind: 'custom', url, host }, problem: '' }
  return { endpoint: null, problem: 'endpoint_not_approved' }
}
