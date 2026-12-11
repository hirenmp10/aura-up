// Diagnostic suite, NOT wired into the workflow (it was run once, as run 10; see PROJECT_HANDOVER.md). Run it by adding it to the stages.
// Question: (run 10) does a held Coach request delay other requests, and does that follow the session, the account,
// or whichever account holds the request? Synthetic accounts, API only, local provider stub, no external AI call.
// Nothing here asserts the answer: it records timings and prints a table. Tokens and passwords are never printed.
import { afterAll, describe, expect, it } from 'vitest'
import { createProviderStub } from './provider-stub.mjs'
import { admin, cfg, coachRequest, emails, signedIn } from './helpers.mjs'

const stub = createProviderStub()
const PROBE_TIMEOUT_MS = 8000 // well below the 30 s function deadline
const DEADLINE_MS = 30_000
const created = []
const table = []
const holding = () => stub.count.received - stub.count.aborted - stub.count.answered - stub.count.expired

async function account(email) {
  const password = crypto.randomUUID() // one-off, never logged
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw new Error(`creating ${email} failed: ${error.code ?? error.message}`)
  created.push(data.user.id)
  const first = await signedIn(email, password)
  const { error: consent } = await first.client.from('ai_consent_records').insert({ user_id: first.id, version: 1, granted: true })
  if (consent) throw new Error(`consent insert failed: ${consent.code ?? consent.message}`)
  const fresh = await signedIn(email, password) // a second, separate session of the same account
  return { id: first.id, first: first.token, fresh: fresh.token }
}

/** One request to the function with a hard client-side timeout. Records time since `t0`, outcome and the stub's state. */
async function probe(label, token, t0, { method = 'GET', body } = {}) {
  const started = Date.now() - t0
  const correlation = crypto.randomUUID()
  let outcome
  let platformId = ''
  try {
    const res = await fetch(`${cfg.api}/functions/v1/coach`, {
      method, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'x-correlation-id': correlation },
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    })
    platformId = res.headers.get('sb-request-id') ?? res.headers.get('x-request-id') ?? ''
    await res.text()
    outcome = String(res.status)
  } catch (e) {
    outcome = e?.name === 'TimeoutError' ? `timeout ${PROBE_TIMEOUT_MS} ms` : `error ${e?.name ?? ''}`
  }
  const row = { label, startedAt: started, endedAt: Date.now() - t0, outcome, stubStillHolding: holding() > 0, correlation: correlation.slice(0, 8), platformId: platformId.slice(0, 8) }
  table.push(row)
  return row
}

/** Start a held request as `holder`. Resolves when the stub has it. */
async function hold(holder, requestId) {
  const base = stub.count.received
  const outcome = { status: 'open', endedAt: null }
  const t0 = Date.now()
  const done = fetch(`${cfg.api}/functions/v1/coach`, {
    method: 'POST', signal: AbortSignal.timeout(DEADLINE_MS + 15_000),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${holder.first}` },
    body: JSON.stringify({ ...coachRequest('tell me about foam rolling for beginners'), requestId }),
  }).then(async (r) => { await r.text(); outcome.status = String(r.status) }, (e) => { outcome.status = `error ${e?.name ?? ''}` })
    .finally(() => { outcome.endedAt = Date.now() - t0 })
  await stub.wait('received', base + 1, 20_000)
  return { t0: Date.now(), done, outcome, base, requestT0: t0 }
}

async function round(name, holder, other) {
  const requestId = crypto.randomUUID()
  const held = await hold(holder, requestId)
  const { t0 } = held
  // Timestamp the provider-side close the moment it happens, whatever step is running then.
  const closedAt = stub.wait('aborted', stub.count.aborted + 1, DEADLINE_MS + 10_000).then(() => Date.now() - t0, () => null)
  table.push({ label: `${name}: stub signalled the held request`, startedAt: 0, endedAt: 0, outcome: 'held', stubStillHolding: holding() > 0, correlation: '', platformId: '' })

  // Read-only GET batch, all three at once, from tokens acquired before the hold.
  await Promise.all([
    probe(`${name}: holder, original session, GET`, holder.first, t0),
    probe(`${name}: holder, fresh session, GET`, holder.fresh, t0),
    probe(`${name}: other account, GET`, other.first, t0),
  ])

  // Cancellation checks, kept apart from the GET batch.
  const strangerCancel = await probe(`${name}: other account cancels the real request id`, other.first, t0, { method: 'POST', body: { version: 1, cancel: requestId } })
  const stillOpenAfterStranger = holding() > 0
  const stopAt = Date.now() - t0
  const ownerCancel = await probe(`${name}: holder cancels (Stop)`, holder.first, t0, { method: 'POST', body: { version: 1, cancel: requestId } })
  const closedAfter = await closedAt
  await held.done
  const kind = closedAfter === null ? 'never' : closedAfter < DEADLINE_MS - 3000 ? 'closed by cancel' : 'closed by deadline'
  table.push({ label: `${name}: provider connection after Stop (stop sent at ${stopAt} ms)`, startedAt: stopAt, endedAt: closedAfter ?? -1, outcome: kind, stubStillHolding: holding() > 0, correlation: '', platformId: '' })
  table.push({ label: `${name}: held request's own response`, startedAt: 0, endedAt: held.outcome.endedAt, outcome: held.outcome.status, stubStillHolding: holding() > 0, correlation: '', platformId: '' })
  return { strangerCancelStatus: strangerCancel.outcome, stillOpenAfterStranger, ownerCancelStatus: ownerCancel.outcome, kind }
}

afterAll(async () => {
  await stub.close()
  for (const id of created) await admin.auth.admin.deleteUser(id)
  console.log('\nHOLD DIAGNOSTICS (times in ms since the stub signalled the held request)')
  console.log('| step | start | end | outcome | stub still holding at end | correlation | platform id |')
  console.log('| --- | --- | --- | --- | --- | --- | --- |')
  for (const r of table) console.log(`| ${r.label} | ${r.startedAt} | ${r.endedAt} | ${r.outcome} | ${r.stubStillHolding} | ${r.correlation} | ${r.platformId} |`)
})

describe('a held request and other requests to the same function', () => {
  it('records timings for both holders', async () => {
    await stub.listen(cfg.stubPort)
    stub.setMode('hold')
    const c = await account(emails.c)
    const d = await account(emails.d)
    const a = await round('C holds', c, d)
    const b = await round('D holds', d, c)
    console.log(`summary: ${JSON.stringify({ a, b })}`)
    expect(table.length).toBeGreaterThan(0) // diagnostic only: the table above is the result
  }, 180_000)
})
