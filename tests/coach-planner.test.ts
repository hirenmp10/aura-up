/**
 * Sprint 03: the Coach understands everyday requests and answers them with the app's own
 * calculations and validated, confirmable proposals. Covers the request examples from the brief.
 */
import { describe, expect, it } from 'vitest'
import { planReply } from '../src/coach/planner'
import { mentionedExercises, normalise, understand } from '../src/coach/understand'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { exerciseById } from '../src/data/exercises'
import type { CoachState } from '../src/engine/coach'
import { isAllowed } from '../src/engine/constraints'
import { constraintsFor } from '../src/engine/generator'
import { askCoach } from '../src/services/ai'
import { buildContext } from '../src/services/coachContext'
import { decide, propose, type Proposal } from '../src/services/coachActions'
import { addMessage, expiry, preferenceKind } from '../src/store/coach'
import { currentPlan, ensurePlan, trainingInput } from '../src/store/training'
import { initial, type Data } from '../src/store/useStore'
import { parseAction, parseRequest, type AiAction } from '../supabase/functions/_shared/protocol'
import type { WorkoutLog } from '../src/types'

const DAY = '2026-03-02' // a Monday, and a gym day in the hybrid fixture
const feedback = { difficulty: 3, energy: 3, fatigue: 3, satisfaction: 3, discomfort: false, discomfortNotes: '' }
const log = (id: string, date: string, reps: number, weight = 40): WorkoutLog => ({
  id, date, name: 'Gym', durationMin: 40, feedback,
  exercises: [{ exerciseId: 'bench', sets: [{ weight, reps, done: true }] }, { exerciseId: 'squat', sets: [{ weight: 60, reps, done: true }] }],
})

function hybrid(patch: Partial<Data> = {}): Data {
  const d: Data = {
    ...initial,
    profile: {
      ...DEFAULT_PROFILE, location: 'both', experience: 'intermediate', availableEquipment: ['dumbbells', 'bench', 'pullup_bar'], trainingDays: [0, 2, 4], daysPerWeek: 3,
      training: { modes: ['gym', 'calisthenics'], ratings: [15], selected: 15, gear: ['handles'], gymDays: [0, 2, 4] },
    },
    ...patch,
  }
  return { ...d, ...ensurePlan(d, DAY) }
}
function state(d: Data): CoachState {
  const input = trainingInput(d, DAY)!
  const plan = currentPlan(d, DAY)!
  return { input, constraints: constraintsFor(input), plan, session: plan.days.find((x) => x.date === DAY)?.session ?? null, readiness: null }
}
const ok = (r: ReturnType<typeof propose>): Proposal => {
  if ('rejected' in r) throw new Error('rejected: ' + r.rejected)
  return r
}
const ask = (q: string, d: Data, history: { role: 'user' | 'coach'; text: string }[] = []) => askCoach(q, state(d), { consent: false, history })

describe('understanding everyday wording', () => {
  it('corrects typos and slang without changing numbers or short words', () => {
    expect(normalise('im tired, gimme a shrt 15 min hoem wrkout')).toContain('short 15 minutes home workout')
    expect(normalise('give me five push ups')).toBe('give me five push-up')
  })
  it('extracts several constraints from one message', () => {
    const u = understand('im tired, gimme a shrt 15 min hoem wrkout')
    expect(u).toMatchObject({ minutes: 15, venue: 'home', tired: true, wantsWorkout: true })
    expect(understand('I only have a 15 lb resistance tube')).toMatchObject({ pounds: 15, onlyKit: true, modes: ['tube'] })
    expect(understand('I only have 20 minutes').onlyKit).toBeUndefined()
  })
  it('tells a lasting change from a one-day constraint', () => {
    expect(understand('I have permanently stopped going to the gym')).toMatchObject({ quitGym: true, venue: 'home', scope: 'permanent' })
    expect(understand("I don't have access to the gym today")).toMatchObject({ venue: 'home', scope: 'today' })
    expect(understand('Create a four-day workout using only dumbbells').days).toBeUndefined()
    expect(understand('Make the previous plan three days instead').days).toBe(3)
  })
  it('finds named exercises, including plurals and hyphenation', () => {
    expect(mentionedExercises(normalise('i hate push ups and burpees'))).toEqual(['pushup', 'burpee'])
    expect(understand('Remember that I dislike burpees').dislikes).toEqual(['burpee'])
  })
})

