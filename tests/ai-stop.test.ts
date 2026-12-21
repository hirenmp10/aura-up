/** Stopping a Coach answer on the server: protocol, gateway, database and browser client. Mock providers only. */
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { handle, ProviderError, readConfig, type Config, type Deps } from '../supabase/functions/_shared/gateway'
import { parseCancel, parseRequest } from '../supabase/functions/_shared/protocol'

const { invoke, rpc } = vi.hoisted(() => ({ invoke: vi.fn(), rpc: vi.fn() }))
vi.mock('../src/services/supabase', () => ({ supabase: { rpc, functions: { invoke } } }))

const ID = '11111111-1111-4111-8111-111111111111'
const ID2 = '22222222-2222-4222-8222-222222222222'
const REQUEST = { version: 1, question: 'How should I think about my training?', history: [], context: {} }
const GOOD = { text: 'Keep going.', actions: [], followUps: [] }
const base = readConfig({ AI_ENABLED: 'true', AI_SIMULATED: 'true', AI_PROVIDER: 'mock', AI_API_KEY: 'test-not-a-key', AI_MODEL: 'mock-model' })!
const config: Config = { ...base, limits: { ...base.limits, cancelPollMs: 100, timeoutMs: 5000 } }
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('protocol: stopping a request', () => {
  it('accepts only exactly { version: 1, cancel: <uuid> }', () => {
    expect(parseCancel({ version: 1, cancel: ID })).toBe(ID)
    expect(parseCancel({ version: 1, cancel: ID.toUpperCase() })).toBe(ID)
    for (const bad of [null, {}, { version: 1 }, { version: 2, cancel: ID }, { version: 1, cancel: 'x' }, { version: 1, cancel: 5 }, { version: 1, cancel: ID, extra: 1 }, REQUEST]) {
      expect(parseCancel(bad), JSON.stringify(bad)).toBeNull()
    }
  })

  it('takes an optional request id on a question, and nothing else new', () => {
    expect(parseRequest({ ...REQUEST, requestId: ID })).toMatchObject({ question: REQUEST.question, requestId: ID })
    expect(parseRequest(REQUEST)).not.toHaveProperty('requestId')
    expect(parseRequest({ ...REQUEST, requestId: 'nope' })).toBeNull()
    expect(parseRequest({ ...REQUEST, requestId: 7 })).toBeNull()
    expect(parseRequest({ ...REQUEST, other: 1 })).toBeNull()
  })
})

