import net from 'node:net'

// Mirrored from supabase/config.toml and checked against it in integration-lib.test.ts.
export const STACK_PORTS = {
  'Database shadow': 54420,
  'Supabase API': 54421,
  Database: 54422,
  'Mailpit inbox': 54424,
  SMTP: 54425,
  POP3: 54426,
}
export const APP_PORT = 4173
export const STUB_PORT = 54430

// Docker and the provider stub publish on all IPv4 interfaces. Only Vite is loopback-only.
// Windows lets a wildcard bind succeed while another socket holds 127.0.0.1 on the same port,
// so stack ports are probed on both addresses.
const probe = (port, host) => new Promise((resolve) => {
  const server = net.createServer()
  server.once('error', (error) => resolve(error.code ?? 'error'))
  server.listen(port, host, () => server.close(() => resolve(null)))
})

export async function checkHostPort(service, port) {
  for (const host of port === APP_PORT ? ['127.0.0.1'] : ['0.0.0.0', '127.0.0.1']) {
    const code = await probe(port, host)
    if (code) return `${service} cannot bind host port ${port}/tcp on ${host} (${code}).`
  }
  return null
}

// A port can be taken after the probes close. Inspect the full CLI output, but
// only include known service names and ports in the workflow summary.
export function startupPortConflict(output) {
  for (const line of output.split('\n')) {
    if (!/address already in use|port is already allocated|failed to bind host port|EADDRINUSE/i.test(line)) continue
    for (const [service, port] of Object.entries(STACK_PORTS)) {
      if (new RegExp(`\\b${port}\\b`).test(line)) return `${service} could not bind host port ${port}/tcp during Supabase startup.`
    }
  }
}
