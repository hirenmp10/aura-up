import { existsSync, readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript module shared with the media script
import { appIndex, buildManifest, checkFile, missingMedia } from '../scripts/media-lib.mjs'
import { EXERCISES, exerciseById, registerCustomExercises } from '../src/data/exercises'
import localIndex from '../src/data/mediaIndex.json'
import { musclesFor } from '../src/data/muscles'
import { ExerciseVideoPlayer } from '../src/components/ExerciseVideoPlayer'
import { videoViews } from '../src/lib/media'
import { calendarDays, monthGrid, shiftMonth, weekGrid } from '../src/engine/calendar'
import { badges, challengeProgress, level, milestones, pickChallenge, recommendedChallenge, weekStreak, xpEvents } from '../src/engine/gamify'
import { change, fromLength, goalStatus, saveMeasurement, series, toLength } from '../src/engine/measurements'
import { estimate1RM, exerciseHistory, isPlateau, monthlySummaries, muscleDistribution, muscleStats, recordEvents, weeklySummaries, currentSoreness } from '../src/engine/strength'
import {
  deleteTemplate, duplicateTemplate, groupLabels, moveItem, moveScheduled, newItem, saveCustomExercise, saveTemplate,
  scheduleTemplate, sessionFromLog, sessionFromTemplate, templateFromLog,
} from '../src/engine/workouts'
import { fromUnit, toUnit } from '../src/lib/calc'
import { mergeGuest } from '../src/services/guestImport'
import { openOwner } from '../src/services/owner'
import { photoStore, type Photo } from '../src/services/photos'
import { deleteHistory, exportAll } from '../src/services/privacy'
import { EMPTY_STATE, syncOnce, type SyncState } from '../src/services/sync/engine'
import { completedLog } from '../src/store/recovery'
import { initial, useStore, type Data } from '../src/store/useStore'
import type { ExerciseMedia, WorkoutLog, WorkoutTemplate } from '../src/types'
import { fakeRemote, sampleData } from './helpers'

const TODAY = '2026-03-18' // a Wednesday
const base = (patch: Partial<Data> = {}): Data => ({ ...initial, profile: sampleData().profile, ...patch })
const log = (id: string, date: string, exerciseId = 'bench', sets: [number, number][] = [[40, 8]], extra: Partial<WorkoutLog> = {}): WorkoutLog =>
  ({ id, date, name: id, durationMin: 30, exercises: [{ exerciseId, sets: sets.map(([weight, reps]) => ({ weight, reps, done: true })) }], ...extra })
const template: WorkoutTemplate = { id: 't1', name: 'Push', items: [newItem('bench'), { ...newItem('pushup'), linked: true }, newItem('plank')] }

beforeEach(() => {
  localStorage.clear()
  openOwner(null)
  useStore.setState(initial)
})

describe('custom workouts', () => {
  it('creates, edits, duplicates and deletes without touching history', () => {
    let d = base({ workouts: [log('w', '2026-03-10', 'bench', [[40, 8]], { planId: 'tpl:t1' })] })
    d = { ...d, ...saveTemplate(d, template) }
    d = { ...d, ...saveTemplate(d, { ...template, name: 'Push day' }) }
    expect(d.templates.map((t) => t.name)).toEqual(['Push day'])
    d = { ...d, ...duplicateTemplate(d, 't1', 't2') }
    d.templates[1].items[0].sets = 9
    expect(d.templates[0].items[0].sets).toBe(3)
    d = { ...d, ...deleteTemplate(d, 't1', TODAY) }
    expect(d.templates.map((t) => t.id)).toEqual(['t2'])
    expect(d.workouts).toHaveLength(1)
  })

  it('refuses empty templates and clamps impossible values', () => {
    expect(saveTemplate(base(), { id: 'x', name: ' ', items: [newItem('bench')] })).toEqual({})
    expect(saveTemplate(base(), { id: 'x', name: 'A', items: [] })).toEqual({})
    const saved = saveTemplate(base(), { id: 'x', name: 'A', items: [{ exerciseId: 'bench', sets: 99, reps: -1, weightKg: Number.NaN, restSec: 5000, linked: true }] })
    expect(saved.templates![0].items[0]).toEqual({ exerciseId: 'bench', sets: 20, reps: 1, weightKg: 0, restSec: 900 })
  })

  it('reorders exercises and ignores moves off either end', () => {
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3])
    expect(moveItem([1, 2, 3], 2, -1)).toEqual([1, 3, 2])
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3])
    expect(moveItem([1, 2, 3], 2, 1)).toEqual([1, 2, 3])
  })

  it('names supersets and circuits from linked runs', () => {
    expect(groupLabels(template.items)).toEqual(['Superset A', 'Superset A', ''])
    expect(groupLabels([{}, { linked: true }, { linked: true }])).toEqual(['Circuit A', 'Circuit A', 'Circuit A'])
  })

  it('turns a template into a session that finishes into ordinary history, and can repeat it', () => {
    const session = sessionFromTemplate(template, 's1', Date.now())
    session.exercises.forEach((e) => e.sets.forEach((s) => (s.done = true)))
    const done = completedLog(session, Date.now() + 60000, 'f')!
    expect(done.planId).toBe('tpl:t1')
    expect(sessionFromLog(done, 's2', 0).exercises.flatMap((e) => e.sets).every((s) => !s.done)).toBe(true)
    expect(templateFromLog(done, 't9').items.map((x) => x.exerciseId)).toEqual(['bench', 'pushup', 'plank'])
  })

  it('supports custom exercises everywhere, and keeps their name after removal', () => {
    const made = saveCustomExercise(base(), { id: 'custom-ex-1', name: 'Zercher carry', muscle: 'Legs', muscles: ['quads'], equipment: 'gym', measure: 'sec' })
    useStore.setState({ customExercises: made.patch.customExercises })
    expect(exerciseById('custom-ex-1').name).toBe('Zercher carry')
    expect(musclesFor('custom-ex-1').primary).toEqual(['quads'])
    expect(newItem('custom-ex-1').reps).toBe(30)
    expect(saveCustomExercise({ ...base(), ...made.patch }, { ...made.patch.customExercises![0], id: 'custom-ex-2' }).error).toMatch(/already/)
    registerCustomExercises([])
    expect(exerciseById('custom-ex-1').name).toBe('Removed exercise')
  })
})

