/** After a sign-in, the Coach switch follows the newest consent record on the server. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CONSENT_VERSION } from '../supabase/functions/_shared/protocol'

vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} })
let rows: { version: number; granted: boolean }[] | null = []
let fail = false
const query = { select: () => query, eq: () => query, order: () => query, limit: async () => (fail ? { data: null, error: { message: 'x' } } : { data: rows, error: null }) }
vi.mock('../src/services/supabase', () => ({ supabase: { from: () => query } }))

const { restoreConsent, startSync, stopSync } = await import('../src/services/sync/controller')
const { hasAiConsent, setConsent } = await import('../src/store/coach')
const { useStore } = await import('../src/store/useStore')

const on = () => hasAiConsent(useStore.getState())
const set = (granted: boolean) => useStore.setState(setConsent(useStore.getState(), granted))

describe('consent after sign-in', () => {
  beforeEach(() => { stopSync(); set(false); fail = false })

  it('turns the switch on when the newest server record grants this version', async () => {
    rows = [{ version: CONSENT_VERSION, granted: true }]
    startSync('u1')
    await restoreConsent('u1')
    expect(on()).toBe(true)
    stopSync()
  })

  it('turns it off for a withdrawal or an older version, and leaves it alone on failure', async () => {
    set(true)
    rows = [{ version: CONSENT_VERSION, granted: false }]
    startSync('u1'); await restoreConsent('u1')
    expect(on()).toBe(false)
    set(true)
    rows = [{ version: CONSENT_VERSION - 1 || 0, granted: true }]
    await restoreConsent('u1')
    expect(on()).toBe(false)
    set(true)
    fail = true
    await restoreConsent('u1')
    expect(on()).toBe(true)
    stopSync()
  })

  it('ignores an answer that arrives after the user changed', async () => {
    rows = [{ version: CONSENT_VERSION, granted: true }]
    startSync('u2') // starts a read for u2 in the background
    stopSync() // signed out before the server answered
    await new Promise((r) => setTimeout(r, 0))
    expect(on()).toBe(false)
  })
})