describe('Coach replies built from app data', () => {
  it('no gym today: a home session for today only, within home equipment', async () => {
    const d = hybrid()
    const reply = await ask("I don't have access to the gym today.", d)
    expect(reply.source).toBe('rules')
    expect(reply.text).toMatch(/No gym today/)
    expect(reply.proposals).toEqual([{ type: 'custom_workout', focus: expect.any(String), minutes: expect.any(Number), venue: 'home', modes: ['calisthenics'] }])
    const preview = ok(propose(reply.proposals[0], d, DAY))
    expect(preview.title).toMatch(/^Home/)
    expect(preview.warnings[0]).toMatch(/today only/i)
    const home = constraintsFor({ ...trainingInput(d, DAY)!, profile: { ...d.profile!, location: 'home', training: { ...d.profile!.training!, modes: ['calisthenics'] } } }, DAY)
    const after = { ...d, ...preview.apply!(d, () => 'id') }
    const session = currentPlan(after, DAY)!.days.find((x) => x.date === DAY)!.session!
    expect(session.exercises.length).toBeGreaterThan(0)
    expect(session.exercises.every((p) => isAllowed(exerciseById(p.exerciseId), home))).toBe(true)
    expect(after.profile).toBe(d.profile) // Profile is untouched
  })

  it('Beast Mode at home combines disciplines with the owned tube and no gym kit', async () => {
    const d = hybrid()
    const reply = await ask('Give me Beast Mode at home.', d)
    const action = reply.proposals[0] as Extract<AiAction, { type: 'custom_workout' }>
    expect(action.modes).toEqual(['home', 'calisthenics', 'tube'])
    const preview = ok(propose(action, d, DAY))
    expect(preview.title).toMatch(/Beast Mode/)
    const ids = preview.lines.join('\n')
    expect(ids).toMatch(/Tube .* · 15 lb/)
    expect(ids).not.toMatch(/Barbell|Machine|Cable/)
  })

  it('a stated tube rating gives a tube-only, single-tube session and needs confirmed grips', async () => {
    const d = hybrid()
    const reply = await ask('I only have a 15 lb resistance tube.', d)
    const preview = ok(propose(reply.proposals[0], d, DAY))
    const moves = preview.lines.slice(1)
    expect(moves.length).toBeGreaterThan(0)
    expect(moves.every((l) => /· 15 lb/.test(l))).toBe(true)
    // Tube resistance is not a free-weight load: no kg on tube lines.
    expect(moves.some((l) => /kg/.test(l))).toBe(false)
    const noGrips = hybrid({ profile: { ...hybrid().profile!, training: { ...hybrid().profile!.training!, gear: [] } } })
    expect(propose(reply.proposals[0], noGrips, DAY)).toEqual({ rejected: expect.stringMatching(/handles or factory grips/) })
  })

  it('tired + short + home: one message, one lighter home session', async () => {
    const d = hybrid()
    const reply = await ask('im tired, gimme a shrt 15 min hoem wrkout', d)
    expect(reply.proposals[0]).toMatchObject({ type: 'custom_workout', minutes: 15, venue: 'home', easier: true })
    const preview = ok(propose(reply.proposals[0], d, DAY))
    expect(preview.warnings.join(' ')).toMatch(/easier/i)
  })

  it('replace the last two exercises swaps today’s plan, but defers to a review in progress', async () => {
    const d = hybrid()
    const s = state(d)
    const reply = await ask('Replace the last two exercises.', d)
    expect(reply.proposals).toEqual([{ type: 'replace_last', count: 2 }])
    const preview = ok(propose(reply.proposals[0], d, DAY))
    const before = s.session!.exercises.slice(-2).map((p) => exerciseById(p.exerciseId).name)
    expect(preview.lines.slice(0, 2).map((l) => l.split(' → ')[0])).toEqual(before)
    const review = await ask('Replace the last two exercises.', d, [{ role: 'user', text: 'Yesterday’s workout was too difficult.' }])
    expect(review.proposals.some((p) => p.type === 'replace_last')).toBe(false)
  })

  it('a dislike becomes a real exclusion that reaches the generator', async () => {
    const d = hybrid()
    const reply = await ask('Remember that I dislike burpees.', d)
    expect(reply.proposals.map((p) => p.type)).toEqual(['remember', 'avoid_exercise'])
    const after = { ...d, ...ok(propose(reply.proposals[1], d, DAY)).apply!(d, () => 'id') }
    expect(after.exercisePrefs.avoided).toContain('burpee')
    expect(currentPlan(after, DAY)!.days.flatMap((x) => x.session?.exercises ?? []).some((p) => p.exerciseId === 'burpee')).toBe(false)
  })

  it('permanently stopping the gym changes saved modes and keeps edited days', async () => {
    let d = hybrid()
    const edit = ok(propose({ type: 'custom_workout', focus: 'core', minutes: 20 }, d, DAY))
    d = { ...d, ...edit.apply!(d, () => 'id') }
    const reply = await ask('I have permanently stopped going to the gym.', d)
    expect(reply.proposals).toEqual([{ type: 'set_modes', modes: ['home', 'calisthenics'] }])
    const preview = ok(propose(reply.proposals[0], d, DAY))
    expect(preview.lines.join('\n')).toMatch(/your edit kept/)
    const after = { ...d, ...preview.apply!(d, () => 'id') }
    expect(after.profile!.training!.modes).toEqual(['home', 'calisthenics'])
    expect(after.profile!.location).toBe('home')
    expect(currentPlan(after, DAY)!.days.find((x) => x.date === DAY)!.session!.focus).toBe('core')
  })

  it('changing training days respects the safe weekly limit', () => {
    const d = hybrid({ profile: { ...hybrid().profile!, experience: 'beginner' } })
    expect(propose({ type: 'set_days', days: 6 }, d, DAY)).toEqual({ rejected: expect.stringMatching(/limit of 4/) })
    const preview = ok(propose({ type: 'set_days', days: 4 }, d, DAY))
    const after = { ...d, ...preview.apply!(d, () => 'id') }
    expect(after.profile!.trainingDays).toHaveLength(4)
  })

  it('compares and judges progress only from recorded sessions, and says when there is too little', async () => {
    const few = hybrid({ workouts: [log('a', '2026-02-27', 8)] })
    expect((await ask('Am I actually improving?', few)).text).toMatch(/can’t tell yet: 1 completed workout/)
    const d = hybrid({ workouts: [log('a', '2026-02-20', 8), log('b', '2026-02-24', 8), log('c', '2026-02-27', 10), { ...log('demo', '2026-02-28', 30), demo: true }] })
    const improving = await ask('Am I actually improving?', d)
    expect(improving.text).toMatch(/^Yes/)
    expect(improving.text).toMatch(/Barbell Bench Press: \+/)
    const compare = await ask('Compare my last three workouts.', d)
    expect(compare.text).toContain('2026-02-20 · 2 completed sets')
    expect(compare.text).not.toContain('2026-02-28')
    expect(compare.text).toMatch(/Barbell Bench Press: 40 kg × 8 → 40 kg × 8 → 40 kg × 10/)
    const fractional = hybrid({ workouts: [log('a', '2026-02-20', 8, 40), log('b', '2026-02-24', 8, 42.5)] })
    expect((await ask('Compare my last two workouts.', fractional)).text).toMatch(/Barbell Bench Press: 40 kg × 8 → 42\.5 kg × 8/)
  })

  it('a first pull-up goal reads the log and respects prerequisites', async () => {
    const d = hybrid()
    const reply = await ask('I want to achieve my first pull-up.', d)
    expect(reply.text).toMatch(/don’t see any pull-up sets/)
    expect(reply.text).toMatch(/won’t mark you ready from a single session/)
    expect(reply.proposals.map((p) => p.type)).toEqual(['remember', 'custom_workout'])
    // A beginner never gets the advanced pull-up prescribed.
    const beginner = hybrid({ profile: { ...hybrid().profile!, experience: 'beginner' } })
    const preview = ok(propose(reply.proposals[1], beginner, DAY))
    expect(preview.lines.join('\n')).not.toMatch(/^Pull-Up:/m)
  })

  it('leaves requests it does not own to the existing coach', () => {
    const d = hybrid()
    for (const q of ['What should I train today?', 'Create a four-day workout using only dumbbells.', 'Design a gym workout for strength', 'Create a short recovery routine based on my sleep'])
      expect(planReply(q, state(d))).toBeNull()
  })
})

