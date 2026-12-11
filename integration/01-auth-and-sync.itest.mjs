// Suite 1: real Supabase Auth through the UI, a grouped workout synced to a second profile, and the Coach with no provider.
// Steps run in order and stop at the first failure (see vitest.integration.config.ts).
import { afterAll, describe, expect, it } from 'vitest'
import {
  admin, callFunction, closeBrowser, coachRequest, cfg, emails, finishOnboarding, login, logout, mailbox, newProfile, rejectedSignIn,
  rowsOwnedBy, savedState, shape, signedIn, skipIntro, state, step,
} from './helpers.mjs'

const first = await newProfile()
const second = await newProfile()
let firstShape

afterAll(async () => {
  await first.context.close()
  await second.context.close()
  await closeBrowser()
})

describe('real Auth', () => {
  it('signs up and is told to check email', async () => {
    const { page } = first
    await mailbox.clear()
    await step(page, 'sign up', async () => {
      await page.goto(`${cfg.app}/auth/signup`)
      await skipIntro(page)
      await page.getByLabel('Email').fill(emails.a)
      await page.getByLabel('Password', { exact: true }).fill(cfg.passwordA)
      await page.getByLabel('Confirm password', { exact: true }).fill(cfg.passwordA)
      await page.getByRole('button', { name: 'Sign up', exact: true }).click()
      await page.waitForURL('**/auth/verify')
    })
  })

  it('does not let an unverified account sign in', async () => {
    const error = await rejectedSignIn(emails.a, cfg.passwordA)
    expect(error?.code).toBe('email_not_confirmed')
  })

  it('opens the verification link from the test inbox and lands signed in', async () => {
    const { page } = first
    const link = await mailbox.link(emails.a, /confirm|verif/i)
    await step(page, 'open verification link', async () => {
      await page.goto(link)
      await page.getByRole('button', { name: 'Get started' }).waitFor()
    })
    const { data } = await admin.auth.admin.listUsers({ perPage: 200 })
    const user = data.users.find((u) => u.email === emails.a)
    expect(user?.email_confirmed_at).toBeTruthy()
    state.write({ aId: user.id })
  })

  it('signs in with the password after logging out', async () => {
    const { page } = first
    await step(page, 'onboarding', () => finishOnboarding(page, 'Account A'))
    await step(page, 'log out', () => logout(page))
    await step(page, 'sign in', async () => {
      await login(page, emails.a, cfg.passwordA)
      await page.getByText(/Good (morning|afternoon|evening)/i).waitFor()
    })
  })

  it('requests a password reset and opens the emailed link', async () => {
    const { page } = first
    await mailbox.clear()
    await step(page, 'log out', () => logout(page))
    await step(page, 'request reset', async () => {
      await page.goto(`${cfg.app}/auth/forgot`)
      await page.getByLabel('Email').fill(emails.a)
      await page.getByRole('button', { name: 'Send reset link' }).click()
      await page.getByText('a reset link has been sent').waitFor()
    })
    const link = await mailbox.link(emails.a, /reset|recover/i)
    await step(page, 'open reset link', async () => {
      await page.goto(link)
      await page.getByRole('heading', { name: 'New password' }).waitFor()
    })
  })

  it('sets a new password; the new one works and the old one is rejected', async () => {
    const { page } = first
    await step(page, 'set new password', async () => {
      await page.getByLabel('New password', { exact: true }).fill(cfg.passwordA2)
      await page.getByLabel('Confirm password', { exact: true }).fill(cfg.passwordA2)
      await page.getByRole('button', { name: 'Update password' }).click()
      await page.getByText('Your password has been updated.').waitFor()
    })
    expect((await rejectedSignIn(emails.a, cfg.passwordA))?.code).toBe('invalid_credentials')
    expect(await rejectedSignIn(emails.a, cfg.passwordA2)).toBeNull()
    // The same in the browser.
    await step(page, 'log out', () => logout(page))
    await step(page, 'old password refused', async () => {
      await login(page, emails.a, cfg.passwordA)
      await page.getByRole('alert').filter({ hasText: 'incorrect' }).waitFor()
    })
    await step(page, 'new password accepted', async () => {
      await login(page, emails.a, cfg.passwordA2)
      await page.getByText(/Good (morning|afternoon|evening)/i).waitFor()
    })
  })
})

