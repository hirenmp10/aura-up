/**
 * Sprint 04 training changes: calisthenics progressions, more tube movements, Beast Mode supersets,
 * like-for-like substitutes and the Aura-Up name.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { planReply } from '../src/coach/planner'
import { CALISTHENICS, PROGRESSIONS, STEP_GOALS, progressionOf } from '../src/data/calisthenics'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { EXERCISES, TRAINING_LIBRARY, exerciseById } from '../src/data/exercises'
import { tubes } from '../src/data/tubes'
import type { CoachState } from '../src/engine/coach'
import { buildConstraints, isAllowed } from '../src/engine/constraints'
import { constraintsFor, estimateMinutes, generateSession, generateWeek, pairDisciplines, type TrainingInput } from '../src/engine/generator'
import { ratings, type TrainingModes } from '../src/engine/modes'
import { removeExercise, substitutes, swapExercise } from '../src/engine/modify'
import type { PlannedExercise } from '../src/engine/types'
import { groupLabels } from '../src/engine/workouts'
import { toActiveSession } from '../src/store/training'
import type { WorkoutLog } from '../src/types'

const today = '2026-03-02'
const input = (training?: TrainingModes, patch: Partial<TrainingInput['profile']> = {}): TrainingInput => ({
  today, profile: { ...DEFAULT_PROFILE, training, trainingDays: [0, 2, 4], ...patch }, adjustments: [], workouts: [], checkIns: [], prefs: { favorites: [], avoided: [] },
})
const kit = (modes: TrainingModes['modes'], gear: string[] = ['handles']): TrainingModes => ({ modes, ratings: [15], selected: 15, gear, gymDays: [] })
const planned = (exerciseId: string, extra: Partial<PlannedExercise> = {}): PlannedExercise => ({ exerciseId, sets: 3, reps: 10, restSec: 60, weightKg: 0, why: '', ...extra })

describe('calisthenics progressions', () => {
  it('every ladder step is a real, unique exercise and ladders get harder', () => {
    const ids = TRAINING_LIBRARY.map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    const order = ['beginner', 'intermediate', 'advanced']
    for (const { steps } of Object.values(PROGRESSIONS)) {
      for (const id of steps) expect(exerciseById(id), id).toBeTruthy()
      // a step is never more than one level easier than the one before it
      steps.slice(1).forEach((id, i) => expect(order.indexOf(exerciseById(id).level)).toBeGreaterThanOrEqual(order.indexOf(exerciseById(steps[i]).level) - 1))
    }
    for (const id of Object.keys(STEP_GOALS)) expect(progressionOf(id), id).toBeTruthy()
    expect(progressionOf('dead-hang')).toMatchObject({ title: 'Pull-up', index: 0, harder: 'scap-pull' })
    expect(progressionOf('pullup')).toMatchObject({ easier: 'negative-pullup', harder: undefined })
  })

  it('keeps written-only progressions out of the seeded server library', () => {
    for (const e of CALISTHENICS) {
      expect(EXERCISES.some((x) => x.id === e.id)).toBe(false)
      expect(e.equipment).toBe('bodyweight')
      expect(e.id).toMatch(/^[A-Za-z0-9_-]{1,80}$/) // the synced exercise_key format
      expect(e.cues.length).toBeGreaterThanOrEqual(3)
    }
  })

  it('needs the bar, rings or station the user actually has', () => {
    const none = constraintsFor(input(kit(['calisthenics'], [])))
    expect(isAllowed(exerciseById('dead-hang'), none)).toBe(false)
    expect(isAllowed(exerciseById('inverted-row'), none)).toBe(false)
    const bar = constraintsFor(input(kit(['calisthenics'], ['rings', 'station']), { availableEquipment: ['pullup_bar'] }))
    expect(isAllowed(exerciseById('dead-hang'), bar)).toBe(true)
    expect(isAllowed(exerciseById('inverted-row'), bar)).toBe(true)
    // band assistance needs a loop band from the Training modes kit, not just a pull-up bar
    expect(isAllowed(exerciseById('band-pullup'), { ...bar, level: 'intermediate' })).toBe(false)
  })

  it('a bodyweight goal keeps calisthenics kit but still drops loaded equipment', () => {
    const c = buildConstraints({ ...DEFAULT_PROFILE, goal: 'bodyweight', training: kit(['calisthenics'], ['rings']), availableEquipment: ['dumbbells', 'pullup_bar'] })
    expect(c.equipment.has('rings')).toBe(true)
    expect(c.equipment.has('pullup_bar')).toBe(true)
    expect(c.equipment.has('dumbbells')).toBe(false)
  })

  it('appears in calisthenics plans but not in gym plans', () => {
    const progression = new Set(CALISTHENICS.map((e) => e.id))
    const used = (t: TrainingInput) => generateWeek(t).days.flatMap((d) => d.session?.exercises ?? []).map((p) => p.exerciseId)
    const gym = used(input(undefined, { experience: 'intermediate' }))
    expect(gym.some((id) => progression.has(id))).toBe(false)
    const cal = used(input(kit(['calisthenics'], ['rings']), { experience: 'intermediate', location: 'home', availableEquipment: ['pullup_bar', 'bench'] }))
    expect(cal.some((id) => progression.has(id))).toBe(true)
  })

  it('the Coach names the next pull-up step from the log, never a step the kit cannot do', () => {
    const t = input(kit(['calisthenics'], []), { experience: 'intermediate', location: 'home', availableEquipment: ['pullup_bar'] })
    const hang: WorkoutLog = { id: 'w1', date: '2026-02-27', name: 'Pull', durationMin: 20, exercises: [{ exerciseId: 'dead-hang', sets: [{ weight: 0, reps: 30, done: true }] }] }
    const state = (workouts: WorkoutLog[]): CoachState => {
      const i = { ...t, workouts }
      return { input: i, constraints: constraintsFor(i), plan: null as never, session: null, readiness: null }
    }
    const fresh = planReply('I want to achieve my first pull-up', state([]))!
    expect(fresh.text).toMatch(/Next step on the ladder: Dead Hang\./)
    const after = planReply('I want to achieve my first pull-up', state([hang]))!
    expect(after.text).toMatch(/furthest logged step is Dead Hang \(1 day\)/)
    expect(after.text).toMatch(/Next step on the ladder: Scapular Pull-Up once Dead Hang feels solid at 3 × 30 s/)
    // inverted rows need rings, which this kit lacks; band-pullup needs an assistance band
    expect(after.text).not.toMatch(/Inverted Row|Band-Assisted/)
  })
})

describe('resistance tube coverage', () => {
  it('has 16 movements at every owned rating, with unique ids and a written safety line', () => {
    expect(tubes).toHaveLength(16 * ratings.length)
    for (const name of ['Overhead Press', 'Split Squat', 'Pull-Apart', 'Face Pull', 'Low-to-High Chop'])
      for (const lb of ratings) expect(tubes.some((e) => e.name === `Tube ${name} · ${lb} lb`)).toBe(true)
    for (const e of tubes) expect(e.cues[0]).toMatch(/Inspect tube and fittings/)
  })

  it('anchored moves stay locked until an anchor is confirmed', () => {
    const handles = constraintsFor(input(kit(['tube'], ['handles'])))
    expect(isAllowed(exerciseById('tube-pull-apart-15'), handles)).toBe(true)
    expect(isAllowed(exerciseById('tube-face-pull-15'), handles)).toBe(false)
    const anchored = constraintsFor(input(kit(['tube'], ['handles', 'fixed'])))
    expect(isAllowed(exerciseById('tube-face-pull-15'), anchored)).toBe(true)
  })

  it('a tube-only upper session now includes an overhead press', () => {
    const s = generateSession(input(kit(['tube'], ['grips', 'handles']), { experience: 'intermediate', sessionMinutes: 45 }), { id: 'x', focus: 'upper' })
    expect(s.exercises.map((p) => p.exerciseId)).toContain('tube-overhead-15')
  })
})

describe('Beast Mode supersets', () => {
  const beast = input(kit(['home', 'calisthenics', 'tube'], ['grips', 'handles']), { experience: 'intermediate', location: 'home', sessionMinutes: 45 })

  it('pairs a bodyweight move with a tube move and says how to run it', () => {
    const s = generateSession(beast, { id: 'b', focus: 'full' })
    const labels = groupLabels(s.exercises)
    expect(labels.some((l) => l.startsWith('Superset'))).toBe(true)
    s.exercises.forEach((p, i) => {
      if (!p.linked) return
      const kinds = [exerciseById(s.exercises[i - 1].exerciseId).equipment, exerciseById(p.exerciseId).equipment].sort()
      expect(kinds).toEqual(['bodyweight', 'resistance tube'])
    })
    expect(s.notes).toContain('Beast Mode supersets: do one set of each paired exercise back to back, then rest.')
    expect(s.minutes).toBeLessThanOrEqual(45)
  })

  it('never pairs in single-discipline sessions, holds or cardio', () => {
    const tubeOnly = generateSession(input(kit(['tube'], ['grips', 'handles']), { experience: 'intermediate' }), { id: 't', focus: 'full' })
    expect(tubeOnly.exercises.some((p) => p.linked)).toBe(false)
    const list = pairDisciplines([planned('plank'), planned('tube-row-15'), planned('run'), planned('tube-curl-15')])
    expect(list.some((p) => p.linked)).toBe(false)
  })

  it('counts one shared rest for a pair, so supersets fit more work in the same time', () => {
    const single = [planned('pushup'), planned('tube-row-15')]
    const paired = pairDisciplines(single.map((p) => ({ ...p })))
    const time = (exercises: PlannedExercise[]) => estimateMinutes({ warmup: [], cooldown: [], exercises })
    expect(time(paired)).toBeLessThan(time(single))
  })

  it('keeps groups valid through swaps, removals and the live session', () => {
    const s = generateSession(beast, { id: 'b', focus: 'full' })
    const i = s.exercises.findIndex((p) => p.linked)
    const leader = s.exercises[i - 1].exerciseId
    const removed = removeExercise(s, leader)
    expect(removed.exercises[0]?.linked).toBeFalsy()
    expect(groupLabels(removed.exercises).filter(Boolean).length % 2 === 0 || groupLabels(removed.exercises).some((l) => l.startsWith('Circuit'))).toBe(true)
    const partner = s.exercises[i].exerciseId
    const c = constraintsFor(beast)
    const sub = substitutes(partner, c, s.exercises.map((p) => p.exerciseId))[0]
    if (sub) expect(swapExercise(s, partner, sub.id, beast, c).exercises[i].linked).toBe(true)
    const live = toActiveSession(s)
    expect(live.exercises[i].linked).toBe(true)
    expect(live.exercises[i - 1].linked).toBeFalsy()
  })
})

describe('substitutes', () => {
  it('prefer the same kind of load before alphabetical order', () => {
    const c = constraintsFor(input(undefined, { experience: 'intermediate' }))
    const first = substitutes('bench', c)[0]
    expect(first.pattern).toBe('push_h')
    expect(first.equipment).not.toBe('bodyweight')
    expect(substitutes('pushup', c)[0].equipment).toBe('bodyweight')
  })
})

describe('Aura-Up name', () => {
  it('is what people see in the tab, the installed app and the header', () => {
    expect(readFileSync('index.html', 'utf8')).toMatch(/<title>Aura-Up<\/title>/)
    const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'))
    expect([manifest.name, manifest.short_name]).toEqual(['Aura-Up', 'Aura-Up'])
    for (const file of ['src/components/Layout.tsx', 'src/components/Splash.tsx']) expect(readFileSync(file, 'utf8')).not.toMatch(/Fitness<span/)
  })

  it('keeps the old storage keys so existing data still loads', () => {
    expect(readFileSync('src/services/storage.ts', 'utf8')).toContain("STORAGE_KEY = 'fitnessapp:v1'")
  })
})

describe('muscle map coverage', () => {
  it('every strength exercise, tubes and progressions included, counts towards at least one muscle', async () => {
    const { musclesFor } = await import('../src/data/muscles')
    const missing = TRAINING_LIBRARY.filter((e) => !['mobility', 'conditioning'].includes(e.pattern) && !musclesFor(e.id).primary.length).map((e) => e.id)
    expect(missing).toEqual([])
    expect(musclesFor('tube-face-pull-25').primary).toEqual(['upper_back', 'shoulders'])
  })
})