describe('AI explains, the app decides', () => {
  const ctx = (d: Data, q: string) => buildContext(d, DAY, q)

  it('sends what was understood and the validated draft; keeps app proposals first', async () => {
    const d = hybrid({ aiConsent: true, coach: { ...initial.coach, consentVersion: 1 } })
    let sent: unknown
    const provider = { complete: async (req: unknown) => { sent = req; return { version: 1, text: 'Home today, then.', actions: [{ type: 'generate_workout', focus: 'legs', minutes: 30 }], meta: { model: 'test-model' } } } }
    const q = "I don't have access to the gym today."
    const reply = await askCoach(q, state(d), { consent: true, provider, context: ctx(d, q), history: [] })
    expect(parseRequest(sent)).not.toBeNull()
    const context = (sent as { context: Record<string, unknown> }).context
    expect(context.request).toMatchObject({ venue: 'home', scope: 'today' })
    expect((context.draft as string[])[0]).toMatch(/No gym today/)
    expect(reply).toMatchObject({ source: 'ai', text: 'Home today, then.', planned: 'custom_workout', meta: { model: 'test-model' } })
    expect(reply.proposals.map((p) => p.type)).toEqual(['custom_workout', 'generate_workout'])
    expect(reply.proposals.every((p) => parseAction(p))).toBe(true)
  })

  it('passes general questions to the model untouched (the integration Stop stage relies on this)', async () => {
    const d = hybrid({ aiConsent: true, coach: { ...initial.coach, consentVersion: 1 } })
    for (const q of ['tell me about foam rolling for beginners', 'tell me about stretching routines']) {
      expect(planReply(q, state(d))).toBeNull()
      const provider = { complete: async () => ({ version: 1, text: 'Synthetic stub answer.', actions: [] }) }
      const reply = await askCoach(q, state(d), { consent: true, provider, context: ctx(d, q), history: [] })
      expect([reply.source, reply.text, reply.proposals]).toEqual(['ai', 'Synthetic stub answer.', []])
    }
  })

  it('keeps the calculated comparison when the model only adds words', async () => {
    const d = hybrid({ workouts: [log('a', '2026-02-20', 8), log('b', '2026-02-24', 9)] })
    const provider = { complete: async () => ({ version: 1, text: 'Steady progress.', actions: [] }) }
    const reply = await askCoach('Compare my last three workouts.', state(d), { consent: true, provider, context: ctx(d, 'Compare my last three workouts.'), history: [] })
    expect(reply.text).toMatch(/^Only 2 completed workouts recorded/)
    expect(reply.text).toMatch(/Coach · Steady progress\.$/)
  })

  it('with personalisation off, no draft built from records is shared', async () => {
    const d = hybrid({ workouts: [log('a', '2026-02-20', 8)], coach: { ...initial.coach, personalise: false } })
    let sent: { context: Record<string, unknown> } | undefined
    const provider = { complete: async (req: never) => { sent = req; return { version: 1, text: 'ok', actions: [] } } }
    await askCoach('Compare my last three workouts.', state(d), { consent: true, provider, context: ctx(d, 'Compare my last three workouts.'), history: [] })
    expect(sent!.context.draft).toBeUndefined()
    expect(JSON.stringify(sent)).not.toContain('2026-02-20')
  })

  it('memory commands never reach the provider', async () => {
    const d = hybrid()
    let calls = 0
    const provider = { complete: async () => { calls++; return { version: 1, text: 'x', actions: [] } } }
    const reply = await askCoach('Remember that I dislike burpees.', state(d), { consent: true, provider, history: [] })
    expect(calls).toBe(0)
    expect(reply.source).toBe('rules')
  })

  it('a provider failure falls back to the same validated proposal and says so', async () => {
    const d = hybrid()
    const provider = { complete: async () => { throw new Error('network') } }
    const reply = await askCoach('Give me Beast Mode at home.', state(d), { consent: true, provider, history: [] })
    expect(reply.source).toBe('rules')
    expect(reply.notice).toMatch(/answer came from your device/)
    expect(reply.proposals[0].type).toBe('custom_workout')
  })

  it('an invalid model action is dropped with the whole response, never applied', async () => {
    const d = hybrid()
    const provider = { complete: async () => ({ version: 1, text: 'x', actions: [{ type: 'custom_workout', focus: 'full', minutes: 500 }] }) }
    const reply = await askCoach('Give me Beast Mode at home.', state(d), { consent: true, provider, history: [] })
    expect(reply.notice).toMatch(/didn’t pass/)
    expect(reply.proposals).toHaveLength(1)
    expect(reply.proposals[0]).not.toMatchObject({ minutes: 500 })
  })
})