describe('grouped workout through real sync', () => {
  it('saves a superset with a timed set and finishes it', async () => {
    const { page } = first
    await step(page, 'build workout', async () => {
      await page.goto(`${cfg.app}/builder`)
      await page.getByRole('button', { name: 'Create', exact: true }).click()
      await page.getByLabel('Name', { exact: true }).fill('Integration circuit')
      for (const name of ['Plank', 'Push-Up', 'Dumbbell Curl']) {
        await page.getByRole('button', { name: 'Add exercise' }).click()
        const dialog = page.getByRole('dialog').last()
        await dialog.locator('input[type=search]').fill(name)
        await dialog.locator('li button').filter({ has: page.getByText(name, { exact: true }) }).first().click()
        await dialog.waitFor({ state: 'detached' }).catch(() => {})
      }
      // Push-Up joins Plank as a superset; the curl stays on its own.
      await page.getByRole('button', { name: 'Superset with the exercise above' }).first().click()
      for (const [label, value] of [['Plank sets', '1'], ['Plank Seconds', '5'], ['Push-Up sets', '1'], ['Dumbbell Curl sets', '1']]) await page.getByLabel(label, { exact: true }).fill(value)
      await page.getByRole('button', { name: 'Save workout' }).click()
    })
    await step(page, 'do the workout', async () => {
      await page.getByRole('button', { name: 'Start', exact: true }).first().click()
      await page.getByRole('button', { name: /Time set 1/ }).first().click()
      await page.waitForTimeout(6500)
      await page.getByRole('button', { name: 'Mark Push-Up set 1 done' }).click()
      await page.getByRole('button', { name: 'Mark Dumbbell Curl set 1 done' }).click()
      await page.getByRole('button', { name: 'Finish' }).click()
      await page.getByText(/saved to your history/i).waitFor()
    })
    const local = await savedState(page)
    firstShape = shape(local.state.workouts.at(-1))
    expect(firstShape.order).toEqual(['plank', 'pushup', 'curl'])
    expect(firstShape.linked).toEqual([false, true, false])
    expect(firstShape.plankSeconds).toEqual([5])
  })

  it('reaches the real database with order, grouping and the timed set intact', async () => {
    const { aId } = state.read()
    let rows = []
    for (let i = 0; i < 30 && rows.length < 3; i++) {
      const { data, error } = await admin.from('exercise_sets').select('exercise_key, exercise_order, reps, linked').eq('user_id', aId).order('exercise_order')
      if (error) throw new Error(`reading exercise_sets failed: ${error.code ?? error.message}`)
      rows = data
      if (rows.length < 3) await new Promise((r) => setTimeout(r, 1000))
    }
    expect(rows.map((r) => r.exercise_key)).toEqual(['plank', 'pushup', 'curl'])
    expect(rows.map((r) => !!r.linked)).toEqual([false, true, false])
    expect(rows[0].reps).toBe(5)
  })

  it('opens the same account in a second browser profile and shows the same workout', async () => {
    const { page } = second
    await step(page, 'sign in on the second profile', async () => {
      await login(page, emails.a, cfg.passwordA2)
      await page.getByText(/Good (morning|afternoon|evening)/i).waitFor()
    })
    let remote
    await expect.poll(async () => (remote = (await savedState(page))?.state.workouts.find((w) => w.name === 'Integration circuit')), { timeout: 30_000, interval: 1000 }).toBeTruthy()
    expect(shape(remote)).toEqual(firstShape)
    await step(page, 'history', async () => {
      await page.goto(`${cfg.app}/progress`)
      await page.getByRole('button', { name: 'workouts', exact: true }).click()
      await page.locator('button[aria-expanded]').filter({ hasText: 'Integration circuit' }).click()
      await page.getByText('Superset A').waitFor()
    })
  })
})

describe('Coach function, real runtime, no provider configured', () => {
  it('rejects a missing and an invalid token', async () => {
    expect((await callFunction('coach', { body: coachRequest() })).body.error).toBe('unauthorised')
    const bad = await callFunction('coach', { token: 'not.a.token', body: coachRequest() })
    expect([bad.status, bad.body.error]).toEqual([401, 'unauthorised'])
  })

  it('says it is not configured and does not answer', async () => {
    const { token } = await signedIn(emails.a, cfg.passwordA2)
    expect((await callFunction('coach', { token, method: 'GET' })).body).toEqual({ configured: false })
    const post = await callFunction('coach', { token, body: coachRequest() })
    expect([post.status, post.body.error]).toEqual([503, 'not_configured'])
  })

  it('leaves the app on offline answers', async () => {
    const { page } = second
    await page.goto(`${cfg.app}/coach`)
    await page.getByText(/Offline.*rule-based/i).first().waitFor()
  })
})

describe('synthetic account B exists for the isolation checks', () => {
  it('is created confirmed through the admin API', async () => {
    const { data, error } = await admin.auth.admin.createUser({ email: emails.b, password: cfg.passwordB, email_confirm: true })
    if (error) throw new Error(`creating account B failed: ${error.code ?? error.message}`)
    state.write({ bId: data.user.id })
    const b = await signedIn(emails.b, cfg.passwordB)
    const { error: insertError } = await b.client.from('hydration_logs').insert({ user_id: b.id, client_id: 'it-b-water', logged_on: '2026-12-11', amount_ml: 250 })
    expect(insertError).toBeNull()
    expect((await rowsOwnedBy(b.id)).hydration_logs).toBe(1)
  })
})
