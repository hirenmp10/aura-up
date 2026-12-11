// Suite 3: stopping a Coach answer. The real Coach screen talks to the real Edge Function, which talks to a local provider stub
// that holds its response open. Synthetic account, no external AI call. Every wait is an event with a time limit.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createProviderStub, STUB_ANSWER } from './provider-stub.mjs'
import {
  admin, cfg, closeBrowser, emails, GREETING, finishOnboarding, login, newProfile, savedState, skipIntro, step,
} from './helpers.mjs'

const stub = createProviderStub()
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
  await stub.close()
  await context.close()
  await closeBrowser()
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

  it('Stop cancels the provider request, ends the loading state and saves no reply', async () => {
    const stoppedAt = Date.now()
    await step(page, 'press Stop', () => page.getByRole('button', { name: 'Stop' }).click())
    await step(page, 'loading ends', async () => {
      await page.getByText('Thinking…').waitFor({ state: 'detached', timeout: 10_000 })
      await page.getByRole('alert').filter({ hasText: 'Stopped.' }).waitFor({ timeout: 10_000 })
    })
    // The function must pass the cancellation on: the provider sees its connection close before any answer.
    const uiMs = Date.now() - stoppedAt
    // Diagnostic wait: long enough to tell "never cancelled" from "cancelled late by the function's own 30 s deadline".
    const abortedAfter = await stub.wait('aborted', 1, 45_000).then(() => Date.now() - stoppedAt, () => null)
    console.log(`timing: UI left loading ${uiMs} ms after Stop; provider connection closed ${abortedAfter === null ? 'never (45 s)' : `${abortedAfter} ms after Stop`}`)
    expect(abortedAfter, 'the provider request was never cancelled').not.toBeNull()
    expect(abortedAfter, 'the provider request was only cancelled by the function deadline, not by Stop').toBeLessThan(10_000)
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
