/** Sprint 05 onboarding: goals separate from disciplines, older profiles unchanged, and a preview that matches what is saved. */
import { describe, expect, it } from 'vitest'
import { setFeeling } from '../src/components/onboarding/CoachingFields'
import { previewWeek } from '../src/components/onboarding/PlanPreview'
import { choosePrimary, GOAL_CHOICES, GOAL_INFO, primaryGoal, secondaryGoals, toggleSecondary } from '../src/data/goals'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { estimateTargets } from '../src/lib/calc'
import { estimateNutrition } from '../src/nutrition/estimate'
import { fromRows, toRows } from '../src/services/sync/rows'
import { buildContext } from '../src/services/coachContext'
import { parseRequest } from '../supabase/functions/_shared/protocol'
import { ensurePlan } from '../src/store/training'
import { initial, type Data } from '../src/store/useStore'
import type { Profile } from '../src/types'

const MONDAY = '2026-03-02'

describe('goal choices', () => {
  it('offers the eight goals, each mapped to an engine goal', () => {
    expect(GOAL_CHOICES).toEqual(['fat_loss', 'muscle', 'recomp', 'strength', 'endurance', 'mobility', 'general', 'skills'])
    for (const g of GOAL_CHOICES) expect(choosePrimary(DEFAULT_PROFILE, g).goal).toBe(GOAL_INFO[g].engine)
  })

  it('reads an older profile that has only `goal`', () => {
    expect(primaryGoal({ goal: 'lose' })).toBe('fat_loss')
    expect(primaryGoal({ goal: 'maintain' })).toBe('general')
    expect(secondaryGoals({ goal: 'lose' })).toEqual([])
  })

  it('falls back to the engine goal if the two disagree (for example after a sync from another device)', () => {
    expect(primaryGoal({ goal: 'strength', goals: { primary: 'recomp', secondary: [] } })).toBe('strength')
  })

  it('keeps at most two secondary goals, never the primary', () => {
    let p: Pick<Profile, 'goal' | 'goals'> = choosePrimary(DEFAULT_PROFILE, 'muscle')
    for (const g of ['mobility', 'endurance', 'skills', 'muscle'] as const) p = { ...p, ...toggleSecondary(p, g) }
    expect(secondaryGoals(p)).toEqual(['endurance', 'skills'])
    p = { ...p, ...choosePrimary(p, 'skills') }
    expect(secondaryGoals(p)).toEqual(['endurance'])
  })

  it('recomposition trains like muscle gain but eats near maintenance', () => {
    const recomp = { ...DEFAULT_PROFILE, ...choosePrimary(DEFAULT_PROFILE, 'recomp') }
    const muscle = { ...DEFAULT_PROFILE, ...choosePrimary(DEFAULT_PROFILE, 'muscle') }
    const general = { ...DEFAULT_PROFILE, ...choosePrimary(DEFAULT_PROFILE, 'general') }
    expect(recomp.goal).toBe('build')
    expect(estimateTargets(recomp).kcal).toBe(estimateTargets(general).kcal)
    expect(estimateTargets(recomp).kcal).toBeLessThan(estimateTargets(muscle).kcal)
    expect(estimateTargets(recomp).protein).toBe(estimateTargets(muscle).protein)
    const prefs = initial.nutritionPrefs
    expect(estimateNutrition(recomp, prefs).kcal).toBe(estimateNutrition(general, prefs).kcal)
    expect(estimateNutrition(recomp, prefs).kcal).toBeLessThan(estimateNutrition(muscle, prefs).kcal)
    expect(estimateNutrition(recomp, prefs).protein).toBeGreaterThan(estimateNutrition(general, prefs).protein)
    expect(estimateNutrition(recomp, prefs).assumptions.join(' ')).toMatch(/Recomposition/)
  })

  it('keeps the chosen goals on this device through a sync round trip', () => {
    const profile = { ...DEFAULT_PROFILE, ...choosePrimary(DEFAULT_PROFILE, 'recomp'), goals: { primary: 'recomp' as const, secondary: ['mobility' as const] } }
    const d: Data = { ...initial, profile }
    const back = fromRows(toRows(d), d)
    expect(back.profile?.goals).toEqual({ primary: 'recomp', secondary: ['mobility'] })
    expect(primaryGoal(back.profile!)).toBe('recomp')
  })
})

describe('Coach context', () => {
  it('names the chosen goals, and the request still validates', () => {
    const profile = { ...DEFAULT_PROFILE, ...choosePrimary(DEFAULT_PROFILE, 'recomp'), goals: { primary: 'recomp' as const, secondary: ['mobility' as const] } }
    const d: Data = { ...initial, profile, coach: { ...initial.coach, personalise: true } }
    const context = buildContext({ ...d, ...ensurePlan(d, MONDAY) }, MONDAY)
    expect(context).toMatchObject({ profile: { goal: 'build', goals: { primary: 'recomp', secondary: ['mobility'] } } })
    expect(parseRequest({ version: 1, question: 'what should I focus on?', history: [], context })).not.toBeNull()
  })
})

describe('onboarding plan preview', () => {
  it('shows exactly the week that is saved, skipped exercises included', () => {
    const profile: Profile = { ...DEFAULT_PROFILE, ...choosePrimary(DEFAULT_PROFILE, 'fat_loss'), trainingDays: [0, 2, 4], daysPerWeek: 3 }
    const prefs = setFeeling({ favorites: [], avoided: [] }, 'burpee', 'avoid')
    const { plan } = previewWeek(profile, prefs, MONDAY)
    const d: Data = { ...initial, profile, exercisePrefs: prefs }
    const saved = ensurePlan(d, MONDAY).weekPlans!.find((w) => w.weekStart === MONDAY)!
    expect(saved.days).toEqual(plan.days)
    const ids = plan.days.flatMap((x) => x.session?.exercises.map((p) => p.exerciseId) ?? [])
    expect(ids.length).toBeGreaterThan(0)
    expect(ids).not.toContain('burpee')
  })

  it('likes and skips are exclusive and can be cleared', () => {
    let prefs = setFeeling({ favorites: [], avoided: [] }, 'pushup', 'favorite')
    prefs = setFeeling(prefs, 'pushup', 'avoid')
    expect(prefs).toEqual({ favorites: [], avoided: ['pushup'] })
    expect(setFeeling(prefs, 'pushup', null)).toEqual({ favorites: [], avoided: [] })
  })
})
