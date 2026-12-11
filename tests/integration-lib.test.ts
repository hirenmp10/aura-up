import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bare, checkMigrationList, connection, createRedactor, extractLink, MIGRATION_VERSIONS, parseEnv, summary, syntheticEmail, syntheticPassword } from '../scripts/integration/lib.mjs'
import { validateNewPassword } from '../src/auth/validation'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

describe('real-stack integration check: helpers (the stack itself is not needed here)', () => {
  it('reads connection details from `supabase status -o env`, preferring JWT keys', () => {
    const env = parseEnv('API_URL="http://127.0.0.1:54421"\nANON_KEY="a.b.c"\nPUBLISHABLE_KEY="sb_publishable_x"\nSERVICE_ROLE_KEY="s.s.s"\nINBUCKET_URL="http://127.0.0.1:54424"\nnoise line\n')
    expect(connection(env, 'http://fallback')).toEqual({ api: 'http://127.0.0.1:54421', anon: 'a.b.c', service: 's.s.s', mail: 'http://127.0.0.1:54424' })
    expect(connection({ API_URL: 'http://x:1/', PUBLISHABLE_KEY: 'p', SECRET_KEY: 's' }, 'http://m:2').mail).toBe('http://m:2')
  })

  it('names exactly what the stack did not report', () => {
    expect(() => connection({ API_URL: 'http://x:1' }, undefined)).toThrow(/ANON_KEY or PUBLISHABLE_KEY, SERVICE_ROLE_KEY or SECRET_KEY, mail inbox URL/)
  })

  it('expects every migration file, in order, and spots one that is not applied', () => {
    const files = readdirSync(new URL('../supabase/migrations/', import.meta.url)).sort().map((f) => f.slice(0, 14))
    expect(MIGRATION_VERSIONS).toEqual(files)
    const listing = `${MIGRATION_VERSIONS.join('\n')}\n`
    expect(() => checkMigrationList(listing)).not.toThrow()
    expect(() => checkMigrationList(listing.replace('20261211000010', ''))).toThrow(/20261211000010/)
  })

  it('finds the action link in an email, including html-escaped ones', () => {
    expect(extractLink('Confirm: http://127.0.0.1:54421/auth/v1/verify?token=pkce_1&type=signup&redirect_to=http://127.0.0.1:4173/ thanks', '/auth/v1/verify'))
      .toBe('http://127.0.0.1:54421/auth/v1/verify?token=pkce_1&type=signup&redirect_to=http://127.0.0.1:4173/')
    expect(extractLink('<a href="http://h:1/auth/v1/verify?token=t&amp;type=recovery">x</a>', '/auth/v1/verify')).toBe('http://h:1/auth/v1/verify?token=t&type=recovery')
    expect(extractLink('no link here', '/auth/v1/verify')).toBeNull()
  })

  it('keeps passwords, keys, tokens and email links out of any text', () => {
    const redact = createRedactor()
    const password = syntheticPassword()
    redact.add(password, 'service-key-value-123')
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl'
    const text = [
      `fill("${password}")`, `key service-key-value-123`, `Authorization: Bearer ${jwt}`, `sb_secret_abcDEF123`,
      'goto http://127.0.0.1:54421/auth/v1/verify?token=pkce_abc&type=signup&redirect_to=http://127.0.0.1:4173/',
      'http://127.0.0.1:4173/?code=abc123', 'password=hunter22222', 'apikey: abcdefghijklmnop',
    ].join('\n')
    const clean = redact(text)
    for (const secret of [password, 'service-key-value-123', jwt, 'sb_secret_abcDEF123', 'pkce_abc', 'code=abc123', 'hunter22222', 'abcdefghijklmnop']) expect(clean).not.toContain(secret)
    expect(clean).toContain('/auth/v1/verify')
    expect(bare('http://127.0.0.1:4173/auth/reset?code=abc#access_token=x')).toBe('http://127.0.0.1:4173/auth/reset')
  })

  it('makes random passwords the app accepts, and unique synthetic emails', () => {
    const a = syntheticPassword()
    expect(a).not.toBe(syntheticPassword())
    expect(validateNewPassword(a)).toBe('')
    expect(syntheticEmail('1f', 'a')).toBe('it-a-1f@example.test')
  })

  it('summarises stages, including the skipped ones', () => {
    expect(summary([{ name: 'one', status: 'ok', seconds: 1.5 }, { name: 'two', status: 'failed', seconds: 2 }, { name: 'three', status: 'skipped' }])).toContain('| three | SKIPPED |  |')
  })
})

