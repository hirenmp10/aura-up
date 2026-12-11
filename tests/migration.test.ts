import { beforeEach, describe, expect, it } from 'vitest'
import { markImported, mergeGuest, pendingGuestData } from '../src/services/guestImport'
import { dataKey, openOwner } from '../src/services/owner'
import { EMPTY_STATE, merge, pendingChanges, resolveConflict, snapshot, syncOnce, type Conflict, type SyncState } from '../src/services/sync/engine'
import { fromRows, toRows } from '../src/services/sync/rows'
import { initial, useStore, type Data } from '../src/store/useStore'
import { fakeRemote, sampleData } from './helpers'

const saveGuest = (d: Data) => localStorage.setItem(dataKey(null), JSON.stringify({ version: 2, state: d }))

function device(remote: ReturnType<typeof fakeRemote>, start: Data) {
  let data = start
  let base: SyncState = EMPTY_STATE
  return {
    get data() { return data },
    set data(d: Data) { data = d },
    pending: () => pendingChanges(data, base.rows),
    sync: () => syncOnce({ remote: remote.remote, getData: () => data, setData: (d) => (data = d), loadBase: () => base, saveBase: (s) => (base = s), isCurrent: () => true }),
    resolve: (c: Conflict, keep: 'mine' | 'theirs') => (base = resolveConflict(base, c, keep, data)),
  }
}

beforeEach(() => {
  localStorage.clear()
  openOwner(null)
})

describe('guest import', () => {
  it('copies real records only, leaves the guest copy intact', () => {
    saveGuest(sampleData('g'))
    const guest = pendingGuestData('user-1')!
    const merged = mergeGuest(initial, guest)
    expect(merged.food.map((f) => f.id)).toEqual(['g-f1'])
    expect(merged.weights.some((w) => w.demo)).toBe(false)
    expect(JSON.parse(localStorage.getItem(dataKey(null))!).state.food).toHaveLength(2)
  })

  it('cannot be imported twice, or into a second account', () => {
    saveGuest(sampleData('g'))
    const guest = pendingGuestData('user-1')!
    markImported('user-1', guest)
    expect(pendingGuestData('user-1')).toBeNull()
    expect(pendingGuestData('user-2')).toBeNull()
    expect(mergeGuest(mergeGuest(initial, guest), guest).workouts).toHaveLength(1)
  })

  it('keeps account values over guest values', () => {
    const account = sampleData('acc')
    const guest = sampleData('g')
    const merged = mergeGuest(account, guest)
    expect(merged.profile!.name).toBe('User acc')
    expect(merged.workouts).toHaveLength(2)
    expect(merged.weights.filter((w) => w.date === '2026-01-02')).toHaveLength(1)
  })
})

describe('sync', () => {
  it('round-trips data through database rows', () => {
    const d = sampleData()
    expect(snapshot(toRows(fromRows(toRows(d), d)))).toEqual(snapshot(toRows(d)))
  })

  it('uploads without demo records and is idempotent', async () => {
    const server = fakeRemote()
    const a = device(server, sampleData())
    await a.sync()
    expect([...server.db.keys()].filter((k) => k.startsWith('nutrition_logs'))).toEqual(['nutrition_logs|a-f1'])
    expect(a.pending()).toBe(0)
    const writes = server.state.writes
    await a.sync()
    expect(server.state.writes).toBe(writes)
  })

  it('keeps changes when offline and sends them later', async () => {
    const server = fakeRemote()
    const a = device(server, sampleData())
    await a.sync()
    server.state.offline = true
    a.data = { ...a.data, water: [...a.data.water, { id: 'a-h2', date: '2026-01-03', ml: 500 }] }
    await expect(a.sync()).rejects.toThrow()
    expect(a.data.water).toHaveLength(2)
    expect(a.pending()).toBe(1)
    server.state.offline = false
    await a.sync()
    expect(server.db.has('hydration_logs|a-h2')).toBe(true)
    expect(a.pending()).toBe(0)
  })

  it('restores onto a new device and propagates deletions', async () => {
    const server = fakeRemote()
    const a = device(server, sampleData())
    await a.sync()
    const b = device(server, initial)
    await b.sync()
    expect(b.data.profile!.limitations).toBe('left knee')
    expect(b.data.workouts[0].exercises[0].sets).toHaveLength(2)
    expect(b.data.workouts[0].feedback!.satisfaction).toBe(5)
    b.data = { ...b.data, workouts: [] }
    await b.sync()
    await a.sync()
    expect(a.data.workouts.filter((w) => !w.demo)).toEqual([])
    expect([...server.db.keys()].some((k) => k.startsWith('exercise_sets'))).toBe(false)
  })

  it('never wipes the server from an empty device', async () => {
    const server = fakeRemote()
    await device(server, sampleData()).sync()
    const size = server.db.size
    useStore.setState(initial)
    await device(server, initial).sync()
    expect(server.db.size).toBe(size)
  })

  it('takes one-sided changes and flags two-sided ones', () => {
    const k = 'water|1'
    expect(merge({ [k]: '1' }, { [k]: '2' }, { [k]: '3' }).conflicts.has(k)).toBe(true)
    expect(merge({ [k]: '1' }, { [k]: '1' }, { [k]: '3' }).merged).toEqual({ [k]: '3' })
    expect(merge({ [k]: '1' }, { [k]: '2' }, { [k]: '1' }).merged).toEqual({ [k]: '2' })
  })
})

