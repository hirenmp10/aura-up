// Real local gateway and synthetic accounts. All event times, including browser
// notifications, are stamped in this Node process, never in the page or Deno.
import { writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { setTimeout as delay } from 'node:timers/promises'
import { FUNCTION_DEADLINE_MS, nearDeadline, promptAbort } from '../scripts/integration/lib.mjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createProviderStub, STUB_ANSWER } from './provider-stub.mjs'
import {
  admin, callFunction, cfg, closeBrowser, coachRequest, emails, GREETING, finishOnboarding,
  login, newProfile, savedState, signedIn, skipIntro, step,
} from './helpers.mjs'

const stub = createProviderStub({ holdLimitMs: 2 * FUNCTION_DEADLINE_MS })
const timings = {}
let owner
let otherId
const { context, page } = await newProfile()
const QUESTION_1 = 'tell me about foam rolling for beginners'
const QUESTION_2 = 'tell me about stretching routines'
let userId

const coachMessages = async () => {
  const saved = await savedState(page)
  return (saved?.state.coach.conversations ?? []).flatMap((c) => c.messages)
}
const ask = async (text) => {
  await page.getByLabel('Ask the coach').fill(text)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
}

beforeAll(async () => {
  await stub.listen(cfg.stubPort)
})
afterAll(async () => {
  writeFileSync(process.env.IT_COACH_TIMINGS, JSON.stringify(timings))
  await stub.close()
  await context.close()
  await closeBrowser()
  if (otherId) await admin.auth.admin.deleteUser(otherId)
  if (userId) await admin.auth.admin.deleteUser(userId)
})

describe('stopping a Coach answer through the real function', () => {
  it('has a signed-in synthetic account that has allowed the AI', async () => {
    const { data, error } = await admin.auth.admin.createUser({ email: emails.c, password: cfg.passwordC, email_confirm: true })
    if (error) throw new Error(`creating account C failed: ${error.code ?? error.message}`)
    userId = data.user.id
    await step(page, 'sign in', async () => {
      await login(page, emails.c, cfg.passwordC)
      await page.getByRole('button', { name: 'Get started' }).or(page.getByText(GREETING).first()).first().waitFor()
      if (await page.getByRole('button', { name: 'Get started' }).isVisible()) await finishOnboarding(page, 'Account C')
    })
    await step(page, 'allow the AI', async () => {
      await page.goto(`${cfg.app}/coach`)
      await skipIntro(page)
      await page.getByRole('button', { name: 'Privacy', exact: true }).click()
      await page.getByRole('switch', { name: 'Allow an external AI service' }).click()
      await page.getByRole('switch', { name: 'Allow an external AI service' }).and(page.locator('[aria-checked=true]')).waitFor()
      await page.getByRole('button', { name: 'Close' }).click()
    })
    // The consent record must be on the server before the function will answer.
    await expect.poll(async () => {
      const { data: rows } = await admin.from('ai_consent_records').select('granted').eq('user_id', userId)
      return rows?.at(-1)?.granted
    }, { timeout: 15_000, interval: 250 }).toBe(true)
    owner = await signedIn(emails.c, cfg.passwordC)
    await step(page, 'AI connected', () => page.getByTestId('coach-mode').filter({ hasText: 'Connected · AI handles open questions' }).waitFor())
  })

  it('keeps a no-Stop control open until the gateway returns its 30 s timeout', async () => {
    const [reply] = await Promise.all([
      callFunction('coach', { token: owner.token, body: { ...coachRequest(QUESTION_1), requestId: crypto.randomUUID() } }),
      stub.wait('aborted', 1, FUNCTION_DEADLINE_MS + 20_000),
    ])
    timings.control = stub.times.aborted[0] - stub.times.received[0]
    expect(stub.count).toEqual({ received: 1, aborted: 1, answered: 0, expired: 0 })
    expect([reply.status, reply.body.error]).toEqual([504, 'timeout'])
    expect(nearDeadline(timings.control), 'control close outside 27–33 seconds').toBe(true)
  })

  it('stops the UI and independently cancels the held provider call through the owner RPC', async () => {
    // The control has ended. Only one request can be in flight at the stub.
    const base = { ...stub.count }
    const stop = page.getByRole('button', { name: 'Stop', exact: true })
    const rpcDone = Promise.withResolvers()
    let stoppedAt
    let questionId
    let rpcRequest
    let coachPosts = 0
    let rpcPosts = 0
    await page.exposeFunction('recordStopClick', () => { stoppedAt = performance.now() })
    const onRequest = (request) => {
      if (request.method() !== 'POST') return
      const path = new URL(request.url()).pathname
      if (path === '/functions/v1/coach') {
        coachPosts++
        questionId = request.postDataJSON()?.requestId
      }
      if (path === '/rest/v1/rpc/ai_cancel_own_request') {
        rpcPosts++
        rpcRequest = request
      }
    }
    const outcome = (request, ok) => {
      if (request !== rpcRequest) return
      timings.stopToRpc = performance.now() - stoppedAt
      timings.rpc = ok ? 'ok' : 'failed'
      rpcDone.resolve()
    }
    const onResponse = (response) => outcome(response.request(), response.ok())
    const onFailure = (request) => outcome(request, false)
    page.on('request', onRequest)
    page.on('response', onResponse)
    page.on('requestfailed', onFailure)
    try {
      await step(page, 'ask', () => ask(QUESTION_1))
      await stub.wait('received', base.received + 1, 20_000)
      const receipt = stub.times.received[base.received]
      await page.getByText('Thinking…').waitFor({ timeout: 5000 })
      await stop.evaluate((button) => button.addEventListener('click', () => window.recordStopClick(), { capture: true, once: true }))
      await delay(Math.max(0, receipt + 2000 - performance.now()))
      expect(stub.count.aborted).toBe(base.aborted)
      // Arm all observers before clicking. Keep a deadline close for diagnosis
      // even when the RPC or UI fails. Each outcome is asserted independently.
      const observed = Promise.allSettled([
        page.waitForFunction(() => !document.body.innerText.includes('Thinking…') &&
          [...document.querySelectorAll('[role=alert]')].some((el) => el.innerText === 'Stopped.'),
          undefined, { timeout: 10_000 }).then(() => { timings.stopToUi = performance.now() - stoppedAt }),
        stub.wait('aborted', base.aborted + 1, FUNCTION_DEADLINE_MS + 5000),
        Promise.race([rpcDone.promise, delay(10_000, null, { ref: false })]),
      ])
      await stop.click({ timeout: 5000 })
      await observed
      const closed = stub.times.aborted[base.aborted]
      timings.receiptToStop = stoppedAt - receipt
      timings.stopToAbort = closed - stoppedAt
      timings.receiptToAbort = closed - receipt

      expect.soft(timings.stopToUi, 'UI did not leave loading and show Stopped. within 3 s').toBeLessThan(3000)
      expect.soft(coachPosts, 'Stop must not post to Coach again').toBe(1)
      expect.soft(rpcPosts).toBe(1)
      expect.soft(timings.rpc).toBe('ok')
      expect.soft(timings.stopToRpc).toBeGreaterThanOrEqual(0)
      expect.soft(!!questionId && rpcRequest?.postDataJSON()?.p_request === questionId, 'RPC must target this question').toBe(true)
      expect(stub.count).toEqual({ received: base.received + 1, aborted: base.aborted + 1, answered: base.answered, expired: base.expired })
      expect(promptAbort(timings), 'expected Stop at ~2 s, close within 3 s of Stop and under 10 s from receipt').toBe(true)
    } finally {
      page.off('request', onRequest)
      page.off('response', onResponse)
      page.off('requestfailed', onFailure)
    }

    // A late reply would arrive within moments of the abort: give it a short, fixed window, then look.
    await page.waitForTimeout(1500)
    const messages = await coachMessages()
    expect(messages.filter((m) => m.role === 'user').map((m) => m.text)).toEqual([QUESTION_1])
    expect(messages.filter((m) => m.role === 'coach')).toEqual([])
    expect(await page.getByText(STUB_ANSWER).count()).toBe(0)
    expect(await page.getByText(/AI answer/).count()).toBe(0)
  })

  it('lets the user send another message, which gets a normal answer', async () => {
    stub.setMode('answer')
    await step(page, 'ask again', async () => {
      expect(await page.getByRole('button', { name: 'Send', exact: true }).isDisabled()).toBe(true) // empty draft
      await ask(QUESTION_2)
    })
    await stub.wait('answered', 1, 30_000)
    await step(page, 'answer shown', () => page.getByText(STUB_ANSWER).waitFor({ timeout: 15_000 }))
    // Stage 8 declares the stub as a simulation (AI_SIMULATED=true), so the app must say so.
    expect(await page.getByText(/^Simulated AI answer \(test stand-in\) · synthetic-model(?: · ref ….{8})?$/).count()).toBe(1)
    expect(await page.getByText('Thinking…').count()).toBe(0)

    const messages = await coachMessages()
    expect(messages.filter((m) => m.role === 'user').map((m) => m.text)).toEqual([QUESTION_1, QUESTION_2])
    const replies = messages.filter((m) => m.role === 'coach')
    expect(replies.map((m) => [m.source, m.text])).toEqual([['ai', STUB_ANSWER]])
    expect(stub.count).toEqual({ received: 3, aborted: 2, answered: 1, expired: 0 })
  })

  it('isolates a second account using the same UUID before and during an owner request', async () => {
    const password = crypto.randomUUID()
    const { data, error } = await admin.auth.admin.createUser({ email: emails.d, password, email_confirm: true })
    if (error) throw new Error('creating the second synthetic account failed')
    otherId = data.user.id
    const other = await signedIn(emails.d, password)
    const requestId = crypto.randomUUID()
    const cancel = async (account) => {
      const { error } = await account.client.rpc('ai_cancel_own_request', { p_request: requestId })
      expect(error === null, 'authenticated cancellation RPC failed').toBe(true)
    }
    const flag = async (account) => {
      const { data, error } = await admin.rpc('ai_request_cancelled', { p_user: account.id, p_request: requestId })
      if (error) throw new Error('reading the cancellation flag failed')
      return data
    }
    stub.setMode('hold')
    await cancel(other)
    expect(await flag(other)).toBe(true)
    const base = { ...stub.count }
    // No browser disconnect here. Only the owner's flag can end this call early.
    const held = callFunction('coach', { token: owner.token, body: { ...coachRequest(QUESTION_1), requestId } }).catch(() => null)
    await stub.wait('received', base.received + 1, 20_000)
    await cancel(other)
    await delay(2100) // allow two polling intervals
    expect(await flag(owner)).toBe(false)
    expect(stub.count.aborted).toBe(base.aborted)
    const stopAt = performance.now()
    await cancel(owner)
    await stub.wait('aborted', base.aborted + 1, 5000)
    expect(stub.times.aborted[base.aborted] - stopAt).toBeLessThanOrEqual(3000)
    const reply = await held
    expect([reply?.status, reply?.body.error]).toEqual([499, 'cancelled'])
    expect(stub.count).toEqual({ received: base.received + 1, aborted: base.aborted + 1, answered: base.answered, expired: base.expired })
  })
})
