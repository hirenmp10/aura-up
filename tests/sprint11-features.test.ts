/** Muscle map coverage, recovery estimate, timed mode, 30-day programmes, meal photo and pantry cooking. */
import { describe, expect, it } from 'vitest'
import { BACK, FRONT } from '../src/components/MuscleMap'
import { exerciseById, TRAINING_LIBRARY } from '../src/data/exercises'
import { foodById } from '../src/data/foodDb'
import { GROUP_IDS, musclesFor } from '../src/data/muscles'
import { completedDays, DAYS, nextDay, parseProgramKey, programDay, programKey, programSession, PROGRAM_EXERCISES, PROGRAM_LEVELS, PROGRAMS } from '../src/data/programs'
import { buildSteps, nextWork } from '../src/engine/guided'
import { hoursNeeded, recoveryMap, trainNext } from '../src/engine/recovery'
import { muscleStats } from '../src/engine/strength'
import { nutrientsFor } from '../src/nutrition/foods'
import { cookSuggestions, editLine, matchFood, pantryFrom, photoLines, photoTotal, splitList } from '../src/nutrition/photo'
import { DEFAULT_NUTRITION } from '../src/nutrition/types'
import type { Diet, Session, WorkoutLog } from '../src/types'

const workout = (date: string, exerciseId: string, sets: number, extra: Partial<WorkoutLog> = {}): WorkoutLog => ({
  id: `${date}-${exerciseId}`, date, name: 'W', durationMin: 30,
  exercises: [{ exerciseId, sets: Array.from({ length: sets }, () => ({ weight: 20, reps: 8, done: true })) }], ...extra,
})
const measureOf = (id: string) => exerciseById(id).measure

describe('muscle map', () => {
  it('draws every muscle group on at least one side, and the groups visible from the front on the front', () => {
    const drawn = new Set([...FRONT, ...BACK].map(([g]) => g))
    expect([...drawn].sort()).toEqual([...GROUP_IDS].sort())
    const front = FRONT.map(([g]) => g)
    for (const g of ['chest', 'abs', 'obliques', 'quads', 'biceps', 'calves', 'upper_back']) expect(front).toContain(g)
    const back = BACK.map(([g]) => g)
    for (const g of ['upper_back', 'lats', 'lower_back', 'glutes', 'hamstrings', 'triceps', 'calves']) expect(back).toContain(g)
  })

  it('counts main-muscle sets separately, so an assisting muscle is not lit as if trained', () => {
    const s = muscleStats([workout('2026-12-20', 'pushup', 3)], '2026-12-21')
    expect(s.chest.primarySets).toBe(3)
    expect(s.shoulders.primarySets).toBe(0)
    expect(s.shoulders.weeklySets).toBe(1.5)
  })
})

describe('recovery estimate', () => {
  it('needs longer after a big session, for large muscles and while sore', () => {
    expect(hoursNeeded('quads', 3)).toBe(48)
    expect(hoursNeeded('biceps', 3)).toBe(36)
    expect(hoursNeeded('quads', 8)).toBe(72)
    expect(hoursNeeded('quads', 3, 2)).toBe(72)
  })

  it('moves from rest to recovering to recovered as days pass, and soreness of 3+ always means rest', () => {
    const w = [workout('2026-12-20', 'squat', 4)]
    expect(recoveryMap(w, [], '2026-12-20').quads.state).toBe('rest')
    expect(recoveryMap(w, [], '2026-12-21').quads).toMatchObject({ state: 'recovering', percent: 50, hoursLeft: 24 })
    expect(recoveryMap(w, [], '2026-12-22').quads).toMatchObject({ state: 'ready', percent: 100, hoursLeft: 0 })
    expect(recoveryMap(w, [{ date: '2026-12-22', muscle: 'quads', level: 3 }], '2026-12-22').quads.state).toBe('rest')
    expect(recoveryMap([], [], '2026-12-22').chest.state).toBe('fresh')
  })

  it('suggests recovered, under-trained muscles next', () => {
    const next = trainNext([workout('2026-12-21', 'bench', 4)], [], '2026-12-21', 20)
    expect(next).not.toContain('chest')
    expect(next.length).toBeGreaterThan(5)
  })
})

describe('timed mode', () => {
  const session: Session = {
    id: 's', name: 'Test', startedAt: 0,
    exercises: [
      { exerciseId: 'pushup', restSec: 45, sets: [{ weight: 0, reps: 10, done: true }, { weight: 0, reps: 10, done: false }, { weight: 0, reps: 8, done: false }] },
      { exerciseId: 'plank', sets: [{ weight: 0, reps: 30, done: false }] },
      { exerciseId: 'run', sets: [{ weight: 0, reps: 5, done: false }], skipped: true },
    ],
  }

  it('makes ready, work and rest steps for unfinished sets only, with no rest after the last', () => {
    const steps = buildSteps(session, { readySec: 10, restSec: 20, tempo: null })
    expect(steps.map((s) => `${s.kind}:${s.ex}:${s.set}:${s.seconds}`)).toEqual([
      'ready:0:1:10', 'work:0:1:null', 'rest:0:1:45', 'work:0:2:null', 'rest:0:2:45', 'ready:1:0:10', 'work:1:0:30',
    ])
    expect(nextWork(steps, 2)).toMatchObject({ kind: 'work', ex: 0, set: 2 })
  })

  it('times rep sets at the chosen tempo and can drop the ready countdown', () => {
    const steps = buildSteps(session, { readySec: 0, restSec: 20, tempo: 3 })
    expect(steps.filter((s) => s.kind === 'ready')).toHaveLength(0)
    expect(steps[0]).toMatchObject({ kind: 'work', seconds: 30, target: 10 })
  })
})