describe('calendar', () => {
  it('builds whole weeks from Monday, across leap years and clock changes', () => {
    for (const month of ['2024-02-15', '2026-03-18', '2026-10-25', '2026-12-31']) {
      const grid = monthGrid(month)
      expect(grid.length % 7).toBe(0)
      expect(new Set(grid).size).toBe(grid.length)
      expect(new Date(`${grid[0]}T12:00:00`).getDay()).toBe(1)
    }
    expect(monthGrid('2024-02-15')).toContain('2024-02-29')
    expect(weekGrid(TODAY)).toEqual(['2026-03-16', '2026-03-17', '2026-03-18', '2026-03-19', '2026-03-20', '2026-03-21', '2026-03-22'])
    expect(shiftMonth('2026-01-31', 1)).toBe('2026-02-01')
    expect(shiftMonth('2026-01-15', -1)).toBe('2025-12-01')
  })

  it('schedules, repeats weekly and moves only into the future', () => {
    let d = base({ templates: [template] })
    d = { ...d, ...scheduleTemplate(d, 't1', TODAY, TODAY, 'a', 3).patch }
    expect(d.scheduled.map((s) => s.date)).toEqual(['2026-03-18', '2026-03-25', '2026-04-01'])
    expect(scheduleTemplate(d, 't1', '2026-03-01', TODAY, 'b').error).toBeTruthy()
    expect(scheduleTemplate(d, 't1', TODAY, TODAY, 'b').error).toMatch(/Already/)
    expect(moveScheduled(d, 'a-0', '2026-03-01', TODAY).error).toBeTruthy()
    expect(moveScheduled(d, 'a-0', '2026-03-20', TODAY).patch.scheduled![0].date).toBe('2026-03-20')
  })

  it('shows done, missed, planned and logged items on the right days', () => {
    const d = base({
      templates: [template],
      scheduled: [
        { id: '1', date: '2026-03-16', templateId: 't1', name: 'Push' },
        { id: '2', date: '2026-03-17', templateId: 't1', name: 'Push' },
        { id: '3', date: '2026-03-20', templateId: 't1', name: 'Push' },
      ],
      workouts: [log('a', '2026-03-09', 'bench', [[40, 8]]), log('b', '2026-03-16', 'bench', [[45, 8]], { planId: 'tpl:t1' })],
      weights: [{ date: '2026-03-17', kg: 70 }],
    })
    const [mon, tue, , , fri] = calendarDays(d, weekGrid(TODAY), TODAY)
    expect(mon.missed).toEqual([])
    expect(mon.records).toHaveLength(1)
    expect(tue.missed).toEqual(['Push'])
    expect(tue.weight?.kg).toBe(70)
    expect(fri.planned).toEqual(['Push'])
  })
})

