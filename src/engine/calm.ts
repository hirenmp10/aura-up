/**
 * Turns a yoga flow or a meditation into a timeline: segments to show and lines to speak, at exact seconds.
 * The player only plays it back, so timing and wording are tested here without a browser.
 */
import { CALM_SAFETY, poseById, type Flow, type Meditation, type Phase, type Pose, type Side } from '../data/calm'
import type { Profile } from '../types'

export type Length = 'short' | 'standard' | 'long'
export const LENGTH_SCALE: Record<Length, number> = { short: 0.7, standard: 1, long: 1.4 }

export interface Cue { at: number; text: string }
export interface Segment {
  start: number
  dur: number
  kind: 'intro' | 'pose' | 'breath' | 'guide' | 'close'
  title: string
  detail: string
  side?: Side
  inversion?: boolean
  breath?: Phase[]
  /** pose number and count, for "3 of 12" */
  index?: number
  count?: number
}
export interface Timeline { total: number; segments: Segment[]; cues: Cue[]; sleep?: boolean }

/** Rough seconds to say a line at the calm speaking rate (about 2.2 words a second), plus a breath. */
export const speakSec = (text: string) => Math.ceil(text.trim().split(/\s+/).length / 2.2 + 1)

const fill = (s: string, side?: Side) => (side ? s.replaceAll('{side}', side).replaceAll('{other}', side === 'right' ? 'left' : 'right') : s)
const round5 = (n: number) => Math.round(n / 5) * 5

const CLOSE = 'Gently let your breath return to its own rhythm. Notice how you feel. When you are ready, open your eyes.'
const SLEEP_CLOSE = 'You can stay here as long as you like. Sleep well.'

function builder() {
  const segments: Segment[] = []
  const cues: Cue[] = []
  let t = 0
  return {
    add(seg: Omit<Segment, 'start'>, lines: [number, string][] = []) {
      segments.push({ ...seg, start: t })
      for (const [at, text] of lines) cues.push({ at: t + at, text })
      t += seg.dur
    },
    done: (sleep?: boolean): Timeline => ({ total: t, segments, cues: cues.sort((a, b) => a.at - b.at), sleep }),
  }
}

export function flowTimeline(flow: Flow, length: Length = 'standard'): Timeline {
  const b = builder()
  const parts = flow.poses.flatMap(([id, sec]): { pose: Pose; hold: number; side?: Side }[] => {
    const pose = poseById(id)
    if (!pose) return []
    const hold = Math.max(20, round5(sec * LENGTH_SCALE[length]))
    return pose.sides ? (['right', 'left'] as Side[]).map((side) => ({ pose, hold, side })) : [{ pose, hold }]
  })
  const minutes = Math.round(parts.reduce((a, p) => a + p.hold, 0) / 60)
  const intro = `${flow.name}. About ${minutes} minutes. Follow my voice; you do not need to watch the screen. Move gently and never into pain.`
  b.add({ kind: 'intro', dur: speakSec(intro) + 1, title: flow.name, detail: flow.blurb }, [[0, intro]])
  parts.forEach(({ pose, hold, side }, i) => {
    const second = side === 'left'
    const setup = fill(pose.setup, side)
    const opening = second ? `Switch sides. ${setup}` : `${pose.name}${side ? `, ${side} side` : ''}. ${setup}`
    const lines: [number, string][] = [[0, opening]]
    // Cues spaced about 12 s apart once the setup has been said, none in the last 5 s.
    let at = speakSec(opening) + 5
    let k = second ? 1 : 0
    while (at < hold - 5 && pose.cues.length) {
      lines.push([at, pose.cues[k % pose.cues.length]])
      k++
      at += 12
    }
    b.add({ kind: 'pose', dur: hold, title: pose.name, detail: setup, side, inversion: pose.inversion, index: i + 1, count: parts.length }, lines)
  })
  b.add({ kind: 'close', dur: speakSec(CLOSE) + 3, title: 'Well done', detail: 'Take a moment before you get up.' }, [[0, CLOSE]])
  return b.done()
}

export const cycleSec = (phases: Phase[]) => phases.reduce((a, p) => a + p.sec, 0)