describe('gateway: stopping a request', () => {
  /** A provider that waits for an abort, like a slow model. */
  function slowProvider() {
    const seen = { started: 0, aborted: 0 }
    return {
      seen,
      provider: {
        complete: (_r: unknown, { signal }: { signal: AbortSignal }) => new Promise<never>((_, reject) => {
          seen.started++
          signal.addEventListener('abort', () => { seen.aborted++; reject(new ProviderError('aborted', false)) })
        }),
      },
    }
  }
  /** One shared flag store, keyed by user and request, like the database. */
  function setup(over: Partial<Deps> = {}) {
    const flags = new Set<string>()
    const calls = { reserve: 0, tokens: [] as number[], polls: 0, marks: 0 }
    const slow = slowProvider()
    const deps: Deps = {
      config, provider: slow.provider,
      authenticate: async (t) => (t === 'a' ? 'user-a' : t === 'b' ? 'user-b' : null),
      hasConsent: async () => true,
      reserve: async () => { calls.reserve++; return 'ok' },
      recordTokens: async (_, n) => { calls.tokens.push(n) },
      markRequest: async (u, id) => { calls.marks++; return flags.has(`${u}:${id}`) },
      isCancelled: async (u, id) => { calls.polls++; return flags.has(`${u}:${id}`) },
      cancel: async (u, id) => { flags.add(`${u}:${id}`) },
      allowedOrigin: 'http://localhost:5173', sleep: async () => {},
      ...over,
    }
    const send = async (body: unknown, token = 'a') => {
      const res = await handle(new Request('http://x/coach', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), deps)
      return { status: res.status, body: await res.json() }
    }
    return { deps, calls, flags, send, slow }
  }

  it('answers a stop with the same reply whether or not the request exists, without consent or quota', async () => {
    const { send, calls, flags } = setup({ hasConsent: async () => false })
    expect(await send({ version: 1, cancel: ID })).toEqual({ status: 200, body: { cancelled: true } })
    expect(flags.has(`user-a:${ID}`)).toBe(true)
    expect(calls.reserve).toBe(0)
    expect((await send({ version: 1, cancel: ID }, 'nobody')).status).toBe(401)
    expect((await send({ version: 1, cancel: 'x' })).status).toBe(400)
  })

  it('still answers a stop when the flag store is down', async () => {
    const { send } = setup({ cancel: async () => { throw new Error('db down') } })
    expect(await send({ version: 1, cancel: ID })).toEqual({ status: 200, body: { cancelled: true } })
  })

  it('aborts a running provider call soon after the stop, keeping the held tokens charged', async () => {
    const { send, slow, calls } = setup()
    const sent = send({ ...REQUEST, requestId: ID })
    while (!slow.seen.started) await wait(5)
    const stoppedAt = Date.now()
    await send({ version: 1, cancel: ID })
    const reply = await sent
    expect(reply).toEqual({ status: 499, body: { error: 'cancelled' } })
    expect(Date.now() - stoppedAt).toBeLessThan(1500)
    expect(slow.seen).toEqual({ started: 1, aborted: 1 })
    expect(calls.tokens).toEqual([]) // like any cancelled call: the reservation stays
  })

  it('does not call the provider when Stop came first, and releases the held tokens', async () => {
    const { send, slow, calls } = setup()
    await send({ version: 1, cancel: ID })
    expect(await send({ ...REQUEST, requestId: ID })).toEqual({ status: 499, body: { error: 'cancelled' } })
    expect(slow.seen.started).toBe(0)
    expect(calls.tokens).toEqual([0])
  })

  it('ignores another user’s stop, even with the same id', async () => {
    const { send, slow } = setup()
    const sent = send({ ...REQUEST, requestId: ID })
    while (!slow.seen.started) await wait(5)
    await send({ version: 1, cancel: ID }, 'b')
    await wait(350)
    expect(slow.seen.aborted).toBe(0)
    await send({ version: 1, cancel: ID }, 'a')
    expect((await sent).status).toBe(499)
  })

  it('carries on normally if checking for a stop fails, and stops checking when the call ends', async () => {
    const { send, calls } = setup({
      provider: { complete: async () => { await wait(250); return { output: GOOD, tokens: 10 } } },
      isCancelled: async () => { throw new Error('db down') },
    })
    expect((await send({ ...REQUEST, requestId: ID })).status).toBe(200)

    const quiet = setup({ provider: { complete: async () => ({ output: GOOD, tokens: 10 }) } })
    expect((await quiet.send({ ...REQUEST, requestId: ID2 })).status).toBe(200)
    const polls = quiet.calls.polls
    await wait(350)
    expect(quiet.calls.polls).toBe(polls)
    expect(calls.tokens).toEqual([10])
  })

  it('behaves as before for requests without an id or without stop support', async () => {
    const quiet = setup({ provider: { complete: async () => ({ output: GOOD, tokens: 10 }) } })
    expect((await quiet.send(REQUEST)).status).toBe(200)
    expect(quiet.calls.marks + quiet.calls.polls).toBe(0)
    const legacy = setup({ provider: { complete: async () => ({ output: GOOD, tokens: 10 }) }, markRequest: undefined, isCancelled: undefined, cancel: undefined })
    expect((await legacy.send({ ...REQUEST, requestId: ID })).status).toBe(200)
    expect((await legacy.send({ version: 1, cancel: ID })).status).toBe(200)
  })

  it('reads the poll interval from the environment, never below 100 ms', () => {
    const env = { AI_ENABLED: 'true', AI_SIMULATED: 'true', AI_PROVIDER: 'm', AI_API_KEY: 'k', AI_MODEL: 'm' }
    expect(readConfig(env)!.limits.cancelPollMs).toBe(1000)
    expect(readConfig({ ...env, AI_CANCEL_POLL_MS: '5' })!.limits.cancelPollMs).toBe(100)
    expect(readConfig({ ...env, AI_CANCEL_POLL_MS: '999999' })!.limits.cancelPollMs).toBe(10_000)
  })
})

