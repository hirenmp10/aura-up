import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { daysSinceBackup, MAX_BACKUP_BYTES, parseBackup, realRecords, restoreBackup } from '../src/services/backup'
import { exportAll } from '../src/services/privacy'
import { saveHealth, storage } from '../src/services/storage'
import { initial, useStore, type Data } from '../src/store/useStore'
import type { WorkoutLog } from '../src/types'

const feedback = { difficulty: 3, energy: 3, fatigue: 3, satisfaction: 3, discomfort: false, discomfortNotes: '' }
const workout = (id: string, date: string, demo = false): WorkoutLog => ({ id, date, name: 'Push', durationMin: 30, feedback, exercises: [], ...(demo && { demo: true }) })
const sample = (): Data => ({
  ...initial,
  workouts: [workout('w1', '2026-03-01'), workout('w2', '2026-03-03'), workout('d1', '2026-03-02', true)],
  weights: [{ date: '2026-03-01', kg: 70 }],
  water: [{ id: 'h1', date: '2026-03-01', ml: 500 }],
})
const file = (d: Data) => exportAll(d)

beforeEach(() => { localStorage.clear(); useStore.setState({ ...initial }) })

describe('backup files', () => {
  it('round-trips an export: same records, demo data counted separately', () => {
    const parsed = parseBackup(file(sample()))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.data.workouts.map((w) => w.id)).toEqual(['w1', 'w2', 'd1'])
    expect(parsed.summary).toMatchObject({ workouts: 2, weights: 1, water: 1, food: 0 })
    expect(parsed.summary.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('brings an older backup up to the current shape', () => {
    const old = JSON.stringify({ app: 'Aura-Up', data: { workouts: [workout('w1', '2026-03-01')] } })
    const parsed = parseBackup(old)
    expect(parsed.ok && parsed.data.coach).toEqual(initial.coach)
    expect(parsed.ok && parsed.data.food).toEqual([])
  })

  it.each([
    ['not JSON', 'hello', /isn’t readable JSON/],
    ['another app', JSON.stringify({ app: 'Other', data: {} }), /isn’t an Aura-Up backup/],
    ['no data', JSON.stringify({ app: 'Aura-Up' }), /isn’t an Aura-Up backup/],
    ['a section of the wrong type', JSON.stringify({ app: 'Aura-Up', data: { workouts: 'lots' } }), /“workouts” section is damaged/],
    ['a record without a date', JSON.stringify({ app: 'Aura-Up', data: { food: [{ id: 'x' }] } }), /“food” records are damaged/],
    ['a profile that is not an object', JSON.stringify({ app: 'Aura-Up', data: { profile: 'me' } }), /“profile” section is damaged/],
  ])('refuses %s and changes nothing', (_, text, error) => {
    const parsed = parseBackup(text)
    expect(parsed.ok).toBe(false)
    expect(!parsed.ok && parsed.error).toMatch(error)
  })

  it('refuses a file far larger than any real backup', () => {
    expect(parseBackup(' '.repeat(MAX_BACKUP_BYTES + 1))).toMatchObject({ ok: false })
  })

  it('ignores sections it does not know', () => {
    const parsed = parseBackup(JSON.stringify({ app: 'Aura-Up', data: { unknownThing: [1, 2], workouts: [] } }))
    expect(parsed.ok && 'unknownThing' in parsed.data).toBe(false)
  })
})

describe('restore', () => {
  it('replaces the records on this device, and never restores a workout in progress', () => {
    useStore.setState({ workouts: [workout('mine', '2026-02-01')], session: { started: 1 } as never })
    const parsed = parseBackup(file(sample()))
    if (!parsed.ok) throw new Error('expected a valid backup')
    restoreBackup(parsed.data)
    const now = useStore.getState()
    expect(now.workouts.map((w) => w.id)).toEqual(['w1', 'w2', 'd1'])
    expect(now.session).toBeNull()
    expect(now.rest).toBeNull()
  })

  it('counts only the person’s own records', () => {
    expect(realRecords(sample())).toBe(4)
  })
})

describe('backup reminders', () => {
  it('knows when the last backup was', () => {
    expect(daysSinceBackup('2026-03-20')).toBeNull()
    storage.setItem('fitnessapp:last-backup', '2026-03-01T08:00:00.000Z')
    expect(daysSinceBackup('2026-03-20')).toBe(19)
    expect(daysSinceBackup('2026-03-01')).toBe(0)
  })
})

describe('saving to this browser', () => {
  const real = localStorage.setItem
  afterEach(() => { localStorage.setItem = real; storage.setItem('probe', 'ok') })

  it('reports a failed save, and clears the warning once a save works again', () => {
    const seen = vi.fn()
    const stop = saveHealth.subscribe(seen)
    localStorage.setItem = () => { throw new DOMException('full', 'QuotaExceededError') }
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    storage.setItem('fitnessapp:v1', '{}')
    expect(saveHealth.failed()).toBe(true)
    localStorage.setItem = real
    storage.setItem('fitnessapp:v1', '{}')
    expect(saveHealth.failed()).toBe(false)
    expect(seen).toHaveBeenCalledTimes(2)
    stop()
  })
})
