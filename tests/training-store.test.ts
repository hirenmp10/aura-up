import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { todayKey } from '../src/lib/date'
import { mergeGuest, pendingGuestData } from '../src/services/guestImport'
import { dataKey, openOwner } from '../src/services/owner'
import { EMPTY_STATE, pendingChanges, syncOnce, type SyncState } from '../src/services/sync/engine'
import { currentPlan, ensurePlan, refreshAdjustments, resolveAdjustment } from '../src/store/training'
import { initial, upgradeData, useStore, type Data } from '../src/store/useStore'
import { fakeRemote, sampleData } from './helpers'

const TODAY = '2026-03-04'

const withEvidence = (): Data => {
  const feedback = { difficulty: 2, energy: 4, fatigue: 2, satisfaction: 4, discomfort: false, discomfortNotes: '' }
  const lift = (id: string, date: string) => ({ id, date, name: 'Push', durationMin: 40, feedback, exercises: [{ exerciseId: 'bench', sets: [{ weight: 40, reps: 10, done: true }] }] })
  const base: Data = {
    ...initial,
    profile: { ...DEFAULT_PROFILE, name: 'T', goal: 'build', experience: 'intermediate' },
    workouts: [lift('a', '2026-03-02'), lift('b', '2026-03-03')],
    exercisePrefs: { favorites: ['bench'], avoided: [] },
  }
  const planned = { ...base, ...ensurePlan(base, TODAY) }
  return { ...planned, ...refreshAdjustments(planned, TODAY) }
}

describe('recommendation decisions', () => {
  const overload = (d: Data) => d.adjustments.find((a) => a.kind === 'overload')!

  it('changes nothing until accepted, then applies to upcoming sessions', () => {
    const d = withEvidence()
    expect(overload(d)).toMatchObject({ status: 'pending', weightKg: 42.5 })
    const accepted = { ...d, ...resolveAdjustment(d, overload(d).id, 'accepted', undefined, TODAY) }
    expect(overload(accepted).status).toBe('accepted')
    const weights = currentPlan(accepted, TODAY)!.days
      .filter((x) => x.date >= TODAY)
      .flatMap((x) => x.session?.exercises.filter((p) => p.exerciseId === 'bench').map((p) => p.weightKg) ?? [])
    expect(weights.length).toBeGreaterThan(0)
    expect(weights.every((w) => w === 42.5)).toBe(true)
  })

  it('keeps rejected suggestions in history and does not raise them again', () => {
    const d = withEvidence()
    const rejected = { ...d, ...resolveAdjustment(d, overload(d).id, 'rejected', undefined, TODAY) }
    expect(rejected.weekPlans).toEqual(d.weekPlans)
    const again = { ...rejected, ...refreshAdjustments(rejected, TODAY) }
    expect(again.adjustments.filter((a) => a.kind === 'overload').map((a) => a.status)).toEqual(['rejected'])
  })

  it('refreshes only the wording of a saved pending volume suggestion', () => {
    const d = withEvidence()
    d.workouts = d.workouts.map((w, i) => ({ ...w, feedback: { ...w.feedback!, fatigue: i ? 5 : 3 } }))
    const [volume] = refreshAdjustments(d, TODAY).adjustments!
    const saved = { ...d, adjustments: [{ ...volume, why: 'Old explanation' }] }
    expect(refreshAdjustments(saved, TODAY)).toEqual({
      adjustments: [{ ...volume, why: 'Your fatigue averaged 4 out of 5 across your last two rated workouts.' }],
    })
    expect(refreshAdjustments({ ...d, adjustments: [volume] }, TODAY)).toEqual({})
    saved.adjustments[0].status = 'rejected'
    expect(refreshAdjustments(saved, TODAY)).toEqual({})
  })

  it('lets the user modify, but not far beyond the suggestion', () => {
    const d = withEvidence()
    const lower = { ...d, ...resolveAdjustment(d, overload(d).id, 'accepted', 41, TODAY) }
    expect(overload(lower)).toMatchObject({ status: 'modified', weightKg: 41 })
    const reckless = { ...d, ...resolveAdjustment(d, overload(d).id, 'accepted', 100, TODAY) }
    expect(overload(reckless).weightKg).toBeLessThanOrEqual(47)
  })

  it('does not mark days before the first plan as missed', () => {
    const d = { ...initial, profile: { ...DEFAULT_PROFILE, name: 'T' } }
    const planned = { ...d, ...ensurePlan(d, '2026-03-06') }
    expect({ ...planned, ...refreshAdjustments(planned, '2026-03-06') }.adjustments).toEqual([])
  })
})

describe('offline persistence and isolation', () => {
  beforeEach(() => localStorage.clear())

  it('persists plans and check-ins per account', () => {
    openOwner('alice')
    useStore.setState({ ...initial, profile: { ...DEFAULT_PROFILE, name: 'A' } })
    useStore.getState().ensurePlan()
    useStore.getState().saveCheckIn({ date: todayKey(), sleepHours: 7, sleepQuality: 3, energy: 3, soreness: 3, stress: 3, motivation: 3, painAreas: ['wrist'], redFlag: false })
    openOwner('bob')
    expect(useStore.getState().checkIns).toEqual([])
    expect(useStore.getState().weekPlans).toEqual([])
    openOwner('alice')
    expect(useStore.getState().checkIns[0].painAreas).toEqual(['wrist'])
    expect(useStore.getState().weekPlans).toHaveLength(1)
    expect(localStorage.getItem(dataKey('bob')) ?? '').not.toContain('wrist')
  })

  it('upgrades data saved by the previous version without losing records', () => {
    const { weekPlans, checkIns, adjustments, exercisePrefs, aiConsent, ...old } = sampleData('old')
    const upgraded = upgradeData(old)
    expect(upgraded.workouts).toEqual(old.workouts)
    expect(upgraded).toMatchObject({ weekPlans: [], checkIns: [], adjustments: [], aiConsent: false })
  })

  it('syncs training data to another device and settles', async () => {
    const server = fakeRemote()
    const device = (start: Data) => {
      let data = start
      let base: SyncState = EMPTY_STATE
      return {
        get data() { return data },
        pending: () => pendingChanges(data, base.rows),
        sync: () => syncOnce({ remote: server.remote, getData: () => data, setData: (d) => { data = d }, loadBase: () => base, saveBase: (s) => { base = s }, isCurrent: () => true }),
      }
    }
    const a = device(sampleData('a'))
    server.state.offline = true
    await expect(a.sync()).rejects.toThrow()
    server.state.offline = false
    await a.sync()
    const b = device({ ...initial })
    await b.sync()
    expect(b.data.checkIns).toEqual(a.data.checkIns)
    expect(b.data.weekPlans).toEqual(a.data.weekPlans)
    expect(b.data.adjustments).toEqual(a.data.adjustments)
    expect(b.data.exercisePrefs).toEqual(a.data.exercisePrefs)
    const writes = server.state.writes
    await b.sync()
    await a.sync()
    expect(server.state.writes).toBe(writes)
    expect(a.pending()).toBe(0)
  })

  it('imports guest training data once, into one account', () => {
    openOwner(null)
    useStore.setState(sampleData('guest'))
    const guest = pendingGuestData('alice')!
    const merged = mergeGuest(initial, guest)
    expect(merged.checkIns).toHaveLength(1)
    expect(merged.weekPlans).toHaveLength(1)
    expect(merged.exercisePrefs.favorites).toEqual(['pushup'])
  })
})