describe('database: stop flags (disposable in-memory Postgres)', () => {
  const ALICE = '00000000-0000-0000-0000-00000000000a'
  const BOB = '00000000-0000-0000-0000-00000000000b'
  let db: PGlite
  const asServer = () => db.exec('reset role')
  const as = (user: string) => db.exec(`reset role; select set_config('test.uid', '${user}', false); set role authenticated;`)
  const call = async <T>(fn: string, user: string, id: string) => (await db.query<{ r: T }>(`select public.${fn}($1, $2) as r`, [user, id])).rows[0].r
  const stopOwn = (id: string) => db.query('select public.ai_cancel_own_request($1)', [id])
  const cancelledAt = async (user: string, id: string) => {
    await asServer()
    return (await db.query<{ at: string | null }>(
      'select cancelled_at::text as at from public.ai_requests where user_id = $1 and request_id = $2', [user, id],
    )).rows[0]?.at
  }
  const rows = async (user: string) => Number((await db.query<{ n: string }>('select count(*)::int as n from public.ai_requests where user_id = $1', [user])).rows[0].n)

  afterAll(async () => { await db.close() })
  beforeAll(async () => {
    db = new PGlite()
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      grant usage on schema auth, public to anon, authenticated;
      insert into auth.users values ('${ALICE}'), ('${BOB}');
    `)
    const dir = new URL('../supabase/migrations/', import.meta.url)
    for (const file of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(file, dir), 'utf8'))
  }, 60000)

  it('registers a request, then reports a stop, and treats repeats alike', async () => {
    await asServer()
    expect(await call('ai_begin_request', ALICE, ID)).toBe(false)
    expect(await call('ai_request_cancelled', ALICE, ID)).toBe(false)
    await db.query('select public.ai_cancel_request($1, $2)', [ALICE, ID])
    await db.query('select public.ai_cancel_request($1, $2)', [ALICE, ID])
    expect(await call('ai_request_cancelled', ALICE, ID)).toBe(true)
    expect(await call('ai_begin_request', ALICE, ID)).toBe(true)
    expect(await rows(ALICE)).toBe(1)
  })

  it('remembers a stop that arrives before the request starts', async () => {
    await asServer()
    await db.query('select public.ai_cancel_request($1, $2)', [ALICE, ID2])
    expect(await call('ai_begin_request', ALICE, ID2)).toBe(true)
  })

  it('keeps users apart', async () => {
    await asServer()
    expect(await call('ai_request_cancelled', BOB, ID)).toBe(false)
    expect(await call('ai_begin_request', BOB, ID)).toBe(false)
    expect(await call('ai_request_cancelled', ALICE, ID)).toBe(true)
  })

  it('allows only an authenticated session and never accepts a supplied owner', async () => {
    await db.exec('reset role; set role anon')
    await expect(stopOwn(ID)).rejects.toThrow(/permission denied/)
    await as('')
    await expect(stopOwn(ID)).rejects.toThrow(/not signed in/)
    await as(BOB)
    await expect(db.query('select public.ai_cancel_own_request($1, $2)', [ALICE, ID])).rejects.toThrow(/does not exist/)
    await expect(db.query('select public.ai_cancel_own_request(null)')).rejects.toThrow(/request id required/)
  })

  it('preserves a pre-registration Stop and its first timestamp across registration and retries', async () => {
    const id = crypto.randomUUID()
    await as(ALICE)
    await stopOwn(id)
    const first = await cancelledAt(ALICE, id)
    expect(first).toBeTruthy()
    expect(await call('ai_begin_request', ALICE, id)).toBe(true)
    await as(ALICE)
    await stopOwn(id)
    expect(await cancelledAt(ALICE, id)).toBe(first)
  })

  it('isolates the same UUID before and during registration and ignores late Stop for a new ID', async () => {
    const id = crypto.randomUUID()
    await as(BOB)
    await stopOwn(id)
    await asServer()
    expect(await call('ai_begin_request', ALICE, id)).toBe(false)
    await as(BOB)
    await stopOwn(id)
    expect(await cancelledAt(ALICE, id)).toBeNull()
    expect(await call('ai_request_cancelled', ALICE, id)).toBe(false)
    expect(await call('ai_request_cancelled', BOB, id)).toBe(true)
    await as(ALICE)
    await stopOwn(id)
    await asServer()
    expect(await call('ai_request_cancelled', ALICE, id)).toBe(true)
    const next = crypto.randomUUID()
    expect(await call('ai_begin_request', ALICE, next)).toBe(false)
    await as(ALICE)
    await stopOwn(id)
    expect(await cancelledAt(ALICE, next)).toBeNull()
  })

  it('uses the owner RPC to stop a polled gateway call without a browser disconnect', async () => {
    const { createProviderStub } = await import('../integration/provider-stub.mjs')
    const stub = createProviderStub()
    await stub.listen(0, '127.0.0.1')
    const url = `http://127.0.0.1:${stub.address().port}/v1/messages`
    const send = (requestId: string) => handle(new Request('http://local/coach', {
      method: 'POST', headers: { authorization: 'Bearer synthetic' }, body: JSON.stringify({ ...REQUEST, requestId }),
    }), {
      config, allowedOrigin: 'http://localhost', authenticate: async () => ALICE,
      hasConsent: async () => true, reserve: async () => 'ok', recordTokens: async () => {},
      markRequest: (user, id) => call<boolean>('ai_begin_request', user, id),
      isCancelled: (user, id) => call<boolean>('ai_request_cancelled', user, id),
      provider: {
        complete: async (_, { signal }) => {
          await fetch(url, { method: 'POST', signal })
          return { output: GOOD, tokens: 1 }
        },
      },
    })
    // Keep the poller on its server role outside each simulated RPC transaction.
    const cancel = (user: string, id: string) => db.transaction(async (tx) => {
      await tx.query("select set_config('test.uid', $1, true)", [user])
      await tx.exec('set local role authenticated')
      await tx.query('select public.ai_cancel_own_request($1)', [id])
    })
    await asServer()
    try {
      const early = crypto.randomUUID()
      await cancel(ALICE, early)
      expect((await send(early)).status).toBe(499)
      expect(stub.count.received).toBe(0)

      const id = crypto.randomUUID()
      await cancel(BOB, id)
      const held = send(id)
      await stub.wait('received', 1, 3000)
      await cancel(BOB, id)
      await wait(config.limits.cancelPollMs * 2)
      expect(stub.count.aborted).toBe(0)
      await cancel(ALICE, id)
      await stub.wait('aborted', 1, 3000)
      expect((await held).status).toBe(499)
      expect(stub.count).toEqual({ received: 1, aborted: 1, answered: 0, expired: 0 })

      stub.setMode('answer')
      await cancel(ALICE, id)
      expect((await send(crypto.randomUUID())).status).toBe(200)
      expect(stub.count.answered).toBe(1)
    } finally {
      await stub.close()
    }
  }, 15_000)

  it('is invisible and unusable to signed-in users', async () => {
    await as(ALICE)
    await expect(db.query('select * from public.ai_requests')).rejects.toThrow(/permission denied/)
    await expect(db.query('insert into public.ai_requests (user_id, request_id) values ($1, $2)', [ALICE, '33333333-3333-4333-8333-333333333333'])).rejects.toThrow(/permission denied/)
    await expect(db.query('select public.ai_begin_request($1, $2)', [ALICE, ID])).rejects.toThrow(/permission denied/)
    await expect(db.query('select public.ai_cancel_request($1, $2)', [BOB, ID])).rejects.toThrow(/permission denied/)
    await expect(db.query('select public.ai_request_cancelled($1, $2)', [BOB, ID])).rejects.toThrow(/permission denied/)
  })

  it('clears old rows, caps new ids per minute, and goes with the account', async () => {
    await asServer()
    await db.query(`insert into public.ai_requests (user_id, request_id, created_at) values ($1, '44444444-4444-4444-8444-444444444444', now() - interval '2 hours')`, [BOB])
    await call('ai_begin_request', BOB, '55555555-5555-4555-8555-555555555555')
    const old = await db.query('select 1 from public.ai_requests where request_id = $1', ['44444444-4444-4444-8444-444444444444'])
    expect(old.rows).toHaveLength(0)

    await db.query(`insert into public.ai_requests (user_id, request_id, created_at) values ($1, '66666666-6666-4666-8666-666666666666', now() - interval '2 days')`, [BOB])
    await db.query('select public.ai_purge_expired()')
    expect((await db.query('select 1 from public.ai_requests where request_id = $1', ['66666666-6666-4666-8666-666666666666'])).rows).toHaveLength(0)

    const active = crypto.randomUUID()
    await call('ai_begin_request', ALICE, active)
    await as(ALICE)
    await db.query('select public.ai_cancel_own_request(gen_random_uuid()) from generate_series(1, 130)')
    await stopOwn(active)
    expect(await cancelledAt(ALICE, active)).toBeTruthy()
    expect(await rows(ALICE)).toBe(120)
    await as(BOB)
    await stopOwn(active)
    expect(await cancelledAt(BOB, active)).toBeTruthy()

    await db.exec(`delete from auth.users where id = '${ALICE}'`)
    expect(await rows(ALICE)).toBe(0)
    expect(await rows(BOB)).toBeGreaterThan(0)
  })
})