describe('muscle training', () => {
  const workouts = [
    log('old', '2026-02-01', 'bench'),
    log('a', '2026-03-12', 'bench', [[40, 8], [40, 8]]),
    log('b', '2026-03-17', 'pushup', [[0, 12]]),
    log('demo', '2026-03-17', 'bench', [[100, 8]], { demo: true }),
  ]

  it('counts main sets fully and assisting sets by half, over the last 7 days', () => {
    const s = muscleStats(workouts, TODAY)
    expect(s.chest).toMatchObject({ weeklySets: 3, weeklyVolumeKg: 640, daysPerWeek: 0.5, lastTrained: '2026-03-17' })
    expect(s.triceps.weeklySets).toBe(1.5)
    expect(s.calves).toMatchObject({ weeklySets: 0, lastTrained: null })
    expect(muscleDistribution(workouts, TODAY)).toEqual([{ muscle: 'chest', sets: 3, pct: 100 }])
  })

  it('maps every strength exercise to at least one muscle', () => {
    const unmapped = EXERCISES.filter((e) => e.muscle !== 'Mobility' && e.muscle !== 'Cardio' && !musclesFor(e.id).primary.length)
    expect(unmapped.map((e) => e.id)).toEqual([])
  })

  it('only treats recent soreness reports as current', () => {
    const reports = [{ date: '2026-03-01', muscle: 'chest' as const, level: 4 }]
    expect(currentSoreness(reports, 'chest', TODAY)).toBeNull()
    expect(currentSoreness(reports, 'chest', '2026-03-02')?.level).toBe(4)
  })
})

describe('strength analytics', () => {
  it('estimates one-rep max only where the formula applies', () => {
    expect(estimate1RM(100, 1)).toBe(100)
    expect(estimate1RM(100, 6)).toBe(120)
    for (const [w, r] of [[0, 5], [-5, 5], [100, 0], [100, 11], [100, 2.5], [Number.NaN, 5], [5000, 3]]) expect(estimate1RM(w, r)).toBeNull()
  })

  it('records a personal best only when an earlier one is beaten', () => {
    const events = recordEvents([log('1', '2026-01-01'), log('2', '2026-01-08', 'bench', [[40, 8]]), log('3', '2026-01-15', 'bench', [[45, 5]]), log('4', '2026-01-22', 'pushup', [[0, 10]]), log('5', '2026-01-29', 'pushup', [[0, 14]])])
    expect(events).toEqual([
      { date: '2026-01-15', exerciseId: 'bench', kind: 'weight', value: 45 },
      { date: '2026-01-29', exerciseId: 'pushup', kind: 'reps', value: 14 },
    ])
  })

  it('finds plateaus only with enough sessions', () => {
    const at = (weights: number[]) => exerciseHistory(weights.map((w, i) => log(`${i}`, `2026-01-${10 + i}`, 'bench', [[w, 5]])), 'bench')
    expect(isPlateau(at([40, 45, 45, 45]))).toBe(false)
    expect(isPlateau(at([40, 45, 45, 45, 45]))).toBe(true)
    expect(isPlateau(at([40, 45, 45, 45, 50]))).toBe(false)
  })

  it('summarises weeks and months without inventing empty history', () => {
    const list = [log('1', '2026-03-10'), log('2', '2026-03-17'), log('3', '2026-03-17')]
    expect(weeklySummaries(list, TODAY).map((p) => [p.start, p.workouts, p.days])).toEqual([['2026-03-09', 1, 1], ['2026-03-16', 2, 1]])
    expect(monthlySummaries(list, TODAY)).toHaveLength(1)
    expect(weeklySummaries([], TODAY)).toEqual([])
  })
})