describe('30-day programmes', () => {
  it('uses only exercises the app knows, each with a muscle mapping or a face/neck note', () => {
    for (const p of PROGRAMS) for (const level of PROGRAM_LEVELS) for (const block of p.workouts[level]) for (const [id] of block) {
      expect(exerciseById(id), `${p.id} ${id}`).toBeTruthy()
    }
    const ids = TRAINING_LIBRARY.map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const e of PROGRAM_EXERCISES.filter((x) => x.muscle !== 'Mobility' && x.muscle !== 'Cardio')) {
      expect(musclesFor(e.id).primary.length, e.id).toBeGreaterThan(0)
    }
  })

  it('has rest days, three levels and gradual progression to day 30', () => {
    const fat = PROGRAMS.find((p) => p.id === 'fat-burn')!
    expect(programDay(fat, 'beginner', 4, measureOf).rest).toBe(true)
    const d1 = programDay(fat, 'beginner', 1, measureOf)
    const d29 = programDay(fat, 'beginner', 30, measureOf)
    expect(d1.rest).toBe(false)
    const first = d1.items.find((i) => i.exerciseId === 'bw-squat')!
    const later = d29.items.find((i) => i.exerciseId === 'bw-squat')!
    expect(later.amount).toBeGreaterThan(first.amount)
    expect(later.amount).toBeLessThan(first.amount * 2)
    for (const it of d1.items) if (measureOf(it.exerciseId) === 'sec') expect(it.amount % 5).toBe(0)
    expect(programDay(fat, 'advanced', 21, measureOf).items[0].sets).toBe(4)
    const face = PROGRAMS.find((p) => p.id === 'face')!
    expect(face.note).toMatch(/little evidence/)
  })

  it('reads progress back from saved workouts and builds a timed-mode session', () => {
    const abs = PROGRAMS.find((p) => p.id === 'abs')!
    expect(parseProgramKey(programKey('abs', 'intermediate', 7))).toEqual({ id: 'abs', level: 'intermediate', day: 7 })
    expect(parseProgramKey('program:abs:expert:7')).toBeNull()
    const logs = [1, 2, 3].map((d) => workout(`2026-12-0${d}`, 'crunch', 2, { planId: programKey('abs', 'beginner', d) }))
    const done = completedDays([...logs, workout('2026-12-09', 'crunch', 2, { planId: programKey('abs', 'beginner', 5), demo: true })], 'abs', 'beginner')
    expect([...done]).toEqual([1, 2, 3])
    expect(nextDay(abs, done)).toBe(5)
    const s = programSession(abs, 'beginner', programDay(abs, 'beginner', 5, measureOf), 'id1', 123)
    expect(s.planId).toBe('program:abs:beginner:5')
    expect(s.exercises.every((e) => e.restSec === abs.restSec && e.sets.every((x) => !x.done))).toBe(true)
    expect(DAYS).toBe(30)
  })
})

describe('meal photo estimate', () => {
  it('maps common names to the food table and leaves unknown foods unmatched', () => {
    expect(matchFood('steamed rice')?.id).toBe('rice')
    expect(matchFood('Chapati')?.id).toBe('roti')
    expect(matchFood('masala dosa')?.id).toBe('dosa')
    expect(matchFood('dal tadka')?.id).toBe('dal')
    expect(matchFood('scrambled eggs')?.id).toBe('egg-bhurji')
    expect(matchFood('sushi')).toBeNull()
  })

  it('takes every number from the food table, not from the model', () => {
    const lines = photoLines([{ name: 'rice', grams: 180, confidence: 'high' }, { name: 'sushi', grams: 100, confidence: 'low' }])
    expect(lines[0].nutrients).toEqual(nutrientsFor(foodById('rice')!, 180))
    expect(lines[1].nutrients).toBeNull()
    const fixed = editLine(lines[1], { foodId: 'fish', grams: 120 })
    expect(fixed.nutrients).toEqual(nutrientsFor(foodById('fish')!, 120))
    expect(photoTotal([lines[0], fixed]).kcal).toBe(Math.round(nutrientsFor(foodById('rice')!, 180).kcal + nutrientsFor(foodById('fish')!, 120).kcal))
    expect(editLine(lines[0], { grams: 99999 }).grams).toBe(2000)
  })
})

describe('cook with what you have', () => {
  const ctx = (diet: Diet) => ({ diet, prefs: DEFAULT_NUTRITION, custom: [] })

  it('reads ingredients from text or photo names and says which it does not know', () => {
    expect(splitList('eggs, onion and tomato\nrice')).toEqual(['eggs', 'onion', 'tomato', 'rice'])
    const { have, unknown } = pantryFrom(['eggs', 'onions', 'tomato', 'rice', 'dragonfruit'])
    expect(have).toEqual(expect.arrayContaining(['egg', 'onion-tomato', 'tomato', 'rice']))
    expect(unknown).toEqual(['dragonfruit'])
  })

  it('ranks meals by what is missing, keeps diet rules and computes nutrition from the table', () => {
    const recipes = cookSuggestions(['egg', 'bread', 'banana'], ctx('eggetarian'))
    expect(recipes[0].template.name).toBe('Eggs and bread')
    expect(recipes[0].missing).toEqual([])
    expect(recipes[0].nutrients.kcal).toBeGreaterThan(0)
    expect(recipes.every((r) => r.missing.length <= 2)).toBe(true)
    expect(cookSuggestions(['egg', 'bread', 'banana'], ctx('vegan')).some((r) => r.template.items.some((i) => i.foodId === 'egg'))).toBe(false)
  })
})
