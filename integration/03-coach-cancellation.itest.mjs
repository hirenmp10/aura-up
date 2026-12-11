// Suite 3: stopping a Coach answer. The real Coach screen talks to the real Edge Function, which talks to a local provider stub
// that holds its response open. Synthetic account, no external AI call. Every wait is an event with a time limit.
//
// Stop sends an explicit cancel (the browser's disconnect does not reach the function through Supabase's local gateway).
// The function keeps its default 30 s deadline here, so a provider call closed within seconds can only be a real cancel.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createProviderStub, STUB_ANSWER } from './provider-stub.mjs'
import {
  admin, callFunction, cfg, closeBrowser, emails, GREETING, finishOnboarding, login, newProfile, savedState, signedIn, skipIntro, step,
} from './helpers.mjs'

const stub = createProviderStub()
const { context, page } = await newProfile()
const QUESTION_1 = 'tell me about foam rolling for beginners'
const QUESTION_2 = 'tell me about stretching routines'
let userId
let otherUserId
const CANCEL_WITHIN_MS = 5000 // one 1 s check plus the cancel request itself, with CI headroom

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
  await stub.close()
  await context.close()
  await closeBrowser()
  if (userId) await admin.auth.admin.deleteUser(userId)
  if (otherUserId) await admin.auth.admin.deleteUser(otherUserId)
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
    await step(page, 'AI connected', () => page.getByTestId('coach-mode').filter({ hasText: 'Connected:' }).waitFor())
  })

  it('sends a question and the provider receives it', async () => {
    stub.setMode('hold')
    await step(page, 'ask', () => ask(QUESTION_1))
    await stub.wait('received', 1, 30_000)
    await step(page, 'loading state', async () => {
      await page.getByText('Thinking…').waitFor()
      await page.getByRole('button', { name: 'Stop' }).waitFor()
    })
  })

  it('another signed-in user cannot stop this request, and an unknown id is harmless', async () => {
    // Account D has a one-off random password that is never logged or kept.
    const password = crypto.randomUUID()
    const { data, error } = await admin.auth.admin.createUser({ email: emails.d, password, email_confirm: true })
    if (error) throw new Error(`creating account D failed: ${error.code ?? error.message}`)
    otherUserId = data.user.id
    const other = await signedIn(emails.d, password)
    const { data: rows } = await admin.from('ai_requests').select('request_id').eq('user_id', userId)
    expect(rows?.length, 'the running request should be registered').toBe(1)
    // Diagnostic (run 9): which requests to the function succeed while the stub is holding one? Statuses only.
    const probe = async (label, token, opts = {}) => {
      const r = await callFunction('coach', { token, ...opts })
      console.log(`probe ${label}: ${r.status} ${JSON.stringify(r.body).slice(0, 120)}`)
      return r
    }
    const owner = await signedIn(emails.c, cfg.passwordC)
    await probe('owner GET', owner.token, { method: 'GET' })
    await probe('owner cancel (unknown id)', owner.token, { body: { version: 1, cancel: crypto.randomUUID() } })
    await probe('other GET', other.token, { method: 'GET' })
    await probe('other cancel (unknown id)', other.token, { body: { version: 1, cancel: crypto.randomUUID() } })
    const stopOther = await callFunction('coach', { token: other.token, body: { version: 1, cancel: rows[0].request_id } })
    expect(stopOther).toEqual({ status: 200, body: { cancelled: true } })
    const unknown = await callFunction('coach', { token: other.token, body: { version: 1, cancel: crypto.randomUUID() } })
    expect(unknown).toEqual({ status: 200, body: { cancelled: true } })
    await page.waitForTimeout(2500) // longer than two checks of the running call
    expect(stub.count.aborted, 'someone else’s stop must not cancel this call').toBe(0)
    expect(await page.getByText('Thinking…').count()).toBe(1)
  })

  it('Stop ends the loading state at once, cancels the provider call, and saves no reply', async () => {
    const stoppedAt = Date.now()
    await step(page, 'press Stop', () => page.getByRole('button', { name: 'Stop' }).click())
    await step(page, 'loading ends', async () => {
      await page.getByText('Thinking…').waitFor({ state: 'detached', timeout: 10_000 })
      await page.getByRole('alert').filter({ hasText: 'Stopped.' }).waitFor({ timeout: 10_000 })
    })
    const uiMs = Date.now() - stoppedAt
    expect(uiMs, 'the loading state should end right after Stop').toBeLessThan(3000)
    // The function must pass the cancellation on: the provider sees its connection close long before the 30 s deadline.
    const closedAfter = await stub.wait('aborted', 1, 15_000).then(() => Date.now() - stoppedAt, () => null)
    console.log(`timing: UI left loading ${uiMs} ms after Stop; provider connection closed ${closedAfter === null ? 'never (15 s)' : `${closedAfter} ms after Stop`}`)
    expect(closedAfter, 'the provider call was not cancelled by Stop').not.toBeNull()
    expect(closedAfter, 'cancellation took as long as the deadline would').toBeLessThan(CANCEL_WITHIN_MS)
    expect(stub.count).toMatchObject({ received: 1, aborted: 1, answered: 0, expired: 0 })

    // A late reply would arrive within moments of the abort: give it a short, fixed window, then look.
    await page.waitForTimeout(1500)
    const messages = await coachMessages()
    expect(messages.filter((m) => m.role === 'user').map((m) => m.text)).toEqual([QUESTION_1])
    expect(messages.filter((m) => m.role === 'coach')).toEqual([])
    expect(await page.getByText(STUB_ANSWER).count()).toBe(0)
    expect(await page.getByText('AI answer', { exact: true }).count()).toBe(0)
  })

  it('lets the user send another message, which gets a normal answer', async () => {
    stub.setMode('answer')
    await step(page, 'ask again', async () => {
      expect(await page.getByRole('button', { name: 'Send', exact: true }).isDisabled()).toBe(true) // empty draft
      await ask(QUESTION_2)
    })
    await stub.wait('answered', 1, 30_000)
    await step(page, 'answer shown', () => page.getByText(STUB_ANSWER).waitFor({ timeout: 15_000 }))
    expect(await page.getByText('AI answer', { exact: true }).count()).toBe(1)
    expect(await page.getByText('Thinking…').count()).toBe(0)

    const messages = await coachMessages()
    expect(messages.filter((m) => m.role === 'user').map((m) => m.text)).toEqual([QUESTION_1, QUESTION_2])
    const replies = messages.filter((m) => m.role === 'coach')
    expect(replies.map((m) => [m.source, m.text])).toEqual([['ai', STUB_ANSWER]])
    expect(stub.count).toMatchObject({ received: 2, aborted: 1, answered: 1, expired: 0 })
  })
})
