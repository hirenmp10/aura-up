import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { dataKey, followOtherTabs, openOwner } from '../src/services/owner'
import { completedLog } from '../src/store/recovery'
import { initial, useStore } from '../src/store/useStore'
import type { Session } from '../src/types'

const start = () => {
  useStore.getState().startCustom('pushup')
  useStore.getState().updateSet(0, 0, { done: true, reps: 12 })
}
/** What a page reload does: memory is lost, storage is read again. */
async function reload() {
  const key = useStore.persist.getOptions().name!
  const saved = localStorage.getItem(key)!
  useStore.setState(initial)
  localStorage.setItem(key, saved)
  await useStore.persist.rehydrate()
}

beforeEach(() => {
  localStorage.clear()
  openOwner(null)
  useStore.setState({ ...initial, profile: DEFAULT_PROFILE })
})

describe('unfinished workout recovery', () => {
  it('survives a reload with its sets and rest timer', async () => {
    start()
    useStore.getState().startRest(90)
    const before = useStore.getState()
    await reload()
    expect(useStore.getState().session).toEqual(before.session)
    expect(useStore.getState().rest).toEqual(before.rest)
  })

  it('saves a workout once, however often it is finished', () => {
    start()
    const session = useStore.getState().session!
    const first = useStore.getState().finishWorkout()!
    expect(useStore.getState().finishWorkout()).toBeNull()
    // A stale screen still holding the same session.
    useStore.setState({ session })
    expect(useStore.getState().finishWorkout()!.id).toBe(first.id)
    expect(useStore.getState().workouts).toHaveLength(1)
    expect(useStore.getState().session).toBeNull()
  })

  it('records an interrupted workout on the day it happened, with its real length', () => {
    const startedAt = new Date(2026, 0, 5, 18, 0).getTime()
    const session: Session = {
      id: 's', name: 'Push', startedAt, updatedAt: startedAt + 25 * 60000,
      exercises: [{ exerciseId: 'pushup', sets: [{ weight: 0, reps: 10, done: true }] }],
    }
    expect(completedLog(session, new Date(2026, 0, 7, 9, 0).getTime(), 'x')).toMatchObject({ id: 's', date: '2026-01-05', durationMin: 25 })
    expect(completedLog(session, startedAt + 40 * 60000, 'x')).toMatchObject({ durationMin: 40 })
  })

  it('can be discarded without saving anything', () => {
    start()
    useStore.getState().discardWorkout()
    expect(useStore.getState()).toMatchObject({ session: null, rest: null, workouts: [] })
  })

  it('stays with the account it belongs to', () => {
    openOwner('alice')
    useStore.setState({ ...initial, profile: DEFAULT_PROFILE })
    start()
    openOwner('bob')
    expect(useStore.getState().session).toBeNull()
    openOwner(null)
    expect(useStore.getState().session).toBeNull()
    openOwner('alice')
    expect(useStore.getState().session!.exercises[0].sets[0].reps).toBe(12)
  })

  it('picks up changes saved by another tab, for the current account only', async () => {
    let fire = (_: { key: string; newValue: string }) => {}
    followOtherTabs({ addEventListener: (_: string, fn: never) => { fire = fn } } as never)
    start()
    const key = dataKey(null)
    const saved = JSON.parse(localStorage.getItem(key)!)
    const other = JSON.stringify({ ...saved, state: { ...saved.state, session: null, rest: null } })
    localStorage.setItem(dataKey('bob'), other)
    fire({ key: dataKey('bob'), newValue: other })
    expect(useStore.getState().session).not.toBeNull()
    localStorage.setItem(key, other)
    fire({ key, newValue: other })
    await Promise.resolve()
    expect(useStore.getState().session).toBeNull()
  })
})
