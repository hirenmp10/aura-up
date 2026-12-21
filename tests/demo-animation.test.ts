import { describe, expect, it } from 'vitest'
import { BODY, jointAngle, middleJoint, paramsAt, pushupPose } from '../scripts/demo-animation/kinematics.mjs'
import { checkCaptions, checkExercise, EXERCISES } from '../scripts/demo-animation/exercises.mjs'

describe('demonstration prototypes: geometry', () => {
  it.each(Object.keys(EXERCISES))('%s passes every automated pose check', (id) => {
    const result = checkExercise(id)
    expect(result.problems).toEqual([])
  })

  it('never places a joint when a limb cannot reach', () => {
    expect(middleJoint({ x: 0, y: 0 }, { x: 2, y: 0 }, 0.5, 0.5, 1)).toBeNull()
    const knee = middleJoint({ x: 0, y: 0 }, { x: 0.6, y: 0 }, 0.45, 0.43, 1)
    expect(knee).not.toBeNull()
    expect(Math.hypot(knee.x, knee.y)).toBeCloseTo(0.45, 6)
  })

  it('measures straight and right angles', () => {
    expect(jointAngle({ x: -1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(180)
    expect(jointAngle({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 })).toBeCloseTo(90)
  })

  it('loops keyframes and keeps the label of the nearer frame', () => {
    const k = [{ at: 0, v: 0, label: 'a' }, { at: 1, v: 10, label: 'b' }, { at: 2, v: 0, label: 'a' }]
    expect(paramsAt(k, 0).v).toBe(0)
    expect(paramsAt(k, 1).v).toBeCloseTo(10)
    expect(paramsAt(k, 0.9).label).toBe('b')
    expect(paramsAt(k, 2.5).v).toBeCloseTo(paramsAt(k, 0.5).v)
  })

  it('keeps the push-up elbow above the floor at the bottom', () => {
    const bottom = EXERCISES.pushup.keyframes.find((k: { label: string }) => /lower/i.test(k.label)) ?? EXERCISES.pushup.keyframes[2]
    const p = pushupPose(bottom)
    expect(p.elbow.y).toBeGreaterThan(0)
    expect(BODY.upperArm + BODY.forearm).toBeGreaterThan(0.5)
  })
})

describe('demonstration prototypes: captions match the drawing', () => {
  it.each(Object.keys(EXERCISES))('%s shows what each caption says', (id) => {
    expect(checkCaptions(id)).toEqual([])
  })

  it('catches a caption the pose does not show', () => {
    const squat = EXERCISES['bw-squat']
    // A half squat still captioned "Thighs about level".
    const shallow = { ...squat, keyframes: squat.keyframes.map((k: { label: string }) => (/Thighs about level/.test(k.label) ? { ...k, thigh: 40, shin: 20 } : k)) }
    expect(checkCaptions('bw-squat', { 'bw-squat': shallow }).join()).toMatch(/Thighs about level.*not thighs within 15° of level/)
    // A caption nobody has defined.
    const unknown = { ...squat, keyframes: [{ ...squat.keyframes[0], label: 'Look majestic' }] }
    expect(checkCaptions('bw-squat', { 'bw-squat': unknown })).toEqual(['0 s: “Look majestic” has no caption rule'])
  })
})