export function meditationTimeline(m: Meditation, minutes = m.minutes[0]): Timeline {
  const b = builder()
  const target = minutes * 60
  const close = m.sleep ? SLEEP_CLOSE : CLOSE
  const closeDur = speakSec(close) + (m.sleep ? 20 : 3)
  const intro = m.kind === 'breath' ? `${m.intro} Let's begin.` : m.intro
  const introDur = speakSec(intro) + 1
  b.add({ kind: 'intro', dur: introDur, title: m.name, detail: m.blurb }, [[0, intro]])

  if (m.kind === 'breath' && m.breath) {
    const cycle = cycleSec(m.breath)
    const cycles = Math.max(3, Math.round((target - introDur - closeDur) / cycle))
    const half = Math.floor(cycles / 2)
    const lines: [number, string][] = []
    for (let c = 0; c < cycles; c++) {
      // Every word for the first three breaths, then one breath in six, so the voice guides without nagging.
      const prompt = c < 3 || c % 6 === 0
      let at = c * cycle
      for (const p of m.breath) {
        if (prompt) lines.push([at, p.say])
        at += p.sec
      }
      if (!prompt && c === half) lines.push([c * cycle, 'Halfway. Keep the same easy rhythm.'])
    }
    b.add({ kind: 'breath', dur: cycles * cycle, title: m.name, detail: 'Follow the circle', breath: m.breath }, lines)
  } else if (m.script) {
    const speak = m.script.reduce((a, [line]) => a + speakSec(line), 0)
    const gaps = m.script.reduce((a, [, g]) => a + g, 0)
    // Stretch or shrink the quiet between lines to fit the chosen length, never below a third.
    const k = Math.max(0.33, (target - introDur - closeDur - speak) / gaps)
    m.script.forEach(([line, gap], i) => {
      b.add({ kind: 'guide', dur: speakSec(line) + Math.round(gap * k), title: m.name, detail: line, index: i + 1, count: m.script!.length }, [[0, line]])
    })
  }
  b.add({ kind: 'close', dur: closeDur, title: m.sleep ? 'Sleep well' : 'Well done', detail: m.sleep ? 'The sound fades out by itself.' : 'Take a moment before you get up.' }, [[0, close]])
  return b.done(m.sleep)
}

/** Which segment is playing at second t (the last one once it is over). */
export function segmentAt(tl: Timeline, t: number): number {
  for (let i = tl.segments.length - 1; i >= 0; i--) if (t >= tl.segments[i].start) return i
  return 0
}

export interface BreathState { index: number; phase: Phase; left: number; from: number; cycle: number }

/** Where in the breath pattern second t falls (t from the start of the breathing). */
export function breathAt(phases: Phase[], t: number): BreathState {
  const cycle = cycleSec(phases)
  const n = Math.floor(Math.max(0, t) / cycle)
  let tt = Math.max(0, t) - n * cycle
  for (let i = 0; i < phases.length; i++) {
    if (tt < phases[i].sec || i === phases.length - 1) {
      return { index: i, phase: phases[i], left: Math.max(0, phases[i].sec - tt), from: phases[(i + phases.length - 1) % phases.length].scale, cycle: n }
    }
    tt -= phases[i].sec
  }
  return { index: 0, phase: phases[0], left: phases[0].sec, from: phases.at(-1)!.scale, cycle: n }
}

export const hasInversion = (tl: Timeline) => tl.segments.some((s) => s.inversion)
export const SAFETY = CALM_SAFETY

// --- What to suggest today -------------------------------------------------------------------------------

export interface CalmPick { kind: 'flow' | 'meditation'; id: string; reason: string }

const JOINTS = /knee|wrist|hip|back|balance|dizz|fall|arthritis/i

/** App rules, stated as such: seated yoga when joints or balance are a concern, otherwise by time of day. */
export function suggestCalm(profile: Pick<Profile, 'age' | 'limitations'> | null, now = new Date()): CalmPick {
  const h = now.getHours()
  if (profile && (profile.age >= 65 || JOINTS.test(profile.limitations ?? ''))) {
    return { kind: 'flow', id: 'chair', reason: profile.age >= 65 ? 'Seated poses, easy on the knees, wrists and balance, as you are 65 or over.' : 'Seated poses, because of what you noted about your joints or balance.' }
  }
  if (h < 11) return { kind: 'flow', id: 'morning', reason: 'A gentle start to the morning.' }
  if (h >= 21) return { kind: 'meditation', id: 'sleep', reason: 'It is late: a wind-down to help you sleep.' }
  if (h >= 17) return { kind: 'flow', id: 'back-hips', reason: 'Evening: release the back and hips after the day.' }
  return { kind: 'meditation', id: 'sigh', reason: 'A five-minute reset in the middle of the day.' }
}

// --- Minutes practised -------------------------------------------------------------------------------------

export interface CalmEntry { id: string; sec: number; at: number }
const LOG_KEY = 'fitnessapp:calm-log'
type Store = Pick<Storage, 'getItem' | 'setItem'>
const local = (): Store | null => (typeof localStorage === 'undefined' ? null : localStorage)

export function loadCalmLog(store: Store | null = local()): CalmEntry[] {
  try {
    const v = JSON.parse(store?.getItem(LOG_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((e) => e && typeof e.sec === 'number' && typeof e.at === 'number') : []
  } catch {
    return []
  }
}

/** Keeps the last 200 sessions; counts only sessions of at least a minute. */
export function logCalm(entry: CalmEntry, store: Store | null = local()) {
  if (entry.sec < 60) return
  try {
    store?.setItem(LOG_KEY, JSON.stringify([...loadCalmLog(store), entry].slice(-200)))
  } catch {
    // a record only
  }
}

/** Minutes since Monday 00:00 local time. */
export function minutesThisWeek(log: CalmEntry[], now = new Date()): number {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7))
  return Math.round(log.filter((e) => e.at >= monday.getTime()).reduce((a, e) => a + e.sec, 0) / 60)
}
