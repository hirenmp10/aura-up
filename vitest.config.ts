import { createRequire } from 'node:module'
import { defineConfig } from 'vitest/config'

// The D1 stand-in in tests/cloudflare-gateway.test.ts uses node:sqlite, which Node 22 before 22.13 (CI pins 22.12)
// only loads with --experimental-sqlite. Ask for the flag only where it is needed; newer Node needs nothing.
const sqliteFlag = (() => {
  try { createRequire(import.meta.url)('node:sqlite'); return [] } catch { return ['--experimental-sqlite'] }
})()

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    execArgv: sqliteFlag,
    // Tests always run unconfigured, whatever is in .env.local
    env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
  },
})
