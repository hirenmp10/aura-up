/**
 * The hosted deploy workflow must never deploy by accident: every run is a dry run unless the newest commit
 * message or the dispatch form asks for a real one, and every command that writes to Supabase or Cloudflare
 * is guarded by DRY_RUN=false. The plan step is executed here with bash exactly as GitHub runs it.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { classify, MAX_AI_REQUESTS, realRunBlock } from '../scripts/e2e/live-smoke-lib.mjs'

const yml = readFileSync('.github/workflows/deploy-hosted.yml', 'utf8')
const lines = yml.split('\n')

/** The plan job's shell script, de-indented. */
function planScript() {
  const start = lines.findIndex((l) => l.includes('- id: mode'))
  const run = lines.findIndex((l, i) => i > start && /^\s+run: \|$/.test(l))
  const indent = lines[run + 1].match(/^\s*/)![0].length
  const body: string[] = []
  for (let i = run + 1; i < lines.length && (lines[i].trim() === '' || lines[i].match(/^\s*/)![0].length >= indent); i++) body.push(lines[i].slice(indent))
  return body.join('\n')
}

function plan(env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'plan-'))
  const out = join(dir, 'out'), summary = join(dir, 'summary')
  const r = spawnSync('bash', ['-e', '-c', planScript()], { env: { PATH: process.env.PATH, GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: summary, ...env }, encoding: 'utf8' })
  if (r.status !== 0) return { error: r.stdout + r.stderr }
  return Object.fromEntries(readFileSync(out, 'utf8').trim().split('\n').map((l) => l.split('=')))
}

describe('deploy workflow: what starts it', () => {
  it('runs only on a push to deploy/hosted or a manual dispatch', () => {
    const on = yml.slice(yml.indexOf('\non:'), yml.indexOf('\npermissions:'))
    expect(on).toMatch(/push:\n\s+branches: \[deploy\/hosted\]/)
    expect(on).toMatch(/workflow_dispatch:/)
    for (const trigger of ['pull_request', 'schedule', 'workflow_run', 'repository_dispatch', 'release']) expect(on).not.toContain(trigger)
    expect(on).not.toMatch(/branches: \[[^\]]*main/)
  })
  it('dispatch defaults to a dry run without the live AI test', () => {
    expect(yml).toMatch(/dry_run:\n\s+description:[^\n]*\n\s+type: boolean\n\s+default: true/)
    expect(yml).toMatch(/live_smoke:\n\s+description:[^\n]*\n\s+type: boolean\n\s+default: false/)
  })
  it('never runs two deploys at once', () => {
    expect(yml).toMatch(/concurrency:\n\s+group: deploy-hosted\n\s+cancel-in-progress: false/)
  })
})

describe('deploy workflow: the plan step', () => {
  const push = (message: string) => plan({ EVENT: 'push', HEAD_MESSAGE: message })
  it('a push is a dry run unless the commit message says [deploy]', () => {
    for (const message of ['Update app', 'deploy please', '[Deploy]', 'deploy everything', '[deploy-ish]', '']) {
      expect(push(message)).toMatchObject({ dry_run: 'true', target: 'everything', live_smoke: 'false' })
    }
  })
  it('[deploy] markers choose a real deploy and its target', () => {
    expect(push('Ship it [deploy]')).toMatchObject({ dry_run: 'false', target: 'everything' })
    expect(push('x [deploy backend]')).toMatchObject({ dry_run: 'false', target: 'backend' })
    expect(push('x [deploy frontend]')).toMatchObject({ dry_run: 'false', target: 'frontend' })
  })
  it('the live AI test needs its own marker and does not turn a dry run into a deploy', () => {
    expect(push('Check AI [live-smoke]')).toMatchObject({ dry_run: 'true', live_smoke: 'true' })
    expect(push('Ship [deploy]')).toMatchObject({ live_smoke: 'false' })
  })
  it('a dispatch follows the form, and an unknown target fails', () => {
    expect(plan({ EVENT: 'workflow_dispatch', IN_TARGET: 'everything', IN_DRY_RUN: 'true', IN_LIVE_SMOKE: 'false' })).toMatchObject({ dry_run: 'true', live_smoke: 'false' })
    expect(plan({ EVENT: 'workflow_dispatch', IN_TARGET: 'backend', IN_DRY_RUN: 'false', IN_LIVE_SMOKE: 'true' })).toMatchObject({ dry_run: 'false', target: 'backend', live_smoke: 'true' })
    expect(plan({ EVENT: 'workflow_dispatch', IN_TARGET: 'prod', IN_DRY_RUN: 'false' })).toHaveProperty('error')
  })
})

