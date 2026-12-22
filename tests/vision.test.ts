/** Counting logic checked against synthetic landmarks. This is not a human accuracy test. */
import { describe, expect, it, vi } from 'vitest'
import { specById } from '../src/vision/exercises'
import { angle } from '../src/vision/geometry'
import { nextDelay } from '../src/vision/loop'
import { blockTelemetry } from '../src/vision/privacy'
import { createTracker } from '../src/vision/tracker'
import { curlPose, frontPose, mirrored, plankPose, player, pushupPose, squatPose } from './poses'

const setup = (id: string, aspect = 1) => {
  const tracker = createTracker(specById(id)!)
  return { tracker, ...player(tracker, aspect) }
}

const CASES = [
  { id: 'squat', make: squatPose, start: 175, full: 85, partial: 125 },
  { id: 'pushup', make: (v: number) => pushupPose(v), start: 172, full: 80, partial: 125 },
  { id: 'curl', make: curlPose, start: 170, full: 45, partial: 105 },
]

describe.each(CASES)('$id counting', ({ id, make, start, full, partial }) => {
  const rep = (p: ReturnType<typeof setup>, to = full) => {
    p.move(make, start, to)
    p.move(make, to, start)
    return p.hold(make(start), 300)
  }

  it('counts complete repetitions', () => {
    const p = setup(id)
    p.hold(make(start), 600)
    rep(p)
    rep(p)
    expect(rep(p)).toMatchObject({ reps: 3, partials: 0, status: 'tracking' })
  })

  it('does not count partial repetitions', () => {
    const p = setup(id)
    p.hold(make(start), 600)
    const s = rep(p, partial)
    expect(s).toMatchObject({ reps: 0, partials: 1 })
  })

  it('counts a long pause at the bottom, and jitter around it, once', () => {
    const p = setup(id)
    p.hold(make(start), 600)
    p.move(make, start, full)
    for (let i = 0; i < 8; i++) {
      p.hold(make(full), 160)
      p.hold(make(full + 12), 160)
    }
    p.move(make, full, start)
    expect(p.hold(make(start), 600).reps).toBe(1)
  })

  it('ignores a movement too fast to be real', () => {
    const p = setup(id)
    p.hold(make(start), 600)
    p.hold(make(full), 200)
    expect(p.hold(make(start), 600).reps).toBe(0)
  })

  it('needs the starting position first', () => {
    const p = setup(id)
    p.hold(make(full), 600)
    expect(p.hold(make(full), 100).reps).toBe(0)
    expect(p.hold(make(start), 600).reps).toBe(0)
  })

  it('counts the same when mirrored', () => {
    const p = setup(id)
    const flip = (v: number) => mirrored(make(v))
    p.hold(flip(start), 600)
    p.move(flip, start, full)
    p.move(flip, full, start)
    expect(p.hold(flip(start), 300).reps).toBe(1)
  })
})

describe('unreliable tracking', () => {
  const ready = () => {
    const p = setup('squat')
    p.hold(squatPose(175), 600)
    return p
  }
  const dim = (v: number) => squatPose(v).map((l) => ({ ...l, visibility: 0.3 }))

  it('counts nothing at low confidence', () => {
    const p = setup('squat')
    p.hold(dim(175), 600)
    p.move(dim, 175, 85)
    const s = p.move(dim, 85, 175)
    expect(s.reps).toBe(0)
    expect(s.feedback).toMatch(/into frame/)
    expect(s.confidence).toBeLessThan(0.5)
  })

  it('reports missing landmarks and an empty picture', () => {
    expect(setup('squat').hold(null, 1000)).toMatchObject({ status: 'not-visible', reps: 0, confidence: 0 })
    const noAnkles = squatPose(175)
    noAnkles[27] = { ...noAnkles[27], visibility: 0 }
    noAnkles[28] = { ...noAnkles[28], visibility: 0 }
    expect(setup('squat').hold(noAnkles, 1000).status).toBe('not-visible')
  })

  it('treats a joint outside the picture as not visible', () => {
    const cut = squatPose(175).map((l) => ({ ...l, y: l.y + 0.3 }))
    expect(setup('squat').hold(cut, 1000).status).toBe('not-visible')
  })

  it('rides out a brief occlusion mid-rep', () => {
    const p = ready()
    p.move(squatPose, 175, 85)
    p.hold(null, 300)
    p.move(squatPose, 85, 175)
    expect(p.hold(squatPose(175), 300).reps).toBe(1)
  })

  it('discards a rep when tracking is lost, then recovers', () => {
    const p = ready()
    p.move(squatPose, 175, 85)
    expect(p.hold(null, 1500).status).toBe('lost')
    expect(p.hold(squatPose(175), 600)).toMatchObject({ status: 'tracking', reps: 0 })
    p.move(squatPose, 175, 85)
    p.move(squatPose, 85, 175)
    expect(p.hold(squatPose(175), 300).reps).toBe(1)
  })

  it('discards a rep that spans a long gap, such as a hidden tab', () => {
    const p = ready()
    p.move(squatPose, 175, 85)
    p.skip(5000)
    expect(p.hold(squatPose(175), 600).reps).toBe(0)
  })

  it('asks for the right camera angle', () => {
    const facing = setup('squat').hold(frontPose(), 1000)
    expect(facing.status).toBe('wrong-view')
    expect(facing.feedback).toMatch(/side-on/)
  })

  it('works in portrait and landscape', () => {
    for (const aspect of [9 / 16, 16 / 9]) {
      // squeeze x so the body has the same real shape at this aspect ratio
      const make = (v: number) => squatPose(v).map((l) => ({ ...l, x: 0.5 + (l.x - 0.5) / aspect }))
      const p = setup('squat', aspect)
      p.hold(make(175), 600)
      p.move(make, 175, 85)
      p.move(make, 85, 175)
      expect(p.hold(make(175), 300).reps).toBe(1)
    }
  })
})