describe('measurements and units', () => {
  it('converts both ways without drifting', () => {
    expect(toLength(2.54, 'lb')).toBe(1)
    expect(toLength(fromLength(32.5, 'lb'), 'lb')).toBe(32.5)
    expect(fromLength(80, 'kg')).toBe(80)
    expect(toUnit(fromUnit(225, 'lb'), 'lb')).toBe(225)
  })

  it('merges entries by date, rejects impossible values and compares a range', () => {
    let list = saveMeasurement([], '2026-02-01', { waist: 84 })
    list = saveMeasurement(list, '2026-02-01', { arms: 31 })
    list = saveMeasurement(list, '2026-03-01', { waist: 81, chest: 4000 })
    expect(list).toEqual([{ date: '2026-02-01', values: { waist: 84, arms: 31 } }, { date: '2026-03-01', values: { waist: 81 } }])
    expect(change(series(list, [], 'waist'))?.delta).toBe(-3)
    expect(change(series(list, [], 'waist', '2026-02-15'))).toBeNull()
    expect(goalStatus({ part: 'waist', startCm: 84, targetCm: 78, setOn: '2026-02-01' }, list)).toEqual({ latest: 81, pct: 50, reached: false })
  })

  it('can be deleted as history', () => {
    expect(deleteHistory(sampleData(), ['measurements']).measurements).toEqual([])
  })
})

describe('XP and challenges', () => {
  const week = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08']

  it('never rewards the same day twice or more than five training days', () => {
    const d = base({ workouts: [...week.map((date) => log(date, date)), log('again', week[0])] })
    const events = xpEvents(d, TODAY)
    expect(events.filter((e) => e.id.startsWith('train:'))).toHaveLength(5)
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length)
    expect(events.some((e) => e.id.startsWith('rest:'))).toBe(false)
    expect(xpEvents(d, TODAY)).toEqual(events)
  })

  it('rewards a week that includes rest, and ignores demo records', () => {
    expect(xpEvents(base({ workouts: [log('a', week[0]), log('b', week[2])] }), TODAY).map((e) => e.xp)).toEqual([50, 50, 40])
    expect(xpEvents(base({ workouts: [log('a', week[0], 'bench', [[40, 8]], { demo: true })] }), TODAY)).toEqual([])
  })

  it('awards a challenge once and does not allow swapping after finishing', () => {
    const checkIns = ['2026-03-16', '2026-03-17', '2026-03-18', '2026-03-19'].map((date) => ({ ...sampleData().checkIns[0], date, painAreas: [] }))
    let d = base({ checkIns })
    d = { ...d, ...pickChallenge(d, 'checkins', '2026-03-19') }
    d = { ...d, ...pickChallenge(d, 'checkins', '2026-03-19') }
    expect(d.challenges).toHaveLength(1)
    expect(challengeProgress(d, 'checkins', '2026-03-16').done).toBe(true)
    expect(pickChallenge(d, 'hydration', '2026-03-19')).toEqual({})
    expect(xpEvents(d, '2026-03-19').filter((e) => e.id.startsWith('challenge:'))).toHaveLength(1)
    expect(milestones(d, '2026-03-19').map((m) => m.id)).toContain('challenge:2026-03-16')
  })

  it('suggests gentle work after pain, never more training', () => {
    expect(recommendedChallenge(base({ checkIns: [{ ...sampleData().checkIns[0], date: TODAY }] }), TODAY).id).toBe('mobility')
  })

  it('tracks levels, badges and weekly streaks', () => {
    expect([level(0).level, level(100).level, level(399).level, level(400).level]).toEqual([1, 2, 2, 3])
    const d = base({ profile: { ...sampleData().profile!, daysPerWeek: 1 }, workouts: [log('a', '2026-03-04'), log('b', '2026-03-11')] })
    expect(weekStreak(d, TODAY)).toBe(2)
    expect(badges(d, TODAY).find((b) => b.id === 'start')?.earnedOn).toBe('2026-03-04')
  })
})