describe('deploy workflow: every write is guarded', () => {
  const WRITES = [/supabase db push --yes/, /supabase db query --remote/, /supabase secrets set/, /supabase functions deploy/, /auth-config\.mjs --apply/, /wrangler@4 pages project create/, /wrangler@4 pages deploy/]
  it('each command that changes hosted infrastructure runs only when DRY_RUN is false', () => {
    for (const write of WRITES) {
      const at = lines.map((l, i) => (write.test(l) ? i : -1)).filter((i) => i >= 0)
      expect(at.length, String(write)).toBeGreaterThan(0)
      for (const i of at) {
        const guard = lines.slice(Math.max(0, i - 3), i + 1).join('\n')
        expect(guard, `${write} at line ${i + 1}`).toMatch(/\[ "\$DRY_RUN" = false \]/)
      }
    }
  })
  it('every Supabase command that changes the hosted project confirms non-interactively (--yes)', () => {
    const changes = lines.filter((l) => /supabase (db push|db query --remote|secrets set|functions deploy)\b/.test(l) && !l.includes('--dry-run'))
    expect(changes.length).toBe(4)
    for (const l of changes) expect(l, l.trim()).toContain('--yes')
  })
  it('uses only flags the pinned Supabase CLI has', () => {
    expect(yml).not.toMatch(/api-keys --project-ref/)
    expect(yml).toMatch(/api-keys --remote="\$SUPABASE_PROJECT_REF" --reveal/)
  })
  it('DRY_RUN comes only from the plan job', () => {
    for (const l of lines.filter((x) => /^\s+DRY_RUN:/.test(x))) expect(l.trim()).toBe('DRY_RUN: ${{ needs.plan.outputs.dry_run }}')
  })
  it('migrations run before the app is published', () => {
    expect(yml).toMatch(/frontend:\n\s+name:[^\n]*\n\s+needs: \[plan, preflight, backend\]/)
    expect(yml).toContain("if: ${{ !cancelled() && needs.preflight.result == 'success' && needs.backend.result != 'failure'")
  })
  it('a frontend-only deploy is refused while the hosted database lacks a migration', () => {
    const step = yml.slice(yml.indexOf('A frontend-only deploy needs every migration'), yml.indexOf('- name: Unit tests'))
    expect(step).toContain("if: needs.plan.outputs.target == 'frontend'")
    expect(step).toContain('supabase db push --dry-run')
    expect(step).not.toMatch(/db push --yes/)
    expect(step).toContain('exit 1')
  })
})

describe('live AI smoke test guards', () => {
  it('only a gateway-reported synthetic model counts as simulated', () => {
    expect(classify({ configured: true, provider: 'anthropic', model: 'synthetic-model' })).toMatchObject({ mode: 'SIMULATED' })
    expect(classify({ configured: true, provider: 'groq', model: 'openai/gpt-oss-120b' })).toMatchObject({ mode: 'REAL', provider: 'groq' })
    expect(classify({ configured: true, provider: 'groq', model: 'my-synthetic-model' })).toMatchObject({ mode: 'REAL' })
    expect(classify({ configured: false })).toEqual({ mode: 'NOT CONFIGURED' })
    expect(classify(null)).toEqual({ mode: 'NOT CONFIGURED' })
  })
  it('a real request needs the exact confirmation, and paid providers a separate approval', () => {
    const groq = { provider: 'groq' }
    expect(realRunBlock(groq, {}, null)).toMatch(/LIVE_SMOKE_CONFIRM/)
    expect(realRunBlock(groq, { LIVE_SMOKE_CONFIRM: 'yes' }, null)).toMatch(/LIVE_SMOKE_CONFIRM/)
    expect(realRunBlock(groq, { LIVE_SMOKE_CONFIRM: 'one-real-request' }, null)).toBe('')
    for (const provider of ['anthropic', 'openrouter', 'openai-compatible']) {
      expect(realRunBlock({ provider }, { LIVE_SMOKE_CONFIRM: 'one-real-request' }, null)).toMatch(/LIVE_SMOKE_ALLOW_PAID/)
      expect(realRunBlock({ provider }, { LIVE_SMOKE_CONFIRM: 'one-real-request', LIVE_SMOKE_ALLOW_PAID: 'yes' }, null)).toBe('')
    }
  })
  it('refuses a second real run within 24 hours unless asked again', () => {
    const now = Date.parse('2026-12-21T12:00:00Z')
    const ledger = { realRuns: [{ at: '2026-12-21T02:00:00Z' }] }
    const env = { LIVE_SMOKE_CONFIRM: 'one-real-request' }
    expect(realRunBlock({ provider: 'groq' }, env, ledger, now)).toMatch(/already happened/)
    expect(realRunBlock({ provider: 'groq' }, { ...env, LIVE_SMOKE_AGAIN: 'yes' }, ledger, now)).toBe('')
    expect(realRunBlock({ provider: 'groq' }, env, { realRuns: [{ at: '2026-12-20T02:00:00Z' }] }, now)).toBe('')
  })
  it('allows one request per run, and the hosted job never allows paid providers', () => {
    expect(MAX_AI_REQUESTS).toBe(1)
    const job = yml.slice(yml.indexOf('live-ai-smoke:'))
    expect(job).toContain("LIVE_SMOKE_ALLOW_PAID: ''")
    expect(job).toContain("needs.plan.outputs.live_smoke == 'true'")
    expect(job).toContain('At most one live smoke run a day')
    expect(job).toContain('::add-mask::')
  })
})
