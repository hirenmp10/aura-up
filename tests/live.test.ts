import { beforeEach, describe, expect, it } from 'vitest'
import { exerciseById } from '../src/data/exercises'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { openOwner } from '../src/services/owner'
import { STORAGE_KEY } from '../src/services/storage'
import { useStore } from '../src/store/useStore'
import type { LiveRecord } from '../src/store/live'
import { cameraError } from '../src/vision/camera'
import { SPECS } from '../src/vision/exercises'
import { createSpeaker, type VoiceSettings } from '../src/vision/speech'

describe('supported exercises', () => {
  it('each map to real library exercises with the right unit', () => {
    for (const spec of SPECS) {
      for (const id of spec.libraryIds) {
        expect(exerciseById(id)?.id, id).toBe(id)
        expect(exerciseById(id).measure, id).toBe(spec.kind === 'hold' ? 'sec' : 'reps')
      }
    }
  })
})

describe('saving live workouts', () => {
  beforeEach(() => {
    localStorage.clear()
    openOwner(null)
    useStore.getState().completeOnboarding({ ...DEFAULT_PROFILE, name: 'L' }, false)
  })
  const live = (): LiveRecord => ({ workoutId: null, startedAt: Date.now() - 120000, name: 'Live workout' })
  const save = (record: LiveRecord, exerciseId: string, reps: number, weight = 0) =>
    (record.workoutId = useStore.getState().recordLiveSet(record, { exerciseId, reps, weight }))

  it('stores the corrected count, grouping sets into one workout', () => {
    const r = live()
    save(r, 'curl', 11, 7.5) // camera said 9, user corrected to 11
    save(r, 'curl', 8, 7.5)
    save(r, 'bw-squat', 12)
    const [w, ...rest] = useStore.getState().workouts
    expect(rest).toHaveLength(0)
    expect(w.exercises).toEqual([
      { exerciseId: 'curl', sets: [{ weight: 7.5, reps: 11, done: true }, { weight: 7.5, reps: 8, done: true }] },
      { exerciseId: 'bw-squat', sets: [{ weight: 0, reps: 12, done: true }] },
    ])
    expect(w.durationMin).toBe(2)
  })

  it('persists, and stores nothing about the camera', () => {
    save(live(), 'pushup', 10)
    const saved = localStorage.getItem(STORAGE_KEY)!
    expect(JSON.parse(saved).state.workouts).toHaveLength(1)
    expect(saved).not.toMatch(/landmark|visibility|video/i)
  })

  it('ignores an empty or invalid set', () => {
    for (const reps of [0, -3, Number.NaN]) save(live(), 'pushup', reps)
    expect(useStore.getState().workouts).toHaveLength(0)
  })

  it('never changes manually recorded history or an unfinished manual workout', () => {
    useStore.getState().startCustom('curl')
    useStore.getState().updateSet(0, 0, { done: true, reps: 5 })
    useStore.getState().finishWorkout()
    useStore.getState().startCustom('pushup')
    const before = structuredClone(useStore.getState().workouts[0])
    const session = useStore.getState().session
    save(live(), 'curl', 10)
    const s = useStore.getState()
    expect(s.workouts).toHaveLength(2)
    expect(s.workouts.find((w) => w.id === before.id)).toEqual(before)
    expect(s.session).toEqual(session)
  })
})

describe('voice', () => {
  const setup = (settings: VoiceSettings = { muted: false, frequency: 'every' }) => {
    const spoken: string[] = []
    let time = 0
    const synth = { speaking: false, speak: (t: string) => void spoken.push(t), cancel: () => {} }
    return { spoken, synth, speaker: createSpeaker(synth, () => settings, () => time), wait: (ms: number) => (time += ms) }
  }

  it('respects mute and frequency', () => {
    expect(setup({ muted: true, frequency: 'every' }).speaker.say('1', 'rep', 1)).toBe(false)
    const fifth = setup({ muted: false, frequency: 'fifth' })
    for (let i = 1; i <= 10; i++) fifth.speaker.say(String(i), 'rep', i)
    expect(fifth.spoken).toEqual(['5', '10'])
    const sets = setup({ muted: false, frequency: 'sets' })
    sets.speaker.say('1', 'rep', 1)
    sets.speaker.say('Set done', 'set')
    expect(sets.spoken).toEqual(['Set done'])
  })

  it('does not repeat or talk over guidance', () => {
    const v = setup()
    for (let i = 0; i < 50; i++) {
      v.speaker.say('Move into frame', 'guidance')
      v.wait(100)
    }
    expect(v.spoken).toHaveLength(1)
    v.wait(15000)
    v.synth.speaking = true
    expect(v.speaker.say('Move into frame', 'guidance')).toBe(false)
  })
})

describe('camera errors', () => {
  it('explains a denied permission and offers manual counting', () => {
    expect(cameraError({ name: 'NotAllowedError' })).toMatch(/denied.*manual/)
    expect(cameraError({ name: 'NotFoundError' })).toMatch(/No suitable camera/)
    expect(cameraError(undefined)).toMatch(/manual/)
  })
})