describe('exercise media manifest', () => {
  const manifest = JSON.parse(readFileSync(new URL('../EXERCISE_MEDIA_MANIFEST.json', import.meta.url), 'utf8'))
  const poses = JSON.parse(readFileSync(new URL('../scripts/media-poses.json', import.meta.url), 'utf8'))
  const mp4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d])
  const one = [{ id: 'squat', name: 'Squat', instructions: [], requiredEquipment: [], primaryMuscles: [], secondaryMuscles: [] }]

  it('describes every exercise and claims no video that does not exist', () => {
    expect(manifest.exercises.map((e: { exerciseId: string }) => e.exerciseId).sort()).toEqual(EXERCISES.map((e) => e.id).sort())
    for (const e of manifest.exercises) {
      for (const key of ['cameraAngle', 'startPosition', 'endPosition', 'expectedMovement']) expect(e[key], `${e.exerciseId} ${key}`).toBeTruthy()
      for (const path of [e.frontVideo, e.sideVideo, e.thumbnail]) {
        if (path) expect(existsSync(new URL('../public/' + path, import.meta.url)), path).toBe(true)
      }
    }
    expect(appIndex(manifest)).toEqual(localIndex)
    expect(missingMedia({ exercises: [{ exerciseId: 'bw-squat' }] })).toHaveLength(1)
  })

  it('gives every built-in exercise a unique ID and the written fallback while its clip is missing', () => {
    const ids: string[] = manifest.exercises.map((e: { exerciseId: string }) => e.exerciseId)
    expect(new Set(ids).size).toBe(ids.length)
    for (const e of EXERCISES) {
      const media = (localIndex as Record<string, ExerciseMedia>)[e.id] ?? e.media
      expect(e.cues.length, e.id).toBeGreaterThan(0)
      if (media?.verification === 'verified' && videoViews(media).length) continue
      expect(videoViews(media), e.id).toEqual([])
      expect(renderToStaticMarkup(createElement(ExerciseVideoPlayer, { media, title: e.name }))).toContain('No demonstration video yet. Follow the written steps.')
    }
  })

  it('rejects broken, renamed and oversized files', () => {
    expect(checkFile('side', 'mp4', mp4)).toBeNull()
    expect(checkFile('side', 'mp4', new Uint8Array())).toMatch(/empty/)
    expect(checkFile('side', 'mp4', new TextEncoder().encode('<html>not a video'))).toMatch(/not a mp4/)
    expect(checkFile('side', 'exe', mp4)).toMatch(/must be/)
    expect(checkFile('thumbnail', 'jpg', new Uint8Array(2e6))).toMatch(/over/)
  })

  it('requires approval as well as a source and licence', () => {
    const files = { squat: { side: { extension: 'mp4', bytes: mp4 } } }
    const unlicensed = buildManifest(one, poses, files)
    expect(unlicensed.problems.join()).toMatch(/licence/)
    unlicensed.manifest.exercises[0].verificationStatus = 'verified'
    expect(appIndex(unlicensed.manifest)).toEqual({})
    const licensed = buildManifest(one, poses, files, { exercises: [{ exerciseId: 'squat', mediaSource: 'ai_generated', license: 'Own work' }] })
    expect(licensed.problems).toEqual([])
    expect(appIndex(licensed.manifest)).toEqual({})
  })

  it.each(['verified', 'pending', 'unverified', 'rejected', undefined] as const)('gates bundled and direct URLs with status %s', (verification) => {
    const entry = { exerciseId: 'bw-squat', sideVideo: 'media/exercises/bw-squat/side.mp4', verificationStatus: verification,
      mediaSource: 'ai_generated', license: 'Fixture' }
    const index = appIndex({ exercises: [entry] })
    const url = '/' + entry.sideVideo
    const direct = { videoUrl: 'https://example.test/clip.mp4', verification }
    const render = (media?: ExerciseMedia) => renderToStaticMarkup(createElement(ExerciseVideoPlayer, { media, title: 'Squat' }))
    if (verification === 'verified') {
      expect(render(index['bw-squat'])).toContain(url)
      expect(render(direct)).toContain(direct.videoUrl)
    } else {
      expect(index).toEqual({})
      expect(render(direct)).toContain('Follow the written steps.')
      expect(render(direct)).not.toContain('<video')
    }
  })

  it('keeps only the approved bundled view after a rescan', () => {
    const file = { extension: 'mp4', bytes: mp4 }
    const previous = { exercises: [{ exerciseId: 'squat', mediaSource: 'ai_generated', license: 'Fixture',
      viewStatus: { front: 'pending', side: 'verified' } }] }
    const result = buildManifest(one, poses, { squat: { front: file, side: file } }, previous)
    expect(videoViews(appIndex(result.manifest).squat)).toEqual([{ label: 'Side view', url: '/media/exercises/squat/side.mp4' }])
  })
})

