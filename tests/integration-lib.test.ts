import { once } from 'node:events'
import { readdirSync, readFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { describe, expect, it } from 'vitest'
import { APP_PORT, STACK_PORTS, STUB_PORT, checkHostPort, startupPortConflict } from '../scripts/integration/ports.mjs'
import { bare, checkMigrationList, coachTimingSummary, FUNCTION_DEADLINE_MS, nearDeadline, promptAbort, connection, createRedactor, extractLink, MIGRATION_VERSIONS, parseEnv, summary, syntheticEmail, syntheticPassword } from '../scripts/integration/lib.mjs'
import { validateNewPassword } from '../src/auth/validation'

// Git for Windows may check files out with CRLF line endings.
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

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
    expect(MIGRATION_VERSIONS).toHaveLength(16)
    expect(MIGRATION_VERSIONS).toEqual(files)
    const listing = `${MIGRATION_VERSIONS.join('\n')}\n`
    expect(() => checkMigrationList(listing)).not.toThrow()
    expect(() => checkMigrationList(listing.replace('20261211000010', ''))).toThrow(/20261211000010/)
    expect(() => checkMigrationList(listing.replace('20261211000012', ''))).toThrow(/20261211000012/)
    expect(() => checkMigrationList(listing.replace('20261211000013', ''))).toThrow(/20261211000013/)
    expect(() => checkMigrationList(listing.replace('20261211000014', ''))).toThrow(/20261211000014/)
    expect(() => checkMigrationList(listing.replace('20261221000015', ''))).toThrow(/20261221000015/)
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

  it('is manual or reusable and needs no secrets or hosted credentials', () => {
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
    const ports = [...config.matchAll(/^(?:port|shadow_port|smtp_port|pop3_port) = (\d+)/gm)].map((m) => Number(m[1]))
    expect(ports.sort()).toEqual(Object.values(STACK_PORTS).sort())
    const inbox = config.split('[local_smtp]')[1].split('[')[0]
    expect(Number(inbox.match(/^port = (\d+)/m)?.[1])).toBe(STACK_PORTS['Mailpit inbox'])
    const all = [...ports, APP_PORT, STUB_PORT]
    expect(new Set(all).size).toBe(all.length)
    expect(all).not.toContain(5173)
    expect(config).toContain('http://127.0.0.1:4173')
    expect(config).toMatch(/enable_confirmations = true/)
    expect(read('scripts/integration/run.mjs')).not.toMatch(/5173/)
  })

  it('reserves every stack and stub port from the ephemeral range on the CI runner', () => {
    const range = workflow.match(/ip_local_reserved_ports=(\d+)-(\d+)/)
    expect(range).not.toBeNull()
    const [low, high] = [Number(range![1]), Number(range![2])]
    for (const port of [...Object.values(STACK_PORTS), STUB_PORT]) expect(port >= low && port <= high).toBe(true)
    expect(workflow.indexOf('ip_local_reserved_ports')).toBeLessThan(workflow.indexOf('run: npm run integration:preflight'))
  })

  it('detects a conflicting inbox listener across IPv4 interfaces and releases the probe', async () => {
    const listener = createServer().listen(0, process.platform === 'linux' ? '127.0.0.2' : '127.0.0.1')
    await once(listener, 'listening')
    const port = (listener.address() as AddressInfo).port
    try {
      // Linux reports the wildcard probe; Windows (which allows that one) reports the loopback probe.
      expect(await checkHostPort('Mailpit inbox', port)).toMatch(new RegExp(`^Mailpit inbox cannot bind host port ${port}/tcp on (0\\.0\\.0\\.0|127\\.0\\.0\\.1) \\((EADDRINUSE|EACCES)\\)\\.$`))
    } finally {
      await new Promise<void>((resolve) => listener.close(() => resolve()))
    }
    expect(await checkHostPort('Mailpit inbox', port)).toBeNull()
    expect(await checkHostPort('Mailpit inbox', port)).toBeNull()
  })

  it('names the published service and host port when Docker reports a conflict after preflight', () => {
    const error = 'failed to bind host port for 0.0.0.0:54424:172.18.0.5:8025/tcp: address already in use'
    expect(startupPortConflict(error)).toBe('Mailpit inbox could not bind host port 54424/tcp during Supabase startup.')
    expect(startupPortConflict('inbox 54424\nfailed to bind host port 60000: address already in use')).toBeUndefined()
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
      const closedAt = stub.times.aborted[0]
      expect(closedAt).toBeGreaterThan(stub.times.received[0])
      expect(closedAt).toBeLessThanOrEqual(performance.now())
      // A wait for an event that never comes ends at its limit, with the counts in the message.
      await expect(stub.wait('answered', 1, 100)).rejects.toThrow(/no "answered" event within 100 ms/)
      await stub.wait('aborted', 1, 100)
      expect(stub.times.aborted).toEqual([closedAt])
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
  it('requires a deadline control and rejects a deadline close even when the UI stopped immediately', () => {
    expect(FUNCTION_DEADLINE_MS).toBe(30_000)
    expect(nearDeadline(29_998)).toBe(true)
    expect(nearDeadline(5000)).toBe(false)
    expect(nearDeadline(60_000)).toBe(false)
    const stop = { receiptToStop: 2000, stopToAbort: 3000, receiptToAbort: 5000 }
    expect(promptAbort(stop)).toBe(true)
    expect(promptAbort({ ...stop, stopToAbort: 3001, receiptToAbort: 5001 })).toBe(false)
    expect(promptAbort({ ...stop, stopToUi: 50, stopToAbort: 27_998, receiptToAbort: 29_998 })).toBe(false)
    expect(promptAbort({ ...stop, receiptToAbort: 10_000 })).toBe(false)
    expect(promptAbort({ ...stop, stopToAbort: -1 })).toBe(false)
    expect(promptAbort({ ...stop, receiptToStop: 0 })).toBe(false)
    expect(promptAbort({})).toBe(false)
  })

  it('publishes only labelled deltas and a bounded RPC outcome, even on failure', () => {
    const metrics = { control: 29_998, receiptToStop: 2010, stopToUi: 42, stopToRpc: 75, rpc: 'ok',
      stopToAbort: 932, receiptToAbort: 2942, requestId: 'sensitive' }
    const report = coachTimingSummary(metrics)
    for (const ms of [29_998, 2010, 42, 75, 932, 2942]) expect(report).toContain(ms + ' ms')
    expect(report).toContain('RPC outcome (ok)')
    expect(report).not.toContain('sensitive')
    const failed = coachTimingSummary({ ...metrics, stopToRpc: 'secret', rpc: 'secret' })
    expect(failed).not.toContain('secret')
    expect(failed).toContain('(missing) — unobserved')
    expect(coachTimingSummary({ rpc: 'failed' })).toContain('(failed)')
  })

  it('wires the gateway deadline and timing report into the existing run', () => {
    const run = read('scripts/integration/run.mjs')
    expect(run).toContain('AI_TIMEOUT_MS=${FUNCTION_DEADLINE_MS}')
    expect(run).toContain('IT_COACH_TIMINGS')
    expect(run).toContain('coachTimingSummary')
    expect(run).not.toContain('04-hold-diagnostics')
  })
})
