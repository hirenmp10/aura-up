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
import { MAX_AI_REQUESTS } from '../scripts/e2e/live-smoke-lib.mjs'

// A Windows checkout gives the workflow CRLF line endings; GitHub's runner reads it either way.
const yml = readFileSync('.github/workflows/deploy-hosted.yml', 'utf8').replace(/\r\n/g, '\n')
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

/** A named step's shell script, de-indented. */
function stepScript(name: string) {
  const start = lines.findIndex((l) => l.includes(`- name: ${name}`))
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
  return Object.fromEntries(readFileSync(out, 'utf8').trim().split(/\r?\n/).map((l) => l.split('=')))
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
  // One Bash invocation per case so Windows process startup costs don't accumulate.
  it.each(['Update app', 'deploy please', '[Deploy]', 'deploy everything', '[deploy-ish]', ''])('defaults to rehearsal for "%s"', (message) => {
    expect(push(message)).toMatchObject({ dry_run: 'true', target: 'everything', live_smoke: 'false' })
  })
  it.each([
    ['Ship it [deploy]', 'everything'], ['x [deploy backend]', 'backend'],
    ['x [deploy frontend]', 'frontend'], ['x [deploy guest]', 'guest'],
  ])('selects a real deploy for "%s"', (message, target) => {
    expect(push(message)).toMatchObject({ dry_run: 'false', target })
  })
  it.each([
    ['Rehearse [dry-run guest]', 'guest'], ['x [dry-run frontend]', 'frontend'],
    ['x [dry-run backend]', 'backend'], ['x [dry-run]', 'everything'],
    ['x [dry run guest]', 'everything'], ['x [dry-run private]', 'private'],
  ])('only rehearses for "%s"', (message, target) => {
    expect(push(message)).toMatchObject({ dry_run: 'true', target, live_smoke: 'false' })
  })
  it.each(['x [dry-run guest] [deploy guest]', 'x [dry-run guest] [live-smoke]'])('rejects conflicting markers in "%s"', (message) => {
    expect(push(message)).toHaveProperty('error')
  })
  it('the Pages job checks Cloudflare read-only before anything else, in dry runs too', () => {
    const job = yml.slice(yml.indexOf('\n  frontend:'), yml.indexOf('\n  smoke:'))
    const check = job.indexOf('run: node scripts/hosted/cloudflare-check.mjs')
    expect(check).toBeGreaterThan(0)
    expect(check).toBeLessThan(job.indexOf('"$WRANGLER"'))
    expect(job.slice(job.lastIndexOf('- name:', check), check)).not.toMatch(/\bif:/)
    expect(stepScript('Create the Pages project if it does not exist')).toContain('if [ "$EXISTS" = true ]; then')
    expect(stepScript('Create the Pages project if it does not exist')).not.toContain('2>/dev/null')
  })
  it('the smoke test checks the address Cloudflare actually gave the project', () => {
    expect(yml).toContain("APP_URL: ${{ needs.plan.outputs.target == 'guest' && (needs.frontend.outputs.app_url || 'https://aura-up-guest.pages.dev') || vars.APP_URL || needs.frontend.outputs.app_url || format(")
    expect(yml).toContain("CLOUDFLARE_PROJECT_NAME: ${{ needs.plan.outputs.target == 'guest' && 'aura-up-guest' || vars.CLOUDFLARE_PROJECT_NAME")
    expect(stepScript("Prevent guest uploads to the private project")).toContain("!= aura-up-guest")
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

describe('deploy workflow: guest app (no backend)', () => {
  it('refuses a build Cloudflare Pages would reject or serve without the security headers', () => {
    const run = (setup: string) => {
      const dir = mkdtempSync(join(tmpdir(), 'pages-'))
      return spawnSync('bash', ['-c', `set -e; ${setup}\n${stepScript('Check the build fits Cloudflare Pages')}`], { cwd: dir, encoding: 'utf8' })
    }
    expect(run('mkdir dist; echo x > dist/index.html; echo "/*" > dist/_headers').status).toBe(0)
    expect(run('mkdir dist; echo x > dist/index.html').status).not.toBe(0)
    expect(run('mkdir dist; echo "/*" > dist/_headers; truncate -s 26M dist/big.wasm').status).not.toBe(0)
  })

  const settings = (env: Record<string, string>) => spawnSync('bash', ['-e', '-c', stepScript('Check the hosted settings (names only)')], {
    env: { PATH: process.env.PATH, APP_URL: 'https://aura-up.pages.dev', CLOUDFLARE_PROJECT_NAME: 'aura-up', HAS_CLOUDFLARE: 'true', HAS_SUPABASE_TOKEN: 'false', SUPABASE_PROJECT_REF: '', VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', ...env },
    encoding: 'utf8',
  })
  it('needs only the Cloudflare settings', () => {
    expect(settings({ TARGET: 'guest' }).status).toBe(0)
    expect(settings({ TARGET: 'guest', HAS_CLOUDFLARE: 'false' }).status).not.toBe(0)
    // The same empty Supabase settings still stop a normal frontend deploy.
    expect(settings({ TARGET: 'frontend' }).status).not.toBe(0)
  })
  it('builds with no backend address or key, so the app can only run as a guest', () => {
    const build = stepScript('Build the app with the hosted public settings')
    const guestBranch = build.slice(build.indexOf('if [ "$TARGET" = guest ]; then'), build.indexOf('else'))
    expect(guestBranch).toMatch(/^\s+VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run build$/m)
  })
  it('never touches Supabase and never runs the live AI test', () => {
    expect(yml).toMatch(/backend:\n\s+name:[^\n]*\n\s+needs: \[plan, preflight\]\n\s+if: needs\.plan\.outputs\.target != 'frontend' && needs\.plan\.outputs\.target != 'guest'/)
    expect(plan({ EVENT: 'workflow_dispatch', IN_TARGET: 'guest', IN_DRY_RUN: 'false', IN_LIVE_SMOKE: 'true' })).toHaveProperty('error')
    expect(plan({ EVENT: 'push', HEAD_MESSAGE: 'x [deploy guest] [live-smoke]' })).toHaveProperty('error')
    expect(stepScript('App, deep link and Coach gateway')).toContain('if [ "$TARGET" != frontend ] && [ "$TARGET" != guest ]; then')
  })
})

describe('deploy workflow: every write is guarded', () => {
  const WRITES = [/supabase db push --yes/, /supabase db query --remote/, /supabase secrets set/, /supabase functions deploy/, /auth-config\.mjs --apply/,
    /"\$WRANGLER" pages project create/, /"\$WRANGLER" pages deploy/, /"\$WRANGLER" d1 migrations apply/, /"\$WRANGLER" pages secret/]
  it('each command that changes hosted infrastructure runs only when DRY_RUN is false', () => {
    for (const write of WRITES) {
      const at = lines.map((l, i) => (write.test(l) ? i : -1)).filter((i) => i >= 0)
      expect(at.length, String(write)).toBeGreaterThan(0)
      for (const i of at) {
        // Either a shell guard just above it, or its whole step runs only on a real deploy.
        const guard = lines.slice(Math.max(0, i - 3), i + 1).join('\n')
        let start = i
        while (start > 0 && !/^\s+- (name|uses):/.test(lines[start])) start--
        const stepIf = lines.slice(start, i + 1).join('\n')
        expect(`${guard}\n${stepIf}`, `${write} at line ${i + 1}`).toMatch(/\[ "\$DRY_RUN" = false \]|\n\s+if: needs\.plan\.outputs\.dry_run == 'false'\n/)
      }
    }
    expect(yml, 'every Wrangler call uses the one pinned version').not.toMatch(/npx[^\n]*wrangler@/)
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

describe('live AI smoke test guards (verdicts are tested in ai-verification.test.ts)', () => {
  it('allows one request per run, and the hosted job never allows paid providers', () => {
    expect(MAX_AI_REQUESTS).toBe(1)
    const job = yml.slice(yml.indexOf('live-ai-smoke:'))
    expect(job).toContain("LIVE_SMOKE_ALLOW_PAID: ''")
    expect(job).toContain("needs.plan.outputs.live_smoke == 'true'")
    expect(job).toContain('At most one live smoke run a day')
    expect(job).toContain('::add-mask::')
  })
  it('a hosted deploy can never declare a simulated provider', () => {
    // AI_SIMULATED is not among the values the workflow forwards to the Edge Functions.
    const secrets = yml.slice(yml.indexOf('Edge Function secrets'), yml.indexOf('supabase secrets set'))
    expect(secrets).not.toContain('AI_SIMULATED')
    expect(secrets).toContain('AI_ENDPOINT_APPROVED')
  })
})

describe('deploy workflow: friends-only site (Google sign-in, D1, Workers AI)', () => {
  const push = (message: string) => plan({ EVENT: 'push', HEAD_MESSAGE: message })
  const job = (name: string) => {
    const start = yml.indexOf(`\n  ${name}:\n`)
    const next = yml.slice(start + 1).search(/\n  [a-z-]+:\n/)
    return yml.slice(start, next < 0 ? undefined : start + 1 + next)
  }
  /** The steps of a job, each with its `if:` (if any) and its text. */
  const steps = (text: string) => text.split(/\n      - /).slice(1).map((s) => ({ text: s, if: s.match(/\n        if: ([^\n]+)/)?.[1] ?? '' }))

  it('markers: deploy, dry run, rollback and evidence each choose the private target', () => {
    expect(push('x [deploy private]')).toMatchObject({ dry_run: 'false', target: 'private', action: 'deploy' })
    expect(push('x [dry-run private]')).toMatchObject({ dry_run: 'true', target: 'private', action: 'deploy' })
    expect(push('x [rollback private]')).toMatchObject({ dry_run: 'false', target: 'private', action: 'rollback' })
    expect(push('x [dry-run rollback private]')).toMatchObject({ dry_run: 'true', target: 'private', action: 'rollback' })
    expect(push('x [evidence private]')).toMatchObject({ dry_run: 'true', target: 'private', action: 'evidence', evidence_ref: '' })
    expect(push('x [evidence private 9f3a01bc]')).toMatchObject({ action: 'evidence', evidence_ref: '9f3a01bc' })
    // Older markers keep their meaning, and the action defaults to deploy.
    expect(push('x [deploy guest]')).toMatchObject({ target: 'guest', action: 'deploy' })
  }, 30_000) // Eight bash runs: Windows runners take over 5 s to start them.
  it('refuses mixed or misplaced requests', () => {
    expect(push('x [deploy private] [rollback private]')).toHaveProperty('error')
    expect(push('x [dry-run private] [evidence private]')).toHaveProperty('error')
    expect(push('x [deploy private] [live-smoke]')).toHaveProperty('error')
    expect(plan({ EVENT: 'workflow_dispatch', IN_TARGET: 'guest', IN_ACTION: 'rollback', IN_DRY_RUN: 'true' })).toHaveProperty('error')
    expect(plan({ EVENT: 'workflow_dispatch', IN_TARGET: 'private', IN_ACTION: 'evidence', IN_REF: 'a b', IN_DRY_RUN: 'true' })).toHaveProperty('error')
    expect(plan({ EVENT: 'workflow_dispatch', IN_TARGET: 'private', IN_ACTION: 'evidence', IN_REF: '9f3a01bc', IN_DRY_RUN: 'true' })).toMatchObject({ action: 'evidence', evidence_ref: '9f3a01bc' })
  })
  it('never touches Supabase, the guest Pages job, the Supabase smoke test or the Supabase live test', () => {
    expect(job('backend')).toContain("needs.plan.outputs.target != 'private'")
    expect(job('frontend')).toContain("needs.plan.outputs.target != 'private'")
    expect(job('smoke')).toContain("needs.plan.outputs.target != 'private'")
    expect(job('private')).not.toMatch(/supabase/i)
    expect(job('preflight')).toContain('VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= VITE_AI_GATEWAY=cloudflare npm run build')
  })
  it('rollback and evidence skip the build and every deploy job', () => {
    expect(job('preflight')).toContain("if: needs.plan.outputs.action == 'deploy'")
    expect(job('private')).toContain("needs.plan.outputs.action == 'deploy'")
    expect(job('smoke')).toContain("needs.plan.outputs.action == 'deploy'")
    expect(job('rollback')).toContain("if: needs.plan.outputs.action == 'rollback'")
    expect(job('evidence')).toContain("if: needs.plan.outputs.action == 'evidence'")
  })
  it('every write in the private job is skipped on a dry run', () => {
    const writes = [/d1 migrations apply/, /pages secret bulk/, /pages deploy/, /cloudflare-private\.mjs config/, /download-artifact/]
    const all = steps(job('private'))
    for (const write of writes) {
      const found = all.filter((s) => write.test(s.text))
      expect(found.length, String(write)).toBeGreaterThan(0)
      for (const step of found) expect(step.if, String(write)).toBe("needs.plan.outputs.dry_run == 'false'")
    }
    expect(stepScript('Create the Pages project if it does not exist')).toContain('elif [ "$DRY_RUN" = false ]; then')
    expect(job('private')).toMatch(/elif \[ "\$DRY_RUN" = false \]; then\n\s+# [^\n]*\n\s+npx --yes "\$WRANGLER" pages project create/)
    // D1 and the fail-closed setting are changed by the helper only when DRY_RUN is false (tested in cloudflare-private.test.ts).
    expect(job('private')).toContain('DRY_RUN: ${{ needs.plan.outputs.dry_run }}')
  })
  it('no Cloudflare Access: nothing reads or writes Access, and the build is checked in workerd before any upload', () => {
    expect(job('private')).not.toMatch(/ACCESS_|team_domain|cloudflareaccess|\[access\]/i)
    // The runtime check (preflight, which the private job needs) runs the exact bundle and shows it asks for sign-in.
    expect(job('preflight')).toContain('node scripts/cloudflare/runtime-check.mjs')
    expect(job('private')).toMatch(/needs: \[plan, preflight\]/)
    expect(readFileSync('scripts/cloudflare/runtime-check.mjs', 'utf8')).toContain('a signed-out visitor gets the Google sign-in page, never the app')
  })
  it('fail closed, routes and secrets are in place before the upload; afterwards every address must ask for sign-in', () => {
    const text = job('private')
    const deploy = text.indexOf('pages deploy --project-name')
    for (const before of ['cloudflare-private.mjs setup', 'cloudflare-private.mjs config', 'd1 migrations apply', 'pages secret bulk']) {
      expect(text.indexOf(before), before).toBeGreaterThan(0)
      expect(text.indexOf(before), before).toBeLessThan(deploy)
    }
    expect(readFileSync('scripts/hosted/cloudflare-private.mjs', 'utf8')).toContain("writeFileSync('dist/_routes.json', JSON.stringify(ROUTES))")
    const after = text.slice(deploy)
    expect(after).toContain('urls=("https://$HOST/" "https://$HOST/$asset" "https://$HOST/api/me")')
    expect(after).toContain('urls+=("$DEPLOYMENT_URL/" "$DEPLOYMENT_URL/$asset")')
    // A failed check rolls back; with nothing to go back to, a closed page (no app) replaces the deployment.
    expect(after).toMatch(/if ! node scripts\/hosted\/cloudflare-private\.mjs gate[^\n]*\n[\s\S]*?cloudflare-private\.mjs rollback[\s\S]*?This site is closed[\s\S]*?exit 1/)
    const closed = after.slice(after.indexOf('This site is closed'), after.indexOf('exit 1'))
    expect(closed).toContain('cd "$RUNNER_TEMP/closed"')
    expect(closed).not.toContain('dist')
  })
  it('the secrets file and generated configuration are private and always removed', () => {
    const text = job('private')
    expect(text).toMatch(/umask 077\n\s+node scripts\/hosted\/cloudflare-private\.mjs config "\$RUNNER_TEMP\/pages-secrets\.json"/)
    expect(text).toMatch(/pages secret bulk "\$RUNNER_TEMP\/pages-secrets\.json" [^\n]*> \/dev\/null/)
    const cleanup = steps(text).find((s) => s.text.includes('rm -f "$RUNNER_TEMP/pages-secrets.json"'))
    expect(cleanup?.if).toBe('always()')
    expect(cleanup?.text).toContain('cloudflare/wrangler.toml')
    expect(readFileSync('.gitignore', 'utf8')).toMatch(/^cloudflare\/wrangler\.toml$/m)
  })
  it('a missing invite list stops a real deploy, but a dry run reports it and goes on checking', () => {
    const check = stepScript('Check the hosted settings (names only)')
    const run = (DRY_RUN: string, HAS_BETA_EMAILS: string, GOOGLE_CLIENT_ID = 'x.apps.googleusercontent.com') => spawnSync('bash', ['-e', '-c', check.slice(0, check.indexOf('[ "$fail" = 0 ]')) + '\necho "fail=$fail"'], {
      env: { PATH: process.env.PATH, TARGET: 'private', DRY_RUN, HAS_BETA_EMAILS, GOOGLE_CLIENT_ID, HAS_CLOUDFLARE: 'true', APP_URL: 'https://aura-up.pages.dev', CLOUDFLARE_PROJECT_NAME: 'aura-up' }, encoding: 'utf8',
    }).stdout
    expect(run('false', 'false')).toMatch(/::error::Missing secrets\.BETA_EMAILS[\s\S]*fail=1/)
    expect(run('true', 'false')).toMatch(/::warning::Missing secrets\.BETA_EMAILS[\s\S]*fail=0/)
    expect(run('false', 'true')).toMatch(/ok  secrets\.BETA_EMAILS[\s\S]*ok  vars\.GOOGLE_CLIENT_ID[\s\S]*fail=0/)
    // The Google client ID too: a real deploy stops without it, a dry run reports it and goes on.
    expect(run('false', 'true', '')).toMatch(/::error::Missing vars\.GOOGLE_CLIENT_ID[\s\S]*fail=1/)
    expect(run('true', 'true', '')).toMatch(/::warning::Missing vars\.GOOGLE_CLIENT_ID[\s\S]*fail=0/)
    // Saved as a plain variable instead of a secret: named plainly, value never read, and it stops even a dry run.
    const mixed = spawnSync('bash', ['-e', '-c', check.slice(0, check.indexOf('[ "$fail" = 0 ]')) + '\necho "fail=$fail"'], {
      env: { PATH: process.env.PATH, TARGET: 'private', DRY_RUN: 'true', HAS_BETA_EMAILS: 'false', BETA_EMAILS_IS_VARIABLE: 'true', OWNER_EMAILS_IS_VARIABLE: 'false', HAS_CLOUDFLARE: 'true', APP_URL: 'https://aura-up.pages.dev', CLOUDFLARE_PROJECT_NAME: 'aura-up' }, encoding: 'utf8',
    }).stdout
    expect(mixed).toMatch(/::error::BETA_EMAILS is saved as a variable\. Save it as a secret/)
    expect(mixed).not.toMatch(/OWNER_EMAILS is saved as a variable/)
    expect(mixed).toMatch(/::warning::No secrets\.OWNER_EMAILS[\s\S]*fail=1/)
    const top = job('preflight')
    expect(top).toContain("BETA_EMAILS_IS_VARIABLE: ${{ vars.BETA_EMAILS != '' }}")
    expect(top).not.toMatch(/\$\{\{ vars\.(BETA|OWNER)_EMAILS \}\}/)
    expect(top).toContain('GOOGLE_CLIENT_ID: ${{ vars.GOOGLE_CLIENT_ID }}')
  }, 30_000)
  it('pins one Wrangler version and turns its telemetry off', () => {
    const top = yml.slice(0, yml.indexOf('\njobs:'))
    expect(top).toContain('WRANGLER: wrangler@4.176.1')
    expect(top).toContain("WRANGLER_SEND_METRICS: 'false'")
    expect(readFileSync('scripts/cloudflare/local-stack.mjs', 'utf8')).toContain("WRANGLER = '4.176.1'")
  })
  it('runs Wrangler on a Node it supports and keeps the app on the pinned Node', () => {
    // Wrangler 4.176.1's package.json: "engines": { "node": ">=22.19.0" }. CI's Node 22.12 refused it.
    expect(yml).toMatch(/^  WRANGLER_NODE_VERSION: 22\.(19|[2-9]\d)\.\d+$/m)
    for (const name of ['frontend', 'private']) expect(job(name)).toContain('node-version: ${{ env.WRANGLER_NODE_VERSION }}')
    const pre = job('preflight')
    const build = pre.indexOf('- name: Build the app'), switchNode = pre.indexOf('node-version: ${{ env.WRANGLER_NODE_VERSION }}')
    const check = pre.indexOf('node scripts/cloudflare/runtime-check.mjs')
    expect(build).toBeGreaterThan(pre.indexOf('run: npx vitest run'))
    expect(switchNode).toBeGreaterThan(build)
    expect(check).toBeGreaterThan(switchNode)
  })
  it('evidence is read-only: no write, no DRY_RUN, only the helper\'s evidence command', () => {
    const text = job('evidence')
    expect(text).not.toMatch(/wrangler|DRY_RUN|rollback|deploy/)
    expect(text).toContain('node scripts/hosted/cloudflare-private.mjs evidence')
  })
})
