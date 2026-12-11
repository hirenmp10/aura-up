import { describe, expect, it } from 'vitest'
import { handleAccount, type AccountDeps } from '../supabase/functions/_shared/account'
import { deleteHistory, exportAll, requestAccountDeletion } from '../src/services/privacy'
import { hasAiConsent, setConsent } from '../src/store/coach'
import { sampleData } from './helpers'

function setup(over: Partial<AccountDeps> = {}) {
  const deleted: string[] = []
  const deps: AccountDeps = {
    allowedOrigin: 'http://app.test',
    authenticate: async (t) => (t === 'good' ? { id: 'me', email: 'me@example.test' } : null),
    verifyPassword: async (_, p) => p === 'right-password',
    deleteUser: async (id) => void deleted.push(id),
    ...over,
  }
  const send = async (body: unknown, token: string | null = 'good') => {
    const res = await handleAccount(new Request('http://x/account', {
      method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body),
    }), deps)
    return { status: res.status, body: await res.json() }
  }
  return { send, deleted }
}

const GOOD = { confirm: 'DELETE', password: 'right-password' }

describe('account deletion authorisation', () => {
  it('needs a valid session', async () => {
    const { send, deleted } = setup()
    expect((await send(GOOD, null)).status).toBe(401)
    expect((await send(GOOD, 'stolen')).status).toBe(401)
    expect(deleted).toEqual([])
  })

  it('needs the password and explicit confirmation', async () => {
    const { send, deleted } = setup()
    expect((await send({ confirm: 'DELETE', password: 'wrong' })).body.error).toBe('wrong_password')
    expect((await send({ password: 'right-password' })).status).toBe(400)
    expect((await send({ confirm: 'DELETE' })).status).toBe(400)
    expect(deleted).toEqual([])
  })

  it('only ever deletes the caller', async () => {
    const { send, deleted } = setup()
    expect((await send({ ...GOOD, userId: 'someone-else' })).status).toBe(400)
    expect((await send(GOOD)).body).toEqual({ deleted: true })
    expect(deleted).toEqual(['me'])
  })

  it('hides internal errors', async () => {
    const { send } = setup({ deleteUser: async () => { throw new Error('row for me@example.test') } })
    expect(await send(GOOD)).toEqual({ status: 500, body: { error: 'server_error' } })
  })

  it('explains a rejected request on the client', async () => {
    const client = { functions: { invoke: async () => ({ data: null, error: { context: new Response('{"error":"wrong_password"}') } }) } }
    await expect(requestAccountDeletion('x', client as never)).rejects.toThrow('password is not correct')
  })
})

describe('export and selective deletion', () => {
  it('exports every kind of data', () => {
    const file = JSON.parse(exportAll(sampleData('x'), 'me@example.test'))
    expect(file.account).toBe('me@example.test')
    expect(Object.keys(file.data)).toEqual(expect.arrayContaining(['profile', 'food', 'workouts', 'checkIns', 'coach', 'menus', 'customFoods']))
    expect(file.data.coach.memory).toHaveLength(1)
  })

  it('deletes only what was chosen', () => {
    const d = sampleData('x')
    const patch = deleteHistory(d, ['food'])
    expect(patch).toEqual({ food: [] })
    expect(deleteHistory(d, ['coach']).coach).toMatchObject({ conversations: [], reports: [], memory: d.coach.memory })
  })

  it('can keep recent records', () => {
    const d = sampleData('x')
    expect(deleteHistory(d, ['weights'], '2026-01-01').weights!.map((w) => w.date)).toEqual(['2026-01-02'])
    expect(deleteHistory(d, ['workouts'], '2025-01-01').workouts).toHaveLength(1)
  })

  it('stops external processing as soon as consent is withdrawn', () => {
    let d = sampleData('x')
    d = { ...d, ...setConsent(d, true) }
    expect(hasAiConsent(d)).toBe(true)
    d = { ...d, ...setConsent(d, false) }
    expect(hasAiConsent(d)).toBe(false)
  })
})