describe('pause and resume', () => {
  it('ignores movement while paused and keeps the count', () => {
    const p = setup('squat')
    const rep = () => { p.move(squatPose, 175, 85); p.move(squatPose, 85, 175); return p.hold(squatPose(175), 300) }
    p.hold(squatPose(175), 600)
    rep()
    p.tracker.pause()
    expect(rep()).toMatchObject({ status: 'paused', reps: 1 })
    p.tracker.resume()
    p.hold(squatPose(175), 600)
    expect(rep().reps).toBe(2)
  })

  it('does not finish a rep that was interrupted by a pause', () => {
    const p = setup('squat')
    p.hold(squatPose(175), 600)
    p.move(squatPose, 175, 85)
    p.tracker.pause()
    p.tracker.resume()
    expect(p.hold(squatPose(175), 600).reps).toBe(0)
  })
})

describe('plank timing', () => {
  it('accepts moderate perspective with aligned hips but rejects a broad front view', () => {
    const pose = plankPose()
    pose[12].x = 0.49
    expect(setup('plank').hold(pose, 1500).holdMs).toBeGreaterThan(1300)
    pose[24].x = 0.74
    const blocked = setup('plank').hold(pose, 1500)
    expect(blocked).toMatchObject({ status: 'wrong-view', phase: 'Not counting', holdMs: 0 })
  })

  it('drops Holding on the first missed frame and never credits gaps or pauses', () => {
    const p = setup('plank')
    const before = p.hold(plankPose(), 900).holdMs
    expect(p.hold(null, 40)).toMatchObject({ phase: 'Not counting', holdMs: before })
    expect(p.hold(plankPose(), 40).holdMs).toBe(before)
    expect(p.tracker.pause().phase).toBe('Paused')
    expect(p.tracker.resume().phase).not.toBe('Holding')
  })

  it('counts only time spent in position', () => {
    const p = setup('plank')
    expect(p.hold(plankPose(), 5000).holdMs).toBeGreaterThan(4800)
    const good = p.tracker.state.holdMs
    const sagging = p.hold(plankPose(0.12), 3000)
    expect(sagging.holdMs - good).toBeLessThan(300)
    expect(sagging.feedback).toMatch(/hips/i)
    p.hold(null, 3000)
    const after = p.hold(plankPose(), 1000)
    expect(after.holdMs - sagging.holdMs).toBeLessThan(1100)
  })

  it('does not add time across a pause or a stall', () => {
    const p = setup('plank')
    const before = p.hold(plankPose(), 1000).holdMs
    p.tracker.pause()
    p.hold(plankPose(), 5000)
    p.tracker.resume()
    p.skip(20000)
    expect(p.hold(plankPose(), 40).holdMs - before).toBeLessThan(100)
  })
})

describe('form observations', () => {
  it('mentions sagging hips in a push-up', () => {
    const p = setup('pushup')
    p.hold(pushupPose(172), 600)
    expect(p.hold(pushupPose(172, 0.12), 600).feedback).toMatch(/hips/i)
  })
})

describe('additional exercises', () => {
  const run = (id: string, make: (v: number) => ReturnType<typeof frontPose>) => {
    const p = setup(id)
    p.hold(make(0), 600)
    p.move(make, 0, 1)
    p.move(make, 1, 0)
    return p.hold(make(0), 300).reps
  }
  const mix = (a: number, b: number, v: number) => a + (b - a) * v

  it('counts a lateral raise', () => {
    expect(run('lateral', (v) => frontPose({ raise: mix(10, 90, v) }))).toBe(1)
  })
  it('counts a jumping jack only when arms and legs both move', () => {
    expect(run('jacks', (v) => frontPose({ raise: mix(10, 160, v), spread: mix(0.01, 0.15, v) }))).toBe(1)
    expect(run('jacks', (v) => frontPose({ raise: mix(10, 160, v), spread: 0.01 }))).toBe(0)
  })
})

describe('performance and privacy', () => {
  it('slows inference on slow devices, within limits', () => {
    expect(nextDelay(5)).toBe(33)
    expect(nextDelay(60)).toBe(120)
    expect(nextDelay(900)).toBe(250)
  })

  it('blocks MediaPipe usage logging and nothing else', async () => {
    const real = vi.fn(async () => new Response('ok'))
    const scope = { fetch: real as unknown as typeof fetch }
    blockTelemetry(scope)
    expect((await scope.fetch('https://odml.pa.googleapis.com/v1/log', { method: 'POST' })).status).toBe(403)
    expect(real).not.toHaveBeenCalled()
    await scope.fetch('/models/pose_landmarker_lite.task')
    expect(real).toHaveBeenCalledOnce()
  })

  it('measures angles', () => {
    expect(angle({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 })).toBeCloseTo(90)
  })
})
