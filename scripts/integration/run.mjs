// Runs the app against a disposable local Supabase stack. Usage:
//   npm run integration               full run (needs Docker, the pinned Supabase CLI and Playwright's Chromium)
//   npm run integration -- --preflight  only check the prerequisites and say what is missing
// Output is redacted. Passwords, keys, tokens and email links never reach the console, the summary or the log files.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { APP_PORT, STACK_PORTS, STUB_PORT, checkHostPort, startupPortConflict } from './ports.mjs'
import { checkMigrationList, coachTimingSummary, FUNCTION_DEADLINE_MS, connection, createRedactor, parseEnv, summary, syntheticEmail, syntheticPassword } from './lib.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const PINNED_CLI = '3.6.0'
const PROJECT_ID = 'fitnessapp-integration'
const MAIL_FALLBACK = `http://127.0.0.1:${STACK_PORTS['Mailpit inbox']}`
const portProblems = []
const preflightOnly = process.argv.includes('--preflight')
const logDir = join(root, 'integration-logs')
const work = mkdtempSync(join(tmpdir(), 'fitnessapp-it-'))
const timingsFile = join(work, 'coach-timings.json')
let timings = ''
const redact = createRedactor()
const stages = []
const children = []
let functions = null
let functionsLog = ''
let started = false

mkdirSync(logDir, { recursive: true })
writeFileSync(join(logDir, 'run.log'), '')
const log = (text) => {
  const clean = redact(text)
  process.stdout.write(clean.endsWith('\n') ? clean : `${clean}\n`)
  appendFileSync(join(logDir, 'run.log'), clean.endsWith('\n') ? clean : `${clean}\n`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const npxBin = process.platform === 'win32' ? 'npx.cmd' : 'npx'

class StageError extends Error {}

const STAGE_NAMES = [
  '1 prerequisites', '2 start clean Supabase stack', '3 read connection details from the running stack',
  '4 all migrations applied to the clean database', '5 build the app against this stack and serve it',
  '6 serve the real Edge Functions (no AI provider configured)', '7 real Auth, sync, Coach without a provider',
  '8 restart Edge Functions pointed at a local provider stub (no outbound calls)', '9 consent, isolation and account deletion',
  '10 Coach Stop: owner RPC, UI, provider abort before deadline, no late reply',
  '11 live AI smoke test against the local stub (SIMULATED: consent, one request, card, persistence, withdrawal)',
]

/** Runs a command to completion; output is redacted, kept in the stage log and returned. */
function exec(command, args, { env = {}, timeout = 600_000, input } = {}) {
  const result = spawnSync(command, args, {
    cwd: root, encoding: 'utf8', timeout, input, maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === 'win32' && command.endsWith('.cmd'),
    env: { ...process.env, ...env },
  })
  const out = `${result.stdout ?? ''}${result.stderr ?? ''}`
  return { ok: result.status === 0 && !result.error, out, error: result.error }
}

/** Starts a long-running process. Its output goes only to a redacted log file. */
function background(name, command, args, env = {}) {
  const file = join(logDir, `${name}.log`)
  writeFileSync(file, '')
  const child = spawn(command, args, {
    cwd: root, env: { ...process.env, ...env }, detached: process.platform !== 'win32',
    shell: process.platform === 'win32' && command.endsWith('.cmd'), stdio: ['ignore', 'pipe', 'pipe'],
  })
  const write = (chunk) => appendFileSync(file, redact(chunk.toString()))
  child.stdout.on('data', write)
  child.stderr.on('data', write)
  child.exited = new Promise((resolve) => child.on('exit', resolve))
  children.push(child)
  return child
}

function kill(child) {
  if (!child || child.exitCode !== null) return
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'])
    else process.kill(-child.pid, 'SIGTERM')
  } catch { /* already gone */ }
}

const tail = (file, lines = 25) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').slice(-lines).join('\n') : '(no log)')

async function stage(name, fn) {
  const entry = { name, status: 'failed' }
  stages.push(entry)
  const began = Date.now()
  log(`\n== ${name}`)
  try {
    await fn()
    entry.status = 'ok'
  } catch (e) {
    entry.seconds = (Date.now() - began) / 1000
    log(`FAILED at stage "${name}": ${e.message}`)
    throw new StageError(name)
  }
  entry.seconds = (Date.now() - began) / 1000
  log(`ok (${entry.seconds.toFixed(1)} s)`)
}

async function waitFor(what, check, { seconds = 120, every = 1000 } = {}) {
  const until = Date.now() + seconds * 1000
  let last = ''
  while (Date.now() < until) {
    try {
      const result = await check()
      if (result === true) return
      last = String(result)
    } catch (e) {
      last = e.message
    }
    await sleep(every)
  }
  throw new Error(`${what} was not ready after ${seconds} s${last ? ` (last: ${last})` : ''}`)
}

function preflight() {
  const problems = []
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 20 || (major === 20 && minor < 19)) problems.push(`Node ${process.versions.node} is too old. Install Node 22.`)
  const cli = exec(npxBin, ['--no-install', 'supabase', '--version'], { timeout: 60_000 })
  if (!cli.ok) problems.push('The pinned Supabase CLI is not installed. Fix: npm ci')
  else if (cli.out.split(/\r?\n/).find(line => /^\d+\.\d+\.\d+$/.test(line.trim()))?.trim() !== PINNED_CLI) problems.push(`Supabase CLI is ${cli.out.trim()} but ${PINNED_CLI} is pinned. Fix: npm ci`)
  const docker = exec('docker', ['info', '--format', '{{.ServerVersion}}'], { timeout: 30_000 })
  if (!docker.ok) problems.push('No working container runtime: "docker info" failed. Start Docker (Windows and macOS: install and open Docker Desktop; Linux: install Docker Engine and make sure your user can run docker).')
  let chromium = false
  // IT_CHROMIUM_PATH: an already-installed Chromium/Chrome, for machines where the pinned browser download is blocked.
  const override = process.env.IT_CHROMIUM_PATH
  if (override) {
    chromium = existsSync(override)
    if (!chromium) problems.push(`IT_CHROMIUM_PATH points to a missing file: ${override}`)
  } else {
    try {
      const { chromium: c } = createRequire(join(root, 'package.json'))('playwright')
      chromium = existsSync(c.executablePath())
    } catch { /* handled below */ }
    if (!chromium) problems.push('Playwright\'s Chromium is not installed. Fix: npx playwright install chromium (on Linux add --with-deps), or set IT_CHROMIUM_PATH to an installed Chromium or Chrome')
  }
  return problems
}