describe('sync conflicts and incremental updates', () => {
  const rename = (d: Data, name: string): Data => ({ ...d, workouts: d.workouts.map((w) => (w.demo ? w : { ...w, name })) })
  const nameOf = (d: Data) => d.workouts.find((w) => !w.demo)?.name
  async function twoDevices() {
    const server = fakeRemote()
    const a = device(server, sampleData())
    await a.sync()
    const b = device(server, initial)
    await b.sync()
    return { server, a, b }
  }

  it('overwrites neither copy until the user chooses', async () => {
    const { server, a, b } = await twoDevices()
    a.data = rename(a.data, 'From A')
    b.data = rename(b.data, 'From B')
    await a.sync()
    const [conflict, ...rest] = await b.sync()
    expect(rest).toEqual([])
    expect(conflict).toMatchObject({ table: 'workout_sessions', mine: { name: 'From B' }, theirs: { name: 'From A' } })
    expect(nameOf(b.data)).toBe('From B')
    expect(server.db.get('workout_sessions|a-w1')!.name).toBe('From A')
    // Still there on the next sync, even though nothing new was downloaded.
    expect(await b.sync()).toHaveLength(1)
    expect(server.db.get('workout_sessions|a-w1')!.name).toBe('From A')
  })

  for (const keep of ['mine', 'theirs'] as const) {
    it(`applies the choice to keep ${keep}`, async () => {
      const { server, a, b } = await twoDevices()
      a.data = rename(a.data, 'From A')
      b.data = rename(b.data, 'From B')
      await a.sync()
      b.resolve((await b.sync())[0], keep)
      expect(await b.sync()).toEqual([])
      const expected = keep === 'mine' ? 'From B' : 'From A'
      expect(nameOf(b.data)).toBe(expected)
      expect(server.db.get('workout_sessions|a-w1')!.name).toBe(expected)
      await a.sync()
      expect(nameOf(a.data)).toBe(expected)
    })
  }

  it('keeps a workout’s sets when deletion collides with an edit', async () => {
    const { server, a, b } = await twoDevices()
    a.data = rename(a.data, 'Edited on A')
    await a.sync()
    b.data = { ...b.data, workouts: [] }
    const [conflict] = await b.sync()
    expect(conflict.mine).toBeNull()
    expect([...server.db.keys()].filter((k) => k.startsWith('exercise_sets'))).toHaveLength(2)
    b.resolve(conflict, 'theirs')
    await b.sync()
    expect(b.data.workouts.find((w) => !w.demo)!.exercises[0].sets).toHaveLength(2)
  })

  it('downloads only what changed after the first sync', async () => {
    const { server, a, b } = await twoDevices()
    await a.sync()
    await a.sync()
    expect(server.state.pulled).toBe(0)
    b.data = { ...b.data, water: [...b.data.water, { id: 'b-h9', date: '2026-01-04', ml: 300 }] }
    await b.sync()
    await a.sync()
    expect(server.state.pulled).toBeLessThan(5)
    expect(a.data.water.some((w) => w.id === 'b-h9')).toBe(true)
  })

  it('writes nothing if the server changed mid-sync, then recovers', async () => {
    const { server, a, b } = await twoDevices()
    b.data = rename(b.data, 'From B')
    a.data = rename(a.data, 'From A')
    const apply = server.remote.apply
    server.remote.apply = async (ops, since) => {
      server.remote.apply = apply
      await a.sync()
      return apply(ops, since)
    }
    await expect(b.sync()).rejects.toThrow('sync_conflict')
    expect(server.db.get('workout_sessions|a-w1')!.name).toBe('From A')
    expect(await b.sync()).toHaveLength(1)
  })
})
