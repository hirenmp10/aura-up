/** Sprint 05: edits on a Coach workout card are previews, re-checked, and saved only when confirmed. */
import { describe, expect, it } from 'vitest'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { exerciseById } from '../src/data/exercises'
import { isAllowed } from '../src/engine/constraints'
import { constraintsFor } from '../src/engine/generator'
import { makeHarder } from '../src/engine/modify'
import { decide, previewKey, propose, refineWorkout, replacementsFor, type Proposal } from '../src/services/coachActions'
import { addMessage } from '../src/store/coach'
import { currentPlan, ensurePlan, trainingInput } from '../src/store/training'
import { initial, type Data } from '../src/store/useStore'
import type { AiAction } from '../supabase/functions/_shared/protocol'

const MONDAY = '2026-03-02'
let n = 0
const newId = () => `id${n++}`
function data(over: Partial<Data> = {}, profile: object = {}): Data {
  const d: Data = { ...initial, profile: { ...DEFAULT_PROFILE, trainingDays: [0, 2, 4], daysPerWeek: 3, ...profile }, ...over }
  return { ...d, ...ensurePlan(d, MONDAY) }
}
const today = (d: Data) => currentPlan(d, MONDAY)!.days.find((x) => x.date === MONDAY)!.session!
const offered = (d: Data, action: AiAction): Data => ({ ...d, ...addMessage(d, 'c', { id: 'm', role: 'coach', text: 'x', date: MONDAY, proposals: [{ action, preview: previewKey(propose(action, d, MONDAY)) }] }, MONDAY) })
const action: AiAction = { type: 'generate_workout', focus: 'full', minutes: 45 }
const ok = (r: ReturnType<typeof propose>) => { expect(r).not.toHaveProperty('rejected'); return r as Proposal }

