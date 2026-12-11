/**
 * MediaPipe's web library posts usage statistics to Google. This app promises that
 * camera mode stays on the device, so requests to that host are refused before
 * they leave. The library stops trying after the first refusal.
 */
const BLOCKED_HOSTS = ['odml.pa.googleapis.com']

export function isBlocked(url: string) {
  try {
    return BLOCKED_HOSTS.includes(new URL(url, 'http://localhost').hostname)
  } catch {
    return false
  }
}

let installed = false

export function blockTelemetry(scope: { fetch: typeof fetch } = globalThis) {
  if (installed && scope === globalThis) return
  if (scope === globalThis) installed = true
  const original = scope.fetch.bind(scope)
  scope.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    return isBlocked(url) ? Promise.resolve(new Response(null, { status: 403 })) : original(input, init)
  }) as typeof fetch
}