async function main() {
  await stage('1 prerequisites', async () => {
    const problems = preflight()
    for (const [service, port] of Object.entries({ ...STACK_PORTS, 'Provider stub': STUB_PORT, 'Vite preview': APP_PORT })) {
      const problem = await checkHostPort(service, port)
      if (problem) portProblems.push(problem)
    }
    problems.push(...portProblems)
    if (problems.length) throw new Error(`\n- ${problems.join('\n- ')}`)
  })
  if (preflightOnly) return log('\nPreflight passed.')

  const supabase = (args, options) => exec(npxBin, ['--no-install', 'supabase', ...args], options)
  let conn
  const runId = randomBytes(4).toString('hex')
  const secrets = { passwordA: syntheticPassword(), passwordA2: syntheticPassword(), passwordB: syntheticPassword(), passwordC: syntheticPassword() }
  redact.add(...Object.values(secrets))

  await stage('2 start clean Supabase stack', async () => {
    supabase(['stop', '--no-backup', '--project-id', 'fitnessapp-integration'], { timeout: 120_000 })
    started = true
    const r = supabase(['start'], { timeout: 900_000 })
    log(r.out.split('\n').slice(-12).join('\n'))
    if (!r.ok) {
      const problem = startupPortConflict(r.out)
      if (problem) portProblems.push(problem)
      throw new Error(problem ?? '"supabase start" failed. See the output above.')
    }
  })

  await stage('3 read connection details from the running stack', async () => {
    const r = supabase(['status', '-o', 'env'], { timeout: 120_000 })
    if (!r.ok) throw new Error('"supabase status" failed')
    const env = parseEnv(r.out)
    conn = connection(env, MAIL_FALLBACK)
    redact.add(conn.anon, conn.service, env.JWT_SECRET, env.DB_URL)
    log(`API ${conn.api} · inbox ${conn.mail} (keys withheld)`)
  })

  await stage(STAGE_NAMES[3], async () => {
    // Ask the database itself, not the CLI's table: the history table is what "applied" means.
    const r = exec('docker', ['exec', `supabase_db_${PROJECT_ID}`, 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', 'select version from supabase_migrations.schema_migrations order by version'], { timeout: 120_000 })
    if (!r.ok) throw new Error(`could not read the migration history from the database container:\n${r.out.split('\n').slice(-8).join('\n')}`)
    checkMigrationList(r.out)
    await waitFor('the auth service', async () => (await fetch(`${conn.api}/auth/v1/health`, { headers: { apikey: conn.anon } })).ok, { seconds: 90 })
    await waitFor('the REST service', async () => (await fetch(`${conn.api}/rest/v1/exercises?select=key&limit=1`, { headers: { apikey: conn.anon } })).ok, { seconds: 90 })
    await waitFor('the test inbox', async () => (await fetch(`${conn.mail}/api/v1/info`)).ok, { seconds: 60 })
  })

  await stage('5 build the app against this stack and serve it', async () => {
    const dist = join(work, 'dist')
    const build = exec(npxBin, ['--no-install', 'vite', 'build', '--config', 'scripts/integration/vite.config.mjs', '--outDir', dist, '--emptyOutDir'], {
      env: { VITE_SUPABASE_URL: conn.api, VITE_SUPABASE_ANON_KEY: conn.anon }, timeout: 300_000,
    })
    if (!build.ok) throw new Error(`build failed:\n${build.out.split('\n').slice(-15).join('\n')}`)
    background('app', npxBin, ['--no-install', 'vite', 'preview', '--outDir', dist, '--host', '127.0.0.1', '--port', String(APP_PORT), '--strictPort'])
    await waitFor('the app', async () => (await fetch(`http://127.0.0.1:${APP_PORT}/`)).ok, { seconds: 60 })
  })

  const testEnv = () => ({
    IT_API_URL: conn.api, IT_ANON_KEY: conn.anon, IT_SERVICE_KEY: conn.service, IT_MAIL_URL: conn.mail,
    IT_APP_URL: `http://127.0.0.1:${APP_PORT}`, IT_RUN_ID: runId, IT_STATE: join(work, 'state.json'),
    IT_PASSWORD_A: secrets.passwordA, IT_PASSWORD_A2: secrets.passwordA2, IT_PASSWORD_B: secrets.passwordB,
    IT_PASSWORD_C: secrets.passwordC, IT_STUB_PORT: String(STUB_PORT), IT_COACH_TIMINGS: timingsFile,
  })

  /**
   * Where the Edge Functions container can reach this machine. On Linux that is the Supabase network's gateway address,
   * which does not depend on host.docker.internal being defined. IT_STUB_HOST overrides it.
   */
  const stubHost = () => {
    if (process.env.IT_STUB_HOST) return process.env.IT_STUB_HOST
    if (process.platform === 'linux') {
      const r = exec('docker', ['network', 'inspect', `supabase_network_${PROJECT_ID}`, '--format', '{{range .IPAM.Config}}{{.Gateway}} {{end}}'], { timeout: 30_000 })
      const ip = r.ok ? r.out.trim().split(/\s+/).find((x) => /^\d+\.\d+\.\d+\.\d+$/.test(x)) : undefined
      if (ip) return ip
    }
    return 'host.docker.internal'
  }

  /** Serves the real Edge Functions. `ai` adds a placeholder provider whose base URL is a local stub: nothing is listening there except during suite 3, and no request can leave the machine. */
  async function serveFunctions(name, ai) {
    kill(functions)
    if (functions) await functions.exited
    const envFile = join(work, `functions-${name}.env`)
    writeFileSync(envFile, [
      `ALLOWED_ORIGIN=http://127.0.0.1:${APP_PORT}`,
      ...(ai ? ['AI_ENABLED=true', 'AI_SIMULATED=true', 'AI_PROVIDER=anthropic', 'AI_API_KEY=synthetic-placeholder-not-a-key', 'AI_MODEL=synthetic-model', 'AI_RETRIES=0', `AI_TIMEOUT_MS=${FUNCTION_DEADLINE_MS}`, `ANTHROPIC_BASE_URL=http://${stubHost()}:${STUB_PORT}`] : []),
    ].join('\n'))
    functionsLog = join(logDir, `functions-${name}.log`)
    functions = background(`functions-${name}`, npxBin, ['--no-install', 'supabase', 'functions', 'serve', '--env-file', envFile, '--no-verify-jwt'])
    await waitFor('the Edge Functions', async () => {
      if (functions.exitCode !== null) throw new Error(`functions serve exited. Log tail:\n${tail(join(logDir, `functions-${name}.log`))}`)
      for (const fn of ['coach', 'account']) {
        const res = await fetch(`${conn.api}/functions/v1/${fn}`, { method: fn === 'coach' ? 'GET' : 'POST' })
        // Only the function's own 401 proves our code is running, not a gateway or a stale container.
        const body = await res.json().catch(() => ({}))
        if (res.status !== 401 || body.error !== 'unauthorised') return `${fn}: ${res.status}`
      }
      return true
    }, { seconds: 180, every: 2000 })
  }

  const vitest = (file) => {
    const r = exec(process.execPath, [join(root, 'node_modules/vitest/vitest.mjs'), 'run', '--config', 'vitest.integration.config.ts', file], { env: testEnv(), timeout: 900_000 })
    log(r.out.split('\n').slice(-60).join('\n'))
    if (!r.ok) {
      // Redacted like every other log line.
      if (functionsLog) log(`\n-- Edge Function log, last lines --\n${tail(functionsLog, 30)}`)
      throw new Error('see the failing test above')
    }
  }

  await stage('6 serve the real Edge Functions (no AI provider configured)', () => serveFunctions('plain', false))
  await stage('7 real Auth, sync, Coach without a provider', () => vitest('integration/01-auth-and-sync.itest.mjs'))
  await stage('8 restart Edge Functions pointed at a local provider stub (no outbound calls)', () => serveFunctions('ai', true))
  await stage('9 consent, isolation and account deletion', () => vitest('integration/02-functions-and-deletion.itest.mjs'))
  await stage(STAGE_NAMES[9], () => {
    try {
      vitest('integration/03-coach-cancellation.itest.mjs')
    } finally {
      // Preserve observed deltas even if a Stage 10 assertion failed.
      if (existsSync(timingsFile)) {
        try {
          timings = '\n\n' + coachTimingSummary(JSON.parse(readFileSync(timingsFile, 'utf8')))
        } catch {
          throw new Error('Invalid Coach timing report')
        }
      }
    }
    if (!timings) throw new Error('Missing Coach timing report')
  })
  await stage(STAGE_NAMES[10], async () => {
    // The same script that checks a real provider. Here the functions were started with AI_SIMULATED=true, so the
    // gateway reports a declared simulation and the verdict can only be SIMULATED, never a live one, whatever the
    // model is called. It needs no confirmation. The stub answers at once; nothing leaves the machine.
    const { createProviderStub } = await import('../../integration/provider-stub.mjs')
    const stub = createProviderStub()
    stub.setMode('answer')
    await stub.listen(STUB_PORT)
    try {
      // Asynchronous on purpose: the stub answers from this process, so a blocking spawn would starve it.
      const r = await new Promise((resolve) => {
        const child = spawn(process.execPath, [join(root, 'scripts/e2e/live-smoke.mjs')], {
          cwd: root,
          env: {
            ...process.env,
            APP_URL: `http://127.0.0.1:${APP_PORT}`, SUPABASE_URL: conn.api, SUPABASE_ANON_KEY: conn.anon, SUPABASE_SERVICE_ROLE_KEY: conn.service,
            OUT_DIR: join(logDir, 'live-smoke'), LIVE_SMOKE_LEDGER: join(work, 'ledger.json'), CHROMIUM_PATH: process.env.IT_CHROMIUM_PATH ?? '',
            LIVE_SMOKE_CONFIRM: '', LIVE_SMOKE_ALLOW_PAID: '',
          },
        })
        let out = ''
        child.stdout.on('data', (c) => { out += c })
        child.stderr.on('data', (c) => { out += c })
        const timer = setTimeout(() => child.kill(), 300_000)
        child.on('close', (code) => { clearTimeout(timer); resolve({ ok: code === 0, out }) })
      })
      log(r.out.split('\n').slice(-30).join('\n'))
      if (!r.ok) throw new Error('live smoke test failed (see above)')
      const verdict = JSON.parse(readFileSync(join(logDir, 'live-smoke', 'results.json'), 'utf8'))
      if (verdict.state !== 'SIMULATED') throw new Error(`the local stub run's verdict was ${verdict.state}, expected SIMULATED`)
      if (verdict.evidence?.requestId !== 'req_stub_synthetic') throw new Error('the stub\'s request id did not reach the verdict')
      if (stub.count.answered !== 1) throw new Error(`expected exactly one provider call, saw ${stub.count.answered}`)
    } finally {
      await stub.close()
    }
  })
}

let failed = false
try {
  await main()
} catch (e) {
  failed = true
  if (!(e instanceof StageError)) log(`Unexpected error: ${e.message}`)
} finally {
  log('\n== cleanup')
  for (const c of children) kill(c)
  if (started && !preflightOnly) exec(npxBin, ['--no-install', 'supabase', 'stop', '--no-backup', '--project-id', 'fitnessapp-integration'], { timeout: 180_000 })
  rmSync(work, { recursive: true, force: true })
  if (!preflightOnly) for (const n of STAGE_NAMES) if (!stages.some((s) => s.name === n)) stages.push({ name: n, status: 'skipped' })
  const table = redact([summary(stages), ...portProblems].join('\n\n') + timings)
  log(`\n${table}\n`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Integration run\n\n${table}\n`)
  writeFileSync(join(logDir, 'summary.md'), `${table}\n`)
  log(failed ? 'RESULT: FAILED' : 'RESULT: PASSED')
  process.exitCode = failed ? 1 : 0
}
