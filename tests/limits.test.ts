import { beforeEach, describe, expect, it } from 'vitest'
import { exerciseById, registerCustomExercises } from '../src/data/exercises'
import { overloadFor } from '../src/engine/adaptive'
import { buildConstraints, isAllowed, restrictionReasons } from '../src/engine/constraints'
import { generateSession, type TrainingInput } from '../src/engine/generator'
import { makeSafe, substitutes, swapExercise } from '../src/engine/modify'
import { fromRows, toRows } from '../src/services/sync/rows'
import type { CustomExercise, ExerciseLimits, WorkoutLog } from '../src/types'
import { sampleData } from './helpers'

const limits: ExerciseLimits = { stresses: [], needs: [], level: 'beginner', impact: false }
const make = (id: string, patch: Partial<CustomExercise> = {}): CustomExercise =>
  ({ id: `custom-ex-${id}`, name: id, muscle: 'Legs', muscles: ['quads'], equipment: 'bodyweight', measure: 'reps', ...patch })
const checked = make('checked', { limits })
const unchecked = make('unchecked')
const knee = make('knee', { limits: { ...limits, stresses: ['knee'] } })
const barbell = make('barbell', { limits: { ...limits, needs: ['barbell'], level: 'advanced', impact: true } })
const gone = make('gone', { limits, archived: true })

const profile = { ...sampleData().profile!, age: 30, experience: 'beginner' as const, availableEquipment: [], limitations: '', avoidAreas: [] }
const open = buildConstraints(profile)
const sore = buildConstraints({ ...profile, avoidAreas: ['knee'] })
const input: TrainingInput = { profile, prefs: { favorites: [], avoided: [] }, workouts: [], adjustments: [], checkIns: [], today: '2026-03-18' }
const ids = (list: { id: string }[]) => list.map((e) => e.id)

beforeEach(() => registerCustomExercises([checked, unchecked, knee, barbell, gone]))

describe('limits on custom exercises', () => {
  it('never suggests one without details, one with partial details, or a removed one', () => {
    expect(isAllowed(exerciseById(unchecked.id), open)).toBe(false)
    expect(isAllowed(exerciseById(gone.id), open)).toBe(false)
    expect(isAllowed(exerciseById('custom-ex-never-existed'), open)).toBe(false)
    registerCustomExercises([make('partial', { limits: { stresses: [] } as unknown as ExerciseLimits })])
    expect(exerciseById('custom-ex-partial').custom?.assessed).toBe(false)
  })

  it('applies the same checks as the library and says which one failed', () => {
    expect(isAllowed(exerciseById(checked.id), sore)).toBe(true)
    expect(isAllowed(exerciseById(knee.id), open)).toBe(true)
    expect(isAllowed(exerciseById(knee.id), sore)).toBe(false)
    expect(restrictionReasons(exerciseById(knee.id), sore)).toEqual(['Loads your knee, which you’re protecting.'])
    expect(restrictionReasons(exerciseById(barbell.id), { ...open, noImpact: true }).join(' ')).toMatch(/High impact.*barbell.*advanced/)
  })

  it('offers only checked, unrestricted ones as substitutes, after library matches', () => {
    const offered = ids(substitutes('bw-squat', open))
    expect(offered).toContain(checked.id)
    expect(offered).toContain(knee.id)
    for (const e of [unchecked, barbell, gone]) expect(offered).not.toContain(e.id)
    expect(offered.indexOf(checked.id)).toBeGreaterThan(offered.findIndex((id) => !id.startsWith('custom-')))
    expect(ids(substitutes('bw-squat', sore))).not.toContain(knee.id)
    expect(ids(substitutes('plank', open))).not.toContain(checked.id)
  })

  it('refuses to swap one into a plan, and takes it out of a plan once it no longer passes', () => {
    const plan = generateSession(input, { id: 'p', focus: 'legs' })
    const target = plan.exercises.find((p) => exerciseById(p.exerciseId).muscle === 'Legs')!.exerciseId
    expect(swapExercise(plan, target, unchecked.id, input, open)).toBe(plan)
    const swapped = swapExercise(plan, target, knee.id, input, open)
    expect(ids(swapped.exercises.map((p) => ({ id: p.exerciseId })))).toContain(knee.id)
    expect(swapped.exercises.find((p) => p.exerciseId === knee.id)!.why).toMatch(/isn’t a medical check/)
    expect(makeSafe(swapped, input, sore).exercises.map((p) => p.exerciseId)).not.toContain(knee.id)
  })

  it('gives no progression advice until the exercise has been checked', () => {
    const log = (id: string, date: string, exerciseId: string): WorkoutLog =>
      ({ id, date, name: id, durationMin: 20, exercises: [{ exerciseId, sets: [{ weight: 0, reps: 15, done: true }] }], feedback: { difficulty: 2, fatigue: 2, discomfort: false, discomfortNotes: '' } as WorkoutLog['feedback'] })
    const history = (exerciseId: string) => ({ ...input, workouts: [log('a', '2026-03-10', exerciseId), log('b', '2026-03-12', exerciseId)] })
    expect(overloadFor(history(checked.id), checked.id)).not.toBeNull()
    expect(overloadFor(history(unchecked.id), unchecked.id)).toBeNull()
  })

  it('keeps the details through sync', () => {
    const data = { ...sampleData(), customExercises: [knee, unchecked] }
    expect(fromRows(toRows(data), data).customExercises).toEqual([knee, unchecked])
  })
})
