/** Turns a stream of pose frames into counted reps or hold time. Pure: no camera, no DOM. */
import type { Bodies, ExerciseSpec } from './exercises'
import { distance, INDEX, limb, type Landmark, type PoseFrame, type Side } from './geometry'
import { createSmoother } from './smoothing'

const AT_START = 0.2
const LEFT_START = 0.3
const FULL = 1
const ATTEMPT = 0.45
/** brief dropouts shorter than this don't interrupt a rep */
const GRACE_MS = 600
const ARM_MS = 200
const MAX_HOLD_STEP_MS = 250

export type Status = 'searching' | 'not-visible' | 'wrong-view' | 'not-in-position' | 'lost' | 'tracking' | 'paused'
export type TrackerEvent = 'rep' | 'partial' | 'lost' | 'recovered'

export interface TrackerState {
  status: Status
  phase: string
  reps: number
  partials: number
  holdMs: number
  /** 0–1, how clearly the needed joints are seen */
  confidence: number
  feedback: string
  event?: TrackerEvent
}

function visibility(spec: ExerciseSpec, landmarks: Landmark[], side: Side) {
  const values = spec.joints.map((j) => {
    const p = landmarks[INDEX[side][j]]
    const inside = !!p && p.x > -0.03 && p.x < 1.03 && p.y > -0.03 && p.y < 1.03
    return inside ? (p.visibility ?? 0) : 0
  })
  return { worst: Math.min(...values), mean: values.reduce((a, b) => a + b, 0) / values.length }
}

/** Shoulder width relative to torso length: small when side-on, large when facing the camera. */
function wrongView(spec: ExerciseSpec, b: Bodies, landmarks: Landmark[]) {
  const seen = [11, 12].every((i) => (landmarks[i]?.visibility ?? 0) > 0.5)
  const torso = distance(b.main.shoulder, b.main.hip)
  if (!seen || torso < 0.05) return null
  const ratio = distance(b.left.shoulder, b.right.shoulder) / torso
  if (spec.view === 'side' && ratio > 0.65) {
    // A near shoulder can project much wider than the hips in a low, oblique plank.
    // Keep the posture, visibility and straightness checks even in this narrow exception.
    const hipsSeen = [23, 24].every(i => (landmarks[i]?.visibility ?? 0) >= spec.minVisibility)
    const obliquePlank = spec.id === 'plank' && ratio <= 0.85 && hipsSeen
      && distance(b.left.hip, b.right.hip) / torso < 0.45
      && Math.abs(b.main.ankle.x - b.main.shoulder.x) > 1.5 * torso
    if (!obliquePlank) return 'Camera angle needs adjustment: turn side-on.'
  }
  if (spec.view === 'front' && ratio < 0.3) return 'Camera angle needs adjustment: face the camera.'
  return null
}

