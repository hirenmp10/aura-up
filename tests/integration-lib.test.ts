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
    const listing = MIGRATION_VERSIONS.map((v) => `   ${v} | ${v} | 2026-12-11`).join('\n')
    expect(() => checkMigrationList(listing)).not.toThrow()
    expect(() => checkMigrationList(listing.replace('20261211000010 | 20261211000010', '20261211000010 |               '))).toThrow(/20261211000010/)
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
