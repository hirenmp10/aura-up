import { describe, expect, it } from 'vitest'
import { FLOWS, MEDITATIONS, POSES, flowById, meditationById, poseById } from '../src/data/calm'
import { PHOTOS } from '../src/data/images'
import { breathAt, cycleSec, flowTimeline, loadCalmLog, logCalm, meditationTimeline, minutesThisWeek, segmentAt, speakSec, suggestCalm } from '../src/engine/calm'

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } }

describe('yoga and meditation content', () => {
  it('every flow uses known poses and a bundled photo, and every sided pose names its side', () => {
    for (const f of FLOWS) {
      expect(PHOTOS[f.photo], f.id).toBeTruthy()
      for (const [id] of f.poses) expect(poseById(id), `${f.id}:${id}`).toBeTruthy()
    }
    for (const m of MEDITATIONS) expect(PHOTOS[m.photo], m.id).toBeTruthy()
    for (const p of POSES) {
      expect(p.cues.length, p.id).toBeGreaterThan(0)
      expect(/\{side\}|\{other\}/.test(p.setup), p.id).toBe(!!p.sides)
    }
  })

  it('chair yoga stays on the chair', () => {
    expect(flowById('chair')!.poses.every(([id]) => poseById(id)!.seated)).toBe(true)
  })
})

describe('yoga timeline', () => {
  const tl = flowTimeline(flowById('morning')!)

  it('runs each sided pose twice, right then left, with the side filled in', () => {
    const lunges = tl.segments.filter((s) => s.title === 'Low Lunge')
    expect(lunges.map((s) => s.side)).toEqual(['right', 'left'])
    expect(lunges[0].detail).toContain('Step your right foot forward')
    expect(lunges[1].detail).toContain('Step your left foot forward')
    expect(tl.cues.find((c) => c.at === lunges[1].start)!.text).toMatch(/^Switch sides\./)
    expect(tl.segments.find((s) => s.title === 'Tree Pose')!.detail).toContain('Stand on your left leg')
  })

  it('names each pose as it starts and speaks no cue in the last 5 seconds of a pose', () => {
    for (const s of tl.segments.filter((x) => x.kind === 'pose')) {
      const lines = tl.cues.filter((c) => c.at >= s.start && c.at < s.start + s.dur)
      expect(lines[0].at).toBe(s.start)
      if (s.side !== 'left') expect(lines[0].text.startsWith(s.title)).toBe(true)
      for (const c of lines.slice(1)) expect(c.at).toBeLessThan(s.start + s.dur - 5)
    }
  })

  it('segments follow each other without gaps and the length options scale the holds', () => {
    tl.segments.forEach((s, i) => { if (i) expect(s.start).toBe(tl.segments[i - 1].start + tl.segments[i - 1].dur) })
    const short = flowTimeline(flowById('morning')!, 'short').total
    const long = flowTimeline(flowById('morning')!, 'long').total
    expect(short).toBeLessThan(tl.total)
    expect(long).toBeGreaterThan(tl.total)
    expect(segmentAt(tl, 0)).toBe(0)
    expect(segmentAt(tl, tl.total + 5)).toBe(tl.segments.length - 1)
  })

  it('marks head-down poses', () => {
    expect(tl.segments.find((s) => s.title === 'Downward Dog')!.inversion).toBe(true)
    expect(tl.segments.find((s) => s.title === 'Mountain Pose')!.inversion).toBeFalsy()
  })
})

describe('breathing timeline', () => {
  it('cyclic sighing: in for 2, a 1-second sip, out for 6', () => {
    const sigh = meditationById('sigh')!.breath!
    expect(cycleSec(sigh)).toBe(9)
    expect(breathAt(sigh, 0).phase.kind).toBe('in')
    expect(breathAt(sigh, 2.5).phase.kind).toBe('sip')
    expect(breathAt(sigh, 3).phase.kind).toBe('out')
    expect(breathAt(sigh, 8.9).left).toBeCloseTo(0.1)
    expect(breathAt(sigh, 9).cycle).toBe(1)
    // the circle starts each part where the last one ended
    expect(breathAt(sigh, 0).from).toBe(0.55)
    expect(breathAt(sigh, 2.5).from).toBe(0.85)
  })

  it('fits the chosen minutes and guides every breath at first, then only now and then', () => {
    const m = meditationById('box')!
    for (const min of m.minutes) {
      const tl = meditationTimeline(m, min)
      expect(Math.abs(tl.total - min * 60)).toBeLessThanOrEqual(16)
    }
    const tl = meditationTimeline(m, 4)
    const seg = tl.segments.find((s) => s.kind === 'breath')!
    const inside = tl.cues.filter((c) => c.at >= seg.start && c.at < seg.start + seg.dur)
    const cycles = seg.dur / 16
    const prompted = Array.from({ length: cycles }, (_, c) => c).filter((c) => c < 3 || c % 6 === 0).length
    expect(inside.filter((c) => c.text === 'Breathe in')).toHaveLength(prompted)
    expect(prompted).toBeLessThan(cycles)
    expect(inside.slice(0, 4).map((c) => c.text)).toEqual(['Breathe in', 'Hold', 'Breathe out', 'Hold'])
  })
})

describe('guided meditation timeline', () => {
  it('spreads the script over the chosen length and leaves room to say each line', () => {
    const m = meditationById('body-scan')!
    for (const min of [5, 10, 15]) {
      const tl = meditationTimeline(m, min)
      expect(Math.abs(tl.total - min * 60) / (min * 60)).toBeLessThan(0.08)
      for (const s of tl.segments.filter((x) => x.kind === 'guide')) expect(s.dur).toBeGreaterThanOrEqual(speakSec(s.detail))
    }
  })

  it('a sleep session does not call you back at the end', () => {
    const tl = meditationTimeline(meditationById('sleep')!, 10)
    expect(tl.sleep).toBe(true)
    expect(tl.cues.at(-1)!.text).toMatch(/Sleep well/)
    expect(tl.cues.at(-1)!.text).not.toMatch(/open your eyes/)
  })
})

describe('suggestion and minutes', () => {
  const at = (h: number) => new Date(2026, 11, 21, h)
  it('suggests seated yoga at 65 and over or with joint or balance notes, otherwise by time of day', () => {
    expect(suggestCalm({ age: 70, limitations: '' }, at(12)).id).toBe('chair')
    expect(suggestCalm({ age: 40, limitations: 'bad knee' }, at(12)).id).toBe('chair')
    expect(suggestCalm({ age: 30, limitations: '' }, at(7)).id).toBe('morning')
    expect(suggestCalm({ age: 30, limitations: '' }, at(13)).id).toBe('sigh')
    expect(suggestCalm({ age: 30, limitations: '' }, at(19)).id).toBe('back-hips')
    expect(suggestCalm({ age: 30, limitations: '' }, at(22)).id).toBe('sleep')
    expect(suggestCalm(null, at(22)).id).toBe('sleep')
  })

  it('counts this week’s minutes from Monday and ignores sessions under a minute', () => {
    const store = memory()
    const monday = new Date(2026, 11, 21, 8).getTime()
    logCalm({ id: 'sigh', sec: 300, at: monday }, store)
    logCalm({ id: 'box', sec: 30, at: monday }, store)
    logCalm({ id: 'sleep', sec: 600, at: monday - 86400000 }, store)
    expect(loadCalmLog(store)).toHaveLength(2)
    expect(minutesThisWeek(loadCalmLog(store), new Date(2026, 11, 23))).toBe(5)
    expect(loadCalmLog({ getItem: () => 'not json', setItem: () => {} })).toEqual([])
  })
})
