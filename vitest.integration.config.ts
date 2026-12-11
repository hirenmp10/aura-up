import { defineConfig } from 'vitest/config'

// Real-stack integration suites. Run through `npm run integration`, which starts Supabase and sets the IT_* variables.
// The stand-in tests in tests/ stay a separate suite (vitest.config.ts) and never need Docker or a browser.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['integration/**/*.itest.mjs'],
    // Steps depend on the ones before them: one at a time, in order, stopping at the first failure.
    fileParallelism: false,
    sequence: { concurrent: false },
    bail: 1,
    testTimeout: 120_000,
    hookTimeout: 120_000,
    reporters: ['verbose'],
  },
})