describe('real-stack integration check: configuration', () => {
  const workflow = read('.github/workflows/integration.yml')
  const pkg = JSON.parse(read('package.json'))

  it('is manual only and needs no secrets or hosted credentials', () => {
    expect(workflow).toMatch(/^on:\n  workflow_dispatch:\n/m)
    expect(workflow).not.toMatch(/\bpush:|pull_request|schedule:/)
    expect(workflow).not.toMatch(/\$\{\{\s*(secrets|vars)\./)
    expect(workflow).toContain('name: Integration (real Supabase stack)')
    expect(workflow).toContain('npm run integration')
  })

  it('pins the Supabase CLI, Playwright and Node, and the script knows the pinned CLI', () => {
    expect(pkg.devDependencies.supabase).toMatch(/^\d+\.\d+\.\d+$/)
    expect(pkg.devDependencies.playwright).toMatch(/^\d+\.\d+\.\d+$/)
    expect(workflow).toMatch(/node-version: \d+\.\d+\.\d+/)
    expect(read('scripts/integration/run.mjs')).toContain(`PINNED_CLI = '${pkg.devDependencies.supabase}'`)
    expect(pkg.scripts.integration).toBe('node scripts/integration/run.mjs')
  })

  it('uses ports that leave the app on 5173 alone, and only the project\'s own stack', () => {
    const config = read('supabase/config.toml')
    const ports = [...config.matchAll(/^(?:port|shadow_port) = (\d+)/gm)].map((m) => Number(m[1]))
    expect(ports.length).toBeGreaterThan(2)
    expect(ports).not.toContain(5173)
    expect(config).toContain('http://127.0.0.1:4173')
    expect(config).toMatch(/enable_confirmations = true/)
    expect(read('scripts/integration/run.mjs')).not.toMatch(/5173/)
  })

  it('keeps log output out of version control and out of unredacted uploads', () => {
    expect(read('.gitignore')).toContain('integration-logs')
    expect(workflow).not.toMatch(/path:[\s\S]*(trace|\.zip|\.webm|\.png)/)
  })
})

describe('Coach cancellation check: local pieces', () => {
  it('the provider stub reports receive, abort and answer as events', async () => {
    const { createProviderStub, STUB_ANSWER } = await import('../integration/provider-stub.mjs')
    const stub = createProviderStub({ holdLimitMs: 5000 })
    await stub.listen(0, '127.0.0.1')
    const url = `http://127.0.0.1:${(stub.address() as { port: number }).port}/v1/messages`
    try {
      // Held request: received, never answered, then cancelled by the client.
      const controller = new AbortController()
      const held = fetch(url, { method: 'POST', body: '{}', signal: controller.signal }).catch((e) => e.name)
      await stub.wait('received', 1, 3000)
      expect(stub.count).toMatchObject({ received: 1, aborted: 0, answered: 0 })
      controller.abort()
      expect(await held).toBe('AbortError')
      await stub.wait('aborted', 1, 3000)
      // A wait for an event that never comes ends at its limit, with the counts in the message.
      await expect(stub.wait('answered', 1, 100)).rejects.toThrow(/no "answered" event within 100 ms/)
      // Answer mode: a normal provider reply in the shape the function's adapter parses.
      stub.setMode('answer')
      const reply = await (await fetch(url, { method: 'POST', body: '{}' })).json()
      expect(reply.stop_reason).toBe('end_turn')
      expect(JSON.parse(reply.content[0].text).text).toBe(STUB_ANSWER)
      await stub.wait('answered', 1, 3000)
      expect(stub.count).toMatchObject({ received: 2, aborted: 1, answered: 1, expired: 0 })
    } finally {
      await stub.close()
    }
  })

  it('the two test questions are open questions that reach an AI and pass the safety screens', async () => {
    const { askCoach } = await import('../src/services/ai')
    const { DEFAULT_PROFILE } = await import('../src/data/profileDefaults')
    const { constraintsFor } = await import('../src/engine/generator')
    const { ensurePlan, trainingInput, currentPlan } = await import('../src/store/training')
    const { initial } = await import('../src/store/useStore')
    const day = '2026-12-07'
    const d = { ...initial, profile: { ...DEFAULT_PROFILE, trainingDays: [0, 2, 4], daysPerWeek: 3 } }
    const full = { ...d, ...ensurePlan(d, day) }
    const input = trainingInput(full, day)!
    const state = { input, constraints: constraintsFor(input), plan: currentPlan(full, day), session: currentPlan(full, day)!.days.find((x) => x.date === day)!.session!, readiness: null }
    for (const question of ['tell me about foam rolling for beginners', 'tell me about stretching routines']) {
      let asked = 0
      const provider = { complete: async () => { asked++; return { version: 1, text: 'from the stub', followUps: [], actions: [] } } }
      const answer = await askCoach(question, state, { consent: true, provider })
      expect([asked, answer.source]).toEqual([1, 'ai'])
    }
  })

  it('suite 3 is wired into the run, with its own account and a closed-by-default stub port', () => {
    const run = read('scripts/integration/run.mjs')
    expect(run).toContain("vitest('integration/03-coach-cancellation.itest.mjs')")
    expect(run).toContain('STUB_PORT')
    expect(run).toMatch(/ANTHROPIC_BASE_URL=http:\/\/\$\{stubHost\(\)\}:\$\{STUB_PORT\}/)
    expect(run).not.toMatch(/api\.anthropic\.com/)
    expect(read('integration/03-coach-cancellation.itest.mjs')).not.toMatch(/api\.anthropic\.com/)
  })
})

describe('Coach Stop check', () => {
  it('runs with a short function deadline, so a held provider call cannot outlive the test', () => {
    const run = read('scripts/integration/run.mjs')
    expect(Number(/FUNCTION_DEADLINE_MS = (\d+)/.exec(run)?.[1])).toBeLessThanOrEqual(10_000)
    expect(run).toContain('AI_TIMEOUT_MS=${FUNCTION_DEADLINE_MS}')
    expect(run).not.toContain('04-hold-diagnostics')
    expect(read('integration/03-coach-cancellation.itest.mjs')).toMatch(/does not pass that\s+\/\/ disconnect to the function/)
  })
})
