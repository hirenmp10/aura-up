// Suite 1: real Auth, grouped workout sync, database-backed video review and the Coach with no provider.
// Steps run in order and stop at the first failure (see vitest.integration.config.ts).
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { clipA, clipB } from './squat-clips.mjs'
import {
  GREETING, admin, callFunction, closeBrowser, coachRequest, cfg, emails, finishOnboarding, login, logout, mailbox, newProfile, rejectedSignIn,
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
      await page.getByText(GREETING).first().waitFor()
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
      await page.getByText(GREETING).first().waitFor()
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
      await page.getByText(GREETING).first().waitFor()
    })
    let remote
    await expect.poll(async () => (remote = (await savedState(page))?.state.workouts.find((w) => w.name === 'Integration circuit')), { timeout: 30_000, interval: 1000 }).toBeTruthy()
    expect(shape(remote)).toEqual(firstShape)
    await step(page, 'history', async () => {
      await page.goto(`${cfg.app}/progress`)
      await page.getByRole('button', { name: 'history', exact: true }).click()
      await page.locator('button[aria-expanded]').filter({ hasText: 'Integration circuit' }).click()
      await page.getByText('Superset A').waitFor()
    })
  })
})

it('plays an approved squat clip and withholds its replacement until a separate review', async () => {
  const { page } = first
  const id = randomUUID()
  const { data: squat } = await admin.from('exercises').select('id').eq('key', 'bw-squat').single().throwOnError()
  const media = () => admin.from('exercise_media')
  const approval = () => ({ verification_status: 'verified', verified_by: 'synthetic reviewer', verified_at: new Date().toISOString() })
  const update = (patch) => media().update(patch).eq('id', id).select('id').single().throwOnError()

  // Only the external video bytes are local fixtures. Never intercept the app's PostgREST query.
  const requests = []
  const clips = 'https://clips.invalid/**'
  const serveClip = (route) => {
    const url = route.request().url()
    requests.push(url)
    const clip = [clipA, clipB].find((c) => c.identity.video_url === url)
    if (!clip) return route.abort()
    return route.fulfill({ body: clip.bytes, contentType: 'video/webm', headers: { 'access-control-allow-origin': '*' } })
  }
  const dialog = page.getByRole('dialog', { name: 'Bodyweight Squat' })
  const play = dialog.getByRole('button', { name: 'Play', exact: true })
  const openSquat = async (clip, status) => {
    // Each new document clears useExerciseMedia's in-memory lookup cache.
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'GET' && r.url().split('?')[0] === `${cfg.api}/rest/v1/exercise_media`),
      page.getByRole('button', { name: /Bodyweight Squat/ }).click(),
    ])
    expect(response.status()).toBe(200)
    expect(await response.json()).toContainEqual(expect.objectContaining({
      exercises: { key: 'bw-squat' }, view: 'side', ...clip.identity, verification_status: status,
    }))
  }
  const playClip = async (clip) => {
    const video = dialog.locator('video[aria-label="Bodyweight Squat demonstration, Side view"]')
    await video.waitFor()
    expect(await video.evaluate((v) => v.currentTime)).toBe(0)
    await play.click()
    await dialog.getByText('Professionally verified').waitFor()
    await expect.poll(() => video.evaluate((v) => !v.paused && v.currentTime > 0.15 && v.readyState >= 2), { timeout: 5000 }).toBe(true)
    expect(await video.evaluate((v) => v.videoWidth)).toBe(clip.width)
  }

  await page.route(clips, serveClip)
  try {
    await media().insert({
      id, exercise_id: squat.id, view: 'side', source: 'professional', license: 'Synthetic test only', ...clipA.identity,
    }).throwOnError()
    await update(approval())
    await step(page, 'play approved squat A', async () => {
      await page.goto(`${cfg.app}/workouts?tab=exercises`)
      await openSquat(clipA, 'verified')
      await playClip(clipA)
      expect(requests).toEqual([clipA.identity.video_url])
    })

    await update({ ...clipB.identity, ...approval() })
    const { data: replacement } = await media().select('video_url,asset_sha256,verification_status,verified_by,verified_at')
      .eq('id', id).single().throwOnError()
    expect(replacement).toEqual({ ...clipB.identity, verification_status: 'unverified', verified_by: null, verified_at: null })

    await step(page, 'withhold unapproved squat B', async () => {
      await page.reload()
      await openSquat(clipB, 'unverified')
      // The initial loading render also shows the placeholder. Let React paint after the response body arrives.
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      await dialog.getByText('No demonstration video yet. Follow the written steps.').waitFor()
      await dialog.getByText('Reach hips back and down', { exact: true }).waitFor()
      expect(await dialog.locator('video').count()).toBe(0)
      expect(await play.count()).toBe(0)
      expect(requests).toEqual([clipA.identity.video_url])
    })

    await update(approval())
    await step(page, 'play separately approved squat B', async () => {
      await page.reload()
      await openSquat(clipB, 'verified')
      expect(requests).toEqual([clipA.identity.video_url])
      await playClip(clipB)
      expect(requests).toEqual([clipA.identity.video_url, clipB.identity.video_url])
    })
  } finally {
    await Promise.all([page.unroute(clips, serveClip), media().delete().eq('id', id).throwOnError()])
  }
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

  it('keeps answers local when online without a provider', async () => {
    const { page } = second
    await page.goto(`${cfg.app}/coach`)
    await page.getByTestId('coach-mode').filter({ hasText: 'Online · AI unavailable. Using local answers.' }).waitFor()
    await page.getByLabel('Ask the coach').fill('How can I keep training enjoyable?')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await page.getByText('Local answer', { exact: true }).last().waitFor()
    expect(await page.getByText(/^AI answer/).count()).toBe(0)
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