describe('confirm → saved → still there after a reload', () => {
  it('a Coach workout replaces today only after confirmation and survives plan refreshes', async () => {
    let d = hybrid()
    const original = currentPlan(d, DAY)!.days.find((x) => x.date === DAY)!.session!
    const reply = await ask("I don't have access to the gym today.", d)
    d = { ...d, ...addMessage(d, 'c1', { id: 'm1', role: 'coach', date: DAY, text: reply.text, proposals: reply.proposals.map((action) => ({ action })) }, DAY) }
    expect(currentPlan(d, DAY)!.days.find((x) => x.date === DAY)!.session).toEqual(original) // nothing applied yet
    const { patch, error } = decide(d, 'c1', 'm1', 0, 'accepted', DAY, () => 'n1')
    expect(error).toBeNull()
    d = { ...d, ...patch }
    const saved = currentPlan(d, DAY)!.days.find((x) => x.date === DAY)!
    expect(saved.edited).toBe(true)
    expect(saved.session!.title).toMatch(/^Home/)
    // A reload rehydrates the store and Home calls ensurePlan again: the edit stays.
    const reloaded = JSON.parse(JSON.stringify(d)) as Data
    const again = { ...reloaded, ...ensurePlan(reloaded, DAY) }
    expect(currentPlan(again, DAY)!.days.find((x) => x.date === DAY)!.session).toEqual(saved.session)
    expect(decide(d, 'c1', 'm1', 0, 'accepted', DAY, () => 'n2').error).toMatch(/no longer available/)
  })
})

describe('temporary memory', () => {
  it('treats today, tonight and tomorrow as temporary', () => {
    expect(preferenceKind('No jumping today')).toBe('Temporary')
    expect(expiry('No jumping today', DAY)).toBe('2026-03-03')
    expect(expiry('Short session tomorrow', DAY)).toBe('2026-03-04')
    expect(expiry('I prefer mornings', DAY)).toBeUndefined()
  })
})
