// Suite 2: consent enforcement, account isolation and account deletion against the real Edge Functions and database.
// The functions run with a placeholder provider whose base URL is the local stub port, closed during this suite, so no request can leave the machine.
import { describe, expect, it } from 'vitest'
import { admin, callFunction, cfg, coachRequest, emails, rejectedSignIn, rowsOwnedBy, signedIn, state } from './helpers.mjs'

const ids = state.read()
let a
let b

describe('consent enforcement in the real Coach function', () => {
  it('signs in both accounts', async () => {
    a = await signedIn(emails.a, cfg.passwordA2)
    b = await signedIn(emails.b, cfg.passwordB)
    expect(a.id).toBe(ids.aId)
    expect(b.id).toBe(ids.bId)
  })

  it('reports a configured provider', async () => {
    expect((await callFunction('coach', { token: a.token, method: 'GET' })).body).toEqual({ configured: true, provider: 'anthropic', model: 'synthetic-model', endpoint: 'simulated', simulated: true })
  })

  it('refuses a request without consent, before any provider call', async () => {
    const r = await callFunction('coach', { token: a.token, body: coachRequest() })
    expect([r.status, r.body.error]).toEqual([403, 'no_consent'])
  })

  it('passes the consent check once granted, then fails at the provider (nothing listens on the stub port during this suite)', async () => {
    const { error } = await a.client.from('ai_consent_records').insert({ user_id: a.id, version: 1, granted: true })
    expect(error).toBeNull()
    const r = await callFunction('coach', { token: a.token, body: coachRequest() })
    // 502 provider_error: the function reached the provider step and the closed local port refused it. 200 would mean an answer came from somewhere.
    expect([r.status, r.body.error]).toEqual([502, 'provider_error'])
  })

  it('sends a request id to the provider at most once (migration 16)', async () => {
    const requestId = crypto.randomUUID()
    const first = await callFunction('coach', { token: a.token, body: { ...coachRequest(), requestId } })
    expect([first.status, first.body.error]).toEqual([502, 'provider_error'])
    const again = await callFunction('coach', { token: a.token, body: { ...coachRequest(), requestId } })
    expect([again.status, again.body.error]).toEqual([409, 'duplicate'])
  })

  it('the owner’s switch pauses the AI at once, and the browser cannot read or flip it', async () => {
    for (const client of [a.client, b.client]) {
      const { data } = await client.from('ai_settings').select('enabled')
      expect(data ?? []).toEqual([])
      await client.from('ai_settings').update({ enabled: false }).eq('id', true)
    }
    const { data: still } = await admin.from('ai_settings').select('enabled').eq('id', true).single()
    expect(still.enabled).toBe(true)
    const off = await admin.from('ai_settings').update({ enabled: false, reason: 'integration test' }).eq('id', true)
    expect(off.error).toBeNull()
    try {
      expect((await callFunction('coach', { token: a.token, method: 'GET' })).body).toEqual({ configured: false, paused: true, provider: 'anthropic', model: 'synthetic-model', endpoint: 'simulated', simulated: true })
      const r = await callFunction('coach', { token: a.token, body: coachRequest() })
      expect([r.status, r.body.error]).toEqual([503, 'paused'])
    } finally {
      await admin.from('ai_settings').update({ enabled: true, reason: null }).eq('id', true)
    }
    expect((await callFunction('coach', { token: a.token, method: 'GET' })).body.configured).toBe(true)
  })

  it('refuses again after consent is withdrawn', async () => {
    const { error } = await a.client.from('ai_consent_records').insert({ user_id: a.id, version: 1, granted: false })
    expect(error).toBeNull()
    const r = await callFunction('coach', { token: a.token, body: coachRequest() })
    expect([r.status, r.body.error]).toEqual([403, 'no_consent'])
  })

  it('does not count consent from another account', async () => {
    await b.client.from('ai_consent_records').insert({ user_id: b.id, version: 1, granted: true })
    const r = await callFunction('coach', { token: a.token, body: coachRequest() })
    expect(r.body.error).toBe('no_consent')
    const { data } = await b.client.from('ai_consent_records').select('user_id').eq('user_id', a.id)
    expect(data).toEqual([])
  })
})

describe('account isolation', () => {
  it('B cannot read A\'s records', async () => {
    for (const table of ['profiles', 'workout_sessions', 'exercise_sets', 'user_records', 'ai_consent_records']) {
      const { data, error } = await b.client.from(table).select('*').eq('user_id', a.id)
      expect(error, table).toBeNull()
      expect(data, table).toEqual([])
    }
  })

  it('B cannot write or delete as A', async () => {
    const { error } = await b.client.from('hydration_logs').insert({ user_id: a.id, client_id: 'it-intruder', logged_on: '2026-12-11', amount_ml: 1 })
    expect(error?.code).toBe('42501')
    const before = await rowsOwnedBy(a.id)
    await b.client.from('workout_sessions').delete().eq('user_id', a.id)
    expect(await rowsOwnedBy(a.id)).toEqual(before)
  })
})

describe('account deletion through the real account function', () => {
  let bBefore

  it('A has records to delete', async () => {
    const rows = await rowsOwnedBy(a.id)
    expect(rows.profiles).toBe(1)
    expect(rows.exercise_sets).toBeGreaterThanOrEqual(3)
    bBefore = await rowsOwnedBy(b.id)
    expect(bBefore.hydration_logs).toBe(1)
  })

  it('needs a token, the DELETE confirmation and the right password', async () => {
    expect((await callFunction('account', { body: { confirm: 'DELETE', password: cfg.passwordA2 } })).status).toBe(401)
    expect((await callFunction('account', { token: a.token, body: { password: cfg.passwordA2 } })).status).toBe(400)
    const wrong = await callFunction('account', { token: a.token, body: { confirm: 'DELETE', password: cfg.passwordA } })
    expect([wrong.status, wrong.body.error]).toEqual([403, 'wrong_password'])
    expect(Object.keys(await rowsOwnedBy(a.id)).length).toBeGreaterThan(0)
  })

  it('cannot be pointed at another account', async () => {
    const r = await callFunction('account', { token: a.token, body: { confirm: 'DELETE', password: cfg.passwordA2, userId: b.id } })
    expect(r.status).toBe(400)
    expect(await rowsOwnedBy(b.id)).toEqual(bBefore)
  })

  it('deletes A completely', async () => {
    const r = await callFunction('account', { token: a.token, body: { confirm: 'DELETE', password: cfg.passwordA2 } })
    expect([r.status, r.body.deleted]).toEqual([200, true])
    expect(await rowsOwnedBy(a.id)).toEqual({})
    const { error } = await admin.auth.admin.getUserById(a.id)
    expect(error).toBeTruthy()
    expect((await rejectedSignIn(emails.a, cfg.passwordA2))?.code).toBe('invalid_credentials')
    expect((await callFunction('coach', { token: a.token, method: 'GET' })).status).toBe(401)
  })

  it('keeps B\'s records, and B can still read them', async () => {
    expect(await rowsOwnedBy(b.id)).toEqual(bBefore)
    const { data, error } = await b.client.from('hydration_logs').select('client_id').eq('user_id', b.id)
    expect(error).toBeNull()
    expect(data.map((r) => r.client_id)).toEqual(['it-b-water'])
  })

  it('removes B too, so nothing synthetic is left behind', async () => {
    const { error } = await admin.auth.admin.deleteUser(b.id)
    expect(error).toBeNull()
    expect(await rowsOwnedBy(b.id)).toEqual({})
  })
})