describe('workout cards', () => {
  it('carry the session details the card shows', () => {
    const r = ok(propose(action, data(), MONDAY))
    expect(r.session!.exercises.length).toBeGreaterThan(0)
    expect(r.session!.muscles.length).toBeGreaterThan(0)
    for (const p of r.session!.exercises) expect(p.restSec).toBeGreaterThan(0)
    expect(r.session!.exercises.every((p) => p.why)).toBe(true)
  })

  it('keeps pinned previews from before cards carried a session', () => {
    const r = ok(propose(action, data(), MONDAY))
    const { session: _s, limits: _l, ...old } = r
    expect(previewKey(r)).toBe(JSON.stringify(old))
  })

  it('previews edits without saving anything', () => {
    const d = offered(data(), action)
    const before = JSON.stringify(d)
    const easier = ok(refineWorkout(action, [{ kind: 'easier' }], d, MONDAY))
    const base = ok(propose(action, d, MONDAY))
    expect(easier.session!.exercises.reduce((a, p) => a + p.sets, 0)).toBeLessThan(base.session!.exercises.reduce((a, p) => a + p.sets, 0))
    expect(JSON.stringify(d)).toBe(before)
  })

  it('saves the edited version only on confirmation, with every edit re-checked', () => {
    const d = offered(data(), action)
    const base = ok(propose(action, d, MONDAY))
    const from = base.session!.exercises[0].exerciseId
    const to = replacementsFor(base, from)[0].id
    const edits = [{ kind: 'swap' as const, from, to }, { kind: 'shorten' as const, minutes: 20 }]
    const { patch, error } = decide(d, 'c', 'm', 0, 'accepted', MONDAY, newId, edits)
    expect(error).toBeNull()
    const saved = today({ ...d, ...patch })
    expect(saved.exercises.some((p) => p.exerciseId === to)).toBe(true)
    expect(saved.exercises.some((p) => p.exerciseId === from)).toBe(false)
    expect(saved.minutes).toBeLessThanOrEqual(20)
  })

  it('declining ignores edits and changes no plan', () => {
    const d = offered(data(), action)
    const { patch } = decide(d, 'c', 'm', 0, 'rejected', MONDAY, newId, [{ kind: 'easier' }])
    expect({ ...d, ...patch }.weekPlans).toEqual(d.weekPlans)
  })

  it('refuses a replacement outside the user’s limits, even if sent directly', () => {
    const d = data({}, { avoidAreas: ['knee'] })
    const base = ok(propose({ type: 'generate_workout', focus: 'legs', minutes: 45 }, d, MONDAY))
    const c = constraintsFor(trainingInput(d, MONDAY)!)
    expect(isAllowed(exerciseById('squat'), c)).toBe(false)
    const from = base.session!.exercises[0].exerciseId
    expect(refineWorkout({ type: 'generate_workout', focus: 'legs', minutes: 45 }, [{ kind: 'swap', from, to: 'squat' }], d, MONDAY)).toHaveProperty('rejected')
    for (const o of replacementsFor(base, from)) expect(isAllowed(exerciseById(o.id), c)).toBe(true)
  })

  it('keeps today-only constraints when editing a custom workout (no gym stays no gym)', () => {
    const d = data({}, { location: 'both', availableEquipment: ['dumbbells', 'barbell', 'machines'] })
    const home: AiAction = { type: 'custom_workout', focus: 'full', minutes: 40, venue: 'home' }
    const base = ok(propose(home, d, MONDAY))
    const edited = ok(refineWorkout(home, [{ kind: 'harder' }, { kind: 'shorten', minutes: 30 }], d, MONDAY))
    for (const p of edited.session!.exercises) expect(isAllowed(exerciseById(p.exerciseId), base.limits!)).toBe(true)
    expect(edited.session!.exercises.map((p) => exerciseById(p.exerciseId).equipment)).not.toContain('barbell')
    expect(edited.warnings).toContain('For today only. Your weekly plan and Profile are unchanged.')
  })

  it('will not make a workout harder when today’s check-in asks for less', () => {
    // Very sore: readiness is "reduced", so a workout is still offered but not a harder one.
    const d = data({ checkIns: [{ date: MONDAY, sleepHours: 7, sleepQuality: 3, energy: 3, soreness: 5, stress: 3, motivation: 3, painAreas: [], redFlag: false }] })
    ok(propose(action, d, MONDAY))
    expect(refineWorkout(action, [{ kind: 'harder' }], d, MONDAY)).toEqual({ rejected: expect.stringMatching(/check-in/) })
    ok(refineWorkout(action, [{ kind: 'easier' }], d, MONDAY))
  })

  it('caps harder at the level’s set limit and never raises weights', () => {
    const s = ok(propose(action, data({}, { experience: 'beginner' }), MONDAY)).session!
    let next = s
    for (let i = 0; i < 5; i++) next = makeHarder(next, { level: 'beginner' })
    expect(Math.max(...next.exercises.map((p) => p.sets))).toBeLessThanOrEqual(3)
    expect(next.exercises.map((p) => p.weightKg)).toEqual(s.exercises.map((p) => p.weightKg))
    expect(next.exercises.every((p) => p.restSec >= 30 || exerciseById(p.exerciseId).pattern === 'mobility')).toBe(true)
  })

  it('rejects a shorten that is not shorter, and stale edits', () => {
    const d = data()
    const base = ok(propose(action, d, MONDAY))
    expect(refineWorkout(action, [{ kind: 'shorten', minutes: base.session!.minutes + 5 }], d, MONDAY)).toHaveProperty('rejected')
    expect(refineWorkout(action, [{ kind: 'swap', from: 'not-in-it', to: 'squat' }], d, MONDAY)).toHaveProperty('rejected')
  })

  it('non-workout proposals cannot be edited', () => {
    const d = data()
    expect(refineWorkout({ type: 'weekly_report' }, [{ kind: 'easier' }], d, MONDAY)).toEqual({ rejected: 'This suggestion can’t be edited.' })
  })
})