export function createTracker(spec: ExerciseSpec) {
  const smoother = createSmoother()
  let reps = 0
  let partials = 0
  let holdMs = 0
  let paused = false
  let side: Side = 'left'
  let armedSince: number | null = null
  let armed = false
  let cycle: { start: number; max: number; full: boolean } | null = null
  let badSince: number | null = null
  let lost = false
  let seen = false
  let lastT: number | null = null
  let holding = false
  let state: TrackerState = { status: 'searching', phase: spec.phases[0], reps: 0, partials: 0, holdMs: 0, confidence: 0, feedback: 'Move fully into frame.' }

  const abandon = () => {
    cycle = null
    armed = false
    armedSince = null
    holding = false
  }

  const emit = (patch: Partial<TrackerState>) => (state = { ...state, event: undefined, ...patch, reps, partials, holdMs })

  /** A frame we can't measure. Short gaps are ignored; longer ones reset the current rep. */
  const bad = (t: number, status: Status, feedback: string, confidence: number) => {
    badSince ??= t
    holding = false
    const stopped = spec.kind === 'hold' ? { phase: 'Not counting' } : {}
    if (t - badSince < GRACE_MS) return emit(spec.kind === 'hold'
      ? { ...stopped, confidence, status, feedback } : { confidence })
    abandon()
    smoother.reset()
    if (status === 'not-visible' && seen) {
      const first = !lost
      lost = true
      return emit({ ...stopped, status: 'lost', confidence, feedback: 'Tracking lost. Move fully into frame.', event: first ? 'lost' : undefined })
    }
    return emit({ ...stopped, status, confidence, feedback })
  }

  function update(frame: PoseFrame): TrackerState {
    if (paused) return state
    const { t } = frame
    const dt = lastT === null ? 0 : t - lastT
    if (dt < 0) return state
    lastT = t
    // The app was hidden or stalled: whatever happened in between wasn't observed.
    if (dt > 1000) {
      abandon()
      smoother.reset()
      badSince = null
    }
    if (!frame.landmarks) return bad(t, 'not-visible', 'Move fully into frame.', 0)

    const raw = frame.landmarks
    const left = visibility(spec, raw, 'left')
    const right = visibility(spec, raw, 'right')
    // Only change which side is measured between reps.
    if (spec.sides === 'one' && !cycle) {
      const other: Side = side === 'left' ? 'right' : 'left'
      const [current, next] = side === 'left' ? [left, right] : [right, left]
      if (next.mean > current.mean + 0.1) side = other
    }
    const used = spec.sides === 'both'
      ? { worst: Math.min(left.worst, right.worst), mean: (left.mean + right.mean) / 2 }
      : side === 'left' ? left : right
    if (used.worst < spec.minVisibility) return bad(t, 'not-visible', 'Move fully into frame.', used.mean)

    const points = smoother.next(raw, t)
    const l = limb(points, 'left', frame.aspect)
    const r = limb(points, 'right', frame.aspect)
    const bodies: Bodies = { left: l, right: r, main: side === 'left' ? l : r }

    const view = wrongView(spec, bodies, points)
    if (view) return bad(t, 'wrong-view', view, used.mean)
    const reading = spec.measure(bodies)
    if (reading.posture) return bad(t, 'not-in-position', reading.posture, used.mean)

    const recovered = lost
    lost = false
    seen = true
    badSince = null
    const base = { status: 'tracking' as const, confidence: used.mean, event: recovered ? ('recovered' as const) : undefined }
    const issue = reading.issues[0]
    const p = reading.progress

    if (spec.kind === 'hold') {
      const inPosition = p >= FULL
      if (inPosition && holding) holdMs += Math.min(dt, MAX_HOLD_STEP_MS)
      holding = inPosition
      return emit({ ...base, phase: spec.phases[inPosition ? 2 : 0], feedback: issue ?? (inPosition ? 'Hold steady. Breathe.' : spec.start) })
    }

    if (!armed) {
      if (p > AT_START) {
        armedSince = null
        return emit({ ...base, phase: spec.phases[0], feedback: `Return to starting position. ${spec.start}` })
      }
      armedSince ??= t
      if (t - armedSince < ARM_MS) return emit({ ...base, phase: spec.phases[0], feedback: 'Hold the starting position…' })
      armed = true
      return emit({ ...base, phase: spec.phases[0], feedback: 'Ready when you are.' })
    }

    if (!cycle) {
      if (p >= LEFT_START) cycle = { start: t, max: p, full: p >= FULL }
      else return emit({ ...base, phase: spec.phases[0], feedback: issue ?? (state.status === 'tracking' ? state.feedback : 'Ready when you are.') })
    }
    cycle.max = Math.max(cycle.max, p)
    cycle.full ||= p >= FULL

    if (p <= AT_START) {
      const done = cycle
      cycle = null
      if (done.full && t - done.start >= spec.minRepMs) {
        reps++
        return emit({ ...base, phase: spec.phases[0], feedback: 'Repetition completed.', event: 'rep' })
      }
      if (!done.full && done.max >= ATTEMPT) {
        partials++
        return emit({ ...base, phase: spec.phases[0], feedback: `Movement incomplete. ${spec.partialHint}`, event: 'partial' })
      }
      return emit({ ...base, phase: spec.phases[0] })
    }
    const returning = p < cycle.max - 0.15
    const phase = returning ? spec.phases[3] : p >= FULL ? spec.phases[2] : spec.phases[1]
    return emit({ ...base, phase, feedback: issue ?? (cycle.full ? 'Good range. Return to the start.' : 'Keep going, in control.') })
  }

  return {
    update,
    pause() {
      paused = true
      abandon()
      return emit({ phase: 'Paused', status: 'paused', feedback: 'Paused.' })
    },
    resume() {
      paused = false
      lastT = null
      badSince = null
      lost = false
      smoother.reset()
      return emit({ phase: spec.phases[0], status: 'searching', feedback: 'Return to starting position.' })
    },
    get state() { return state },
  }
}

export type Tracker = ReturnType<typeof createTracker>