describe('browser: Stop tells the server', () => {
  it('sends a request id, and the same id in a cancel when aborted', async () => {
    const { gatewayProvider } = await import('../src/services/aiGateway')
    invoke.mockReset()
    invoke.mockImplementationOnce((_name: string, options: { signal: AbortSignal }) => new Promise((_, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')))
    }))
    rpc.mockReset().mockResolvedValue({ data: null, error: null })
    const controller = new AbortController()
    const pending = gatewayProvider.complete(REQUEST as never, controller.signal)
    const sentId = (invoke.mock.calls[0][1] as { body: { requestId: string } }).body.requestId
    expect(sentId).toMatch(/^[0-9a-f-]{36}$/)
    controller.abort()
    await expect(pending).rejects.toThrow()
    expect(invoke).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledExactlyOnceWith('ai_cancel_own_request', { p_request: sentId })
  })

  it('does not send a cancel for an answer that arrived, or fail if the cancel fails', async () => {
    const { gatewayProvider } = await import('../src/services/aiGateway')
    invoke.mockReset()
    rpc.mockReset()
    invoke.mockResolvedValueOnce({ data: { version: 1, text: 'ok' }, error: null })
    const done = new AbortController()
    await expect(gatewayProvider.complete(REQUEST as never, done.signal)).resolves.toMatchObject({ text: 'ok' })
    done.abort()
    expect(rpc).not.toHaveBeenCalled()
    expect(invoke).toHaveBeenCalledTimes(1)

    invoke.mockReset()
    invoke.mockImplementationOnce((_n: string, o: { signal: AbortSignal }) => new Promise((_, reject) => o.signal.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')))))
    rpc.mockRejectedValueOnce(new Error('offline'))
    const stopped = new AbortController()
    const pending = gatewayProvider.complete(REQUEST as never, stopped.signal)
    stopped.abort()
    await expect(pending).rejects.toThrow()
    await wait(10)
    expect(invoke).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})
