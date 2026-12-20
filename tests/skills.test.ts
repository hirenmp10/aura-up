/** Sprint 05 skill journey: goals are not mastery, assistance never counts, advanced steps stay restricted. */
import { describe, expect, it } from 'vitest'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { buildConstraints } from '../src/engine/constraints'
import { parseGoal, skillJourney } from '../src/engine/skills'
import type { WorkoutLog } from '../src/types'

const TODAY = '2026-03-10'
const beginner = buildConstraints({ ...DEFAULT_PROFILE, experience: 'beginner', availableEquipment: [] })
const advanced = buildConstraints({ ...DEFAULT_PROFILE, experience: 'advanced', availableEquipment: ['pullup_bar', 'bench'] })
const log = (date: string, id: string, reps: number[], extra: Partial<WorkoutLog> = {}): WorkoutLog => ({
  id: date + id, date, name: 'x', durationMin: 20, exercises: [{ exerciseId: id, sets: reps.map((r) => ({ weight: 0, reps: r, done: true })) }], ...extra,
})
const comfy = (id: string) => ({ feedback: { difficulty: 2, energy: 3, fatigue: 2, satisfaction: 4, discomfort: false, discomfortNotes: '' }, practice: { [id]: { feeling: 'Comfortable' as const, control: 'Controlled' as const } } })
const ladder = (list: WorkoutLog[], id: string, c = beginner) => skillJourney(list, TODAY, c).find((l) => l.id === id)!

describe('skill journey', () => {
  it('covers push-ups, pull-ups, dips, squats, core with the L-sit, and handstand prep', () => {
    const ids = skillJourney([], TODAY, beginner).map((l) => l.id)
    expect(ids).toEqual(expect.arrayContaining(['pushup', 'pullup', 'dip', 'squat', 'core', 'overhead']))
    expect(ladder([], 'core').steps.at(-1)!.id).toBe('tuck-lsit')
    expect(ladder([], 'overhead').note).toMatch(/handstand/i)
  })

  it('parses step goals', () => {
    expect(parseGoal('3 × 30 s with relaxed breathing')).toEqual({ sets: 3, reps: 30 })
    expect(parseGoal('3 × 10 each side')).toEqual({ sets: 3, reps: 10 })
    expect(parseGoal(undefined)).toBeNull()
  })

  it('marks a goal reached, but suggests moving on only after two comfortable, controlled days', () => {
    const once = [log('2026-03-02', 'knee-pushup', [12, 12, 12])]
    const l = ladder(once, 'pushup')
    expect(l.steps[l.current]).toMatchObject({ id: 'knee-pushup', state: 'goal', goalOn: '2026-03-02' })
    expect(l.review).toBe(false)
    const twice = [log('2026-03-02', 'knee-pushup', [12, 12, 12], comfy('knee-pushup')), log('2026-03-05', 'knee-pushup', [12, 12, 12], comfy('knee-pushup'))]
    expect(ladder(twice, 'pushup')).toMatchObject({ review: true, next: { id: 'pushup' } })
  })

  it('reps alone without self-reports never trigger a review', () => {
    const many = ['2026-03-02', '2026-03-04', '2026-03-06', '2026-03-08'].map((d) => log(d, 'knee-pushup', [30, 30, 30]))
    expect(ladder(many, 'pushup').review).toBe(false)
  })

  it('assisted sets are counted separately and never reach a goal', () => {
    const assisted = [log('2026-03-02', 'band-pullup', [10, 10, 10], { practice: { 'band-pullup': { assistance: 'Band' } } })]
    const step = ladder(assisted, 'pullup', advanced).steps.find((s) => s.id === 'band-pullup')!
    expect(step).toMatchObject({ sessions: 0, assistedSessions: 1 })
    expect(step.state).not.toBe('goal')
    expect(step.goalOn).toBeUndefined()
  })

  it('advanced steps stay restricted for a beginner, and sample data never counts', () => {
    const l = ladder([log('2026-03-02', 'pushup', [12, 12, 12], { demo: true })], 'pushup')
    expect(l.steps.find((s) => s.id === 'archer-pushup')!.state).toBe('restricted')
    expect(l.steps.every((s) => s.sessions === 0)).toBe(true)
  })
})
