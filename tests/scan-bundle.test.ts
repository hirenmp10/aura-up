/**
 * The deploy workflow's build check: secret-shaped values fail, library code that only names a prefix passes.
 * Every "secret" here is synthetic and assembled at run time, so no key-shaped text is stored in the repository.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain ES module without types
import { findSecrets } from '../scripts/hosted/scan-bundle.mjs'

const fill = (n: number) => 'x'.repeat(n)
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
const jwt = (role: string) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: 'supabase', role, exp: 1 })}.${fill(20)}`

describe('scan-bundle', () => {
  it('passes the prefix checks found in supabase-js and the app', () => {
    expect(findSecrets('if(e.startsWith(`sb_secret_`))return!1;if(e.startsWith(`sb_publishable_`))return!0')).toEqual([])
    expect(findSecrets(`const key="sb_publishable_${fill(30)}"`)).toEqual([])
  })
  it('passes a public anon JWT and fails a service_role JWT', () => {
    expect(findSecrets(`const k="${jwt('anon')}"`)).toEqual([])
    expect(findSecrets(`const k="${jwt('service_role')}"`)).toEqual(['JWT with role service_role'])
  })
  it('fails full-length keys of each kind', () => {
    const keys: [string, string][] = [
      ['sb_' + 'secret_' + fill(30), 'Supabase secret key'],
      ['sk-' + 'ant-' + fill(40), 'Anthropic key'],
      ['gsk' + '_' + fill(40), 'Groq key'],
      ['AI' + 'za' + fill(35), 'Google API key'],
      ['xsmtp' + 'sib-' + 'a'.repeat(64), 'Brevo key'],
    ]
    for (const [value, kind] of keys) expect(findSecrets(`x="${value}"`)).toContain(kind)
  })
  it('exits 1 and never prints the value', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scan-'))
    mkdirSync(join(dir, 'assets'))
    const value = 'sb_' + 'secret_' + fill(30)
    writeFileSync(join(dir, 'assets', 'a.js'), `const k="${value}"`)
    const r = spawnSync(process.execPath, ['scripts/hosted/scan-bundle.mjs', dir], { encoding: 'utf8' })
    expect(r.status).toBe(1)
    expect(r.stdout).toContain('Supabase secret key')
    expect(r.stdout + r.stderr).not.toContain(value)
    writeFileSync(join(dir, 'assets', 'a.js'), 'const ok=1')
    expect(spawnSync(process.execPath, ['scripts/hosted/scan-bundle.mjs', dir]).status).toBe(0)
  })
})