describe('storage, sync and privacy', () => {
  const NEW = ['templates', 'customExercises', 'scheduled', 'measurements', 'measureGoals', 'soreness', 'challenges'] as const

  function device(remote: ReturnType<typeof fakeRemote>['remote'], start: Data) {
    let data = start
    let state: SyncState = EMPTY_STATE
    return {
      get data() { return data },
      set: (patch: Partial<Data>) => { data = { ...data, ...patch } },
      sync: () => syncOnce({ remote, getData: () => data, setData: (d) => { data = d }, loadBase: () => state, saveBase: (s) => { state = s }, isCurrent: () => true }),
    }
  }

  it('syncs every new kind of record to a second device, including deletions', async () => {
    const { remote } = fakeRemote()
    const a = device(remote, sampleData('a'))
    const b = device(remote, initial)
    await a.sync()
    await b.sync()
    for (const key of NEW) expect(b.data[key], key).toEqual(a.data[key])
    a.set({ templates: [] })
    await a.sync()
    await b.sync()
    expect(b.data.templates).toEqual([])
  })

  it('flags a template edited on two devices instead of overwriting', async () => {
    const { remote } = fakeRemote()
    const a = device(remote, sampleData('a'))
    const b = device(remote, initial)
    await a.sync()
    await b.sync()
    a.set({ templates: [{ ...a.data.templates[0], name: 'From A' }] })
    b.set({ templates: [{ ...b.data.templates[0], name: 'From B' }] })
    await a.sync()
    const conflicts = await b.sync()
    expect(conflicts.map((c) => c.table)).toEqual(['user_records'])
    expect(b.data.templates[0].name).toBe('From B')
  })

  it('persists offline and keeps accounts apart', () => {
    openOwner('alice')
    useStore.setState({ ...sampleData('alice') })
    openOwner('bob')
    expect(useStore.getState().templates).toEqual([])
    expect(exerciseById('custom-ex-alice').name).toBe('Removed exercise')
    openOwner('alice')
    expect(useStore.getState().templates[0].name).toBe('Template alice')
    expect(exerciseById('custom-ex-alice').name).toBe('Move alice')
  })

  it('opens data saved before these features existed', async () => {
    localStorage.setItem('fitnessapp:v1', JSON.stringify({ version: 6, state: { profile: sampleData().profile, workouts: sampleData().workouts } }))
    await useStore.persist.rehydrate()
    expect(useStore.getState().workouts).toHaveLength(1)
    expect(useStore.getState().templates).toEqual([])
  })

  it('imports guest records and exports them', () => {
    const merged = mergeGuest({ ...initial }, sampleData('g'))
    for (const key of NEW) expect(merged[key].length, key).toBe(1)
    expect(JSON.parse(exportAll(merged)).data.measurements).toHaveLength(1)
  })

  it('keeps photos per owner and only with consent', async () => {
    const saved = new Map<string, Photo>()
    const store = photoStore({ all: async () => [...saved.values()], put: async (p) => void saved.set(p.id, p), remove: async (id) => void saved.delete(id) }, async (b) => b)
    const jpg = new Blob(['x'], { type: 'image/jpeg' })
    await expect(store.add('alice', jpg, TODAY, false)).rejects.toThrow(/Allow/)
    await expect(store.add('alice', new Blob(['x'], { type: 'text/html' }), TODAY, true)).rejects.toThrow(/JPEG/)
    await store.add('alice', jpg, TODAY, true)
    expect(await store.list('bob')).toEqual([])
    await store.remove('bob', [...saved.keys()][0])
    expect(await store.list('alice')).toHaveLength(1)
    await store.removeAll('alice')
    expect(saved.size).toBe(0)
  })
})
