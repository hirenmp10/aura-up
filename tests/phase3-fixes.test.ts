import { beforeEach, describe, expect, it } from 'vitest'
import { EXERCISES, exerciseById } from '../src/data/exercises'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { buildConstraints, isAllowed, protectedAreas } from '../src/engine/constraints'
import { readLimitations } from '../src/engine/limitations'
import { openOwner } from '../src/services/owner'
import { currentPlan, ensurePlan, planConflicts, rebuildPlan, setDaySession } from '../src/store/training'
import { initial, useStore, type Data } from '../src/store/useStore'

const TODAY = '2026-03-02'
const base: Data = { ...initial, profile: { ...DEFAULT_PROFILE, name: 'T' } }

describe('physical limitations', () => {
  it.each(['no knee problems', 'No pain in my knee.', 'no knee or back issues', 'my knee is fine'])('reads “%s” as not a limitation', (text) => {
    expect(readLimitations(text).areas).toEqual([])
    expect(readLimitations(text).ambiguous).toEqual([])
  })

  it('protects a real problem and asks about an unclear one', () => {
    expect(readLimitations('sore left knee').areas).toEqual(['knee'])
    const old = readLimitations('I had a shoulder injury years ago')
    expect(old.ambiguous).toEqual(['shoulder'])
    // cautious until the user answers
    expect(protectedAreas({ limitations: 'I had a shoulder injury years ago' })).toEqual(['shoulder'])
    expect(protectedAreas({ limitations: 'I had a shoulder injury years ago', okAreas: ['shoulder'] })).toEqual([])
  })
})

describe('plan edits survive regeneration', () => {
  const edited = () => {
    const d = { ...base, ...ensurePlan(base, TODAY) }
    const day = currentPlan(d, TODAY)!.days.find((x) => x.session)!
    const session = { ...day.session!, title: 'My own session' }
    return { d: { ...d, ...setDaySession(d, day.date, session) } as Data, date: day.date }
  }
  const titleOn = (d: Data, date: string) => currentPlan(d, TODAY)!.days.find((x) => x.date === date)!.session?.title

  it('keeps an edited day when the profile changes', () => {
    const { d, date } = edited()
    const changed = { ...d, profile: { ...d.profile!, sessionMinutes: 30 } }
    expect(titleOn({ ...changed, ...ensurePlan(changed, TODAY) }, date)).toBe('My own session')
  })

  it('discards edits only when asked', () => {
    const { d, date } = edited()
    expect(titleOn({ ...d, ...rebuildPlan(d, false, TODAY) }, date)).toBe('My own session')
    expect(titleOn({ ...d, ...rebuildPlan(d, true, TODAY) }, date)).not.toBe('My own session')
  })

  it('reports a conflict before changing an edited day', () => {
    const { d } = edited()
    const hurt = { ...d, profile: { ...d.profile!, avoidAreas: ['knee', 'shoulder', 'wrist'] } }
    expect(planConflicts(hurt, currentPlan(hurt, TODAY), TODAY).length).toBeGreaterThan(0)
    const fixed = { ...hurt, ...rebuildPlan(hurt, false, TODAY) }
    expect(planConflicts(fixed, currentPlan(fixed, TODAY), TODAY)).toEqual([])
  })
})

describe('bodyweight variety', () => {
  it('offers several equipment-free choices for the main muscle groups', () => {
    const c = buildConstraints({ ...DEFAULT_PROFILE, availableEquipment: [], goal: 'bodyweight' })
    const allowed = EXERCISES.filter((e) => isAllowed(e, c))
    for (const muscle of ['Legs', 'Chest', 'Back', 'Core'] as const) expect(allowed.filter((e) => e.muscle === muscle).length, muscle).toBeGreaterThanOrEqual(2)
    expect(allowed.every((e) => exerciseById(e.id).needs.length === 0)).toBe(true)
  })
})

describe('rest timer', () => {
  beforeEach(() => {
    localStorage.clear()
    openOwner(null)
  })

  it('is cleared when the workout is finished', () => {
    const s = useStore.getState()
    s.completeOnboarding({ ...DEFAULT_PROFILE, name: 'R' }, false)
    useStore.setState({
      session: { name: 'x', startedAt: Date.now(), exercises: [{ exerciseId: 'pushup', sets: [{ weight: 0, reps: 8, done: true }] }] },
      rest: { endsAt: Date.now() + 60000, total: 60 } as never,
    })
    useStore.getState().finishWorkout()
    expect(useStore.getState().rest).toBeNull()
  })
})
