/**
 * Explains "invalid peer certificate: UnknownIssuer" without spending anything: TLS handshakes and
 * unauthenticated requests only (no key, no model call). Verification is never disabled.
 *
 *   deno run --allow-net --allow-env scripts/diagnostics/tls-check.ts
 *
 * Run it once as is, and once with DENO_CERT=<path to your network's approved CA bundle> if the first
 * run reports UnknownIssuer. Behind a TLS-inspecting proxy (some corporate networks, some sandboxes),
 * Deno only trusts the proxy after it is given that CA; the Supabase Edge Runtime needs the same.
 */
declare const Deno: any
const targets = [
  ['npm registry (SDK download at function start)', 'https://registry.npmjs.org/@anthropic-ai%2fsdk/1.23.0'],
  ['Anthropic API host (no key sent)', 'https://api.anthropic.com/'],
]
const env = (k: string) => Deno.env.get(k)
console.log(`Deno ${Deno.version.deno} · DENO_CERT ${env('DENO_CERT') ? 'set' : 'not set'} · DENO_TLS_CA_STORE ${env('DENO_TLS_CA_STORE') ?? 'default'} · proxy ${env('HTTPS_PROXY') || env('https_proxy') ? 'set' : 'not set'}`)
let unknownIssuer = false
for (const [name, url] of targets) {
  try {
    const res = await fetch(url, { method: 'GET', redirect: 'manual' })
    await res.body?.cancel()
    console.log(`OK    ${name}: TLS verified, HTTP ${res.status}`)
  } catch (e) {
    const why = String((e as { cause?: unknown })?.cause ?? e)
    if (/UnknownIssuer/i.test(why)) unknownIssuer = true
    console.log(`FAIL  ${name}: ${why.slice(0, 200)}`)
  }
}
if (unknownIssuer) {
  console.log(`
UnknownIssuer means a certificate was signed by an authority Deno does not trust, which is typical
of a TLS-inspecting proxy. It is an environment issue, not an app defect. Do not disable verification.
Fix: obtain the proxy's CA bundle from whoever runs the network, then
  - Deno CLI: set DENO_CERT=<bundle path> (or DENO_TLS_CA_STORE=system after installing it in the OS store)
  - Supabase local Edge Runtime: see docs/sprint-03/AI-INTEGRATION-REPORT.md, "Certificate trust".
A hosted Supabase project on the public internet does not need this.`)
  Deno.exit(2)
}
