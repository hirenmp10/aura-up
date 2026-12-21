import { describe, expect, it } from 'vitest'
import { exerciseById } from '../src/data/exercises'
import { focusWorkout } from '../src/data/focusWorkouts'
import { GRIP_P50 } from '../src/data/strengthNorms'
import { ageStrength, applyFit, bmiOf, fitFor, startLevel } from '../src/engine/personalise'
import type { Profile, WorkoutLog } from '../src/types'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'

const person = (p: Partial<Profile> = {}): Profile => ({ ...DEFAULT_PROFILE, name: 'Test', age: 28, sex: 'female', heightCm: 165, weightKg: 60, intensity: 'moderate', limitations: '', ...p } as Profile)
const items = (area: Parameters<typeof focusWorkout>[0], level: Parameters<typeof focusWorkout>[1]) =>
  focusWorkout(area, level)!.items.map(([exerciseId, amount, sets = 1]) => ({ exerciseId, amount, sets }))

describe('personalised workouts', () => {
  it('follows the published median strength curve for age and sex (Dodds et al. 2014, table 2)', () => {
    expect(GRIP_P50.male.find(([a]) => a === 30)![1]).toBe(51)
    expect(GRIP_P50.female.find(([a]) => a === 70)![1]).toBe(24)
    expect(ageStrength(25, 'male')).toBe(1)
    expect(ageStrength(70, 'male')).toBeCloseTo(39 / 51, 5)
    expect(ageStrength(70, 'female')).toBeCloseTo(24 / 31, 5)
    expect(ageStrength(62, 'male')).toBeCloseTo((45 + (43 - 45) * 2 / 5) / 51, 5)
    expect(ageStrength(70, 'unspecified')).toBeCloseTo((39 / 51 + 24 / 31) / 2, 5)
    expect(ageStrength(99, 'female')).toBeCloseTo(14 / 31, 5)
  })

  it('leaves the plan alone for a 28-year-old of healthy weight at moderate effort', () => {
    const fit = fitFor(person(), [], 'focus:abs:')
    expect(fit.factor).toBe(1)
    expect(fit.reasons).toEqual([])
    expect(applyFit(items('abs', 'beginner'), fit).items).toEqual(items('abs', 'beginner'))
  })

  it('at 70 scales amounts to the median for the age, adds rest and drops jumping', () => {
    const fit = fitFor(person({ age: 70 }), [], 'focus:full-body:')
    expect(fit.factor).toBe(0.77)
    expect(fit.restSec).toBe(10)
    expect(fit.reasons.find((r) => r.basis === 'research')?.text).toMatch(/77%.*women aged 70.*Dodds et al\. 2014/)
    const { items: out, changes } = applyFit(items('full-body', 'intermediate'), fit)
    expect(out.every((it) => !exerciseById(it.exerciseId).impact)).toBe(true)
    expect(changes.length).toBeGreaterThan(0)
  })

  it('swaps jumping moves for low-impact ones from a BMI of 30 (WHO obesity)', () => {
    const p = person({ heightCm: 170, weightKg: 95 })
    expect(bmiOf(p)).toBeCloseTo(32.9, 1)
    const fit = fitFor(p, [], 'focus:full-body:')
    expect(fit.reasons.some((r) => r.basis === 'standard' && /BMI 32\.9/.test(r.text))).toBe(true)
    const { items: out, changes } = applyFit([{ exerciseId: 'jumping-jack', amount: 30, sets: 1 }, { exerciseId: 'squat-jump', amount: 12, sets: 2 }], fit)
    expect(changes).toEqual([{ from: 'jumping-jack', to: 'step-jack' }, { from: 'squat-jump', to: 'bw-squat' }])
    expect(out.map((x) => x.exerciseId)).toEqual(['step-jack', 'bw-squat'])
    expect(out[1]).toMatchObject({ amount: 12, sets: 2 })
  })

  it('uses your ratings: a hard last workout makes the next 10% easier, discomfort 15%', () => {
    const log = (difficulty: number, discomfort = false): WorkoutLog => ({ id: String(Math.random()), date: '2026-12-01', planId: 'focus:abs:beginner', feedback: { difficulty, energy: 3, fatigue: 3, satisfaction: 3, discomfort, discomfortNotes: '' } } as WorkoutLog)
    expect(fitFor(person(), [log(5), log(4)], 'focus:abs:').factor).toBe(0.9)
    expect(fitFor(person(), [log(1)], 'focus:abs:').factor).toBe(1.1)
    expect(fitFor(person(), [log(3, true)], 'focus:abs:').factor).toBe(0.85)
    expect(fitFor(person(), [log(5)], 'focus:arms:').factor).toBe(1) // another kind of workout
  })

  it('keeps changes within 50–120% and respects protected areas and safety caps', () => {
    expect(fitFor(person({ age: 90, intensity: 'light' }), [], 'x').factor).toBe(0.5)
    const knee = fitFor(person({ avoidAreas: ['knee'] }), [], 'x')
    const { items: out } = applyFit([{ exerciseId: 'lunge', amount: 10, sets: 1 }, { exerciseId: 'plank', amount: 30, sets: 1 }], knee)
    expect(out.map((x) => x.exerciseId)).toEqual(['plank'])
    expect(startLevel(person({ experience: 'advanced', age: 16 }))).toBe('intermediate')
    expect(startLevel(person({ experience: 'advanced' }))).toBe('advanced')
  })
})
