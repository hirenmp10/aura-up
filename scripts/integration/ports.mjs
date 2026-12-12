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
export function checkHostPort(service, port) {
  const host = port === APP_PORT ? '127.0.0.1' : '0.0.0.0'
  return new Promise((resolve) => {
    const probe = net.createServer()
    probe.once('error', (error) => resolve(`${service} cannot bind host port ${port}/tcp on ${host} (${error.code}).`))
    probe.listen(port, host, () => probe.close(() => resolve(null)))
  })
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
