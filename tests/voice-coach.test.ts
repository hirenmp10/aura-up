import { describe, expect, it } from 'vitest'
import { TRAINING_LIBRARY, exerciseById } from '../src/data/exercises'
import { CUE_EVERY, FIRST_CUE, coachLines, cueAt } from '../src/engine/voiceCoach'

describe('voice coach', () => {
  it('talks you into position, through the movement, then through the form cues and the common mistake', () => {
    const lines = coachLines(exerciseById('pushup'))
    expect(lines.setup).toBe('Starting position: high plank with arms straight.')
    expect(lines.go).toMatch(/^Lower the whole body as one line/)
    expect(lines.cues).toContain('Keep a straight line from head to heels.')
    expect(lines.cues.at(-1)).toBe('Avoid letting the hips sag.')
  })

  it('has something to say for every exercise in the library', () => {
    for (const ex of TRAINING_LIBRARY) {
      const l = coachLines(ex)
      expect(l.setup, ex.id).not.toBe('')
      expect(l.cues.length, ex.id).toBeGreaterThan(0)
    }
  })

  it('spaces cues out and repeats them, without talking over the final countdown', () => {
    const lines = { setup: 's', go: 'g', cues: ['a.', 'b.'] }
    expect(cueAt(FIRST_CUE - 1, 40, lines)).toBeNull()
    expect(cueAt(FIRST_CUE, 40, lines)).toBe('a.')
    expect(cueAt(FIRST_CUE + 1, 40, lines)).toBeNull()
    expect(cueAt(FIRST_CUE + CUE_EVERY, null, lines)).toBe('b.')
    expect(cueAt(FIRST_CUE + 2 * CUE_EVERY, null, lines)).toBe('a.')
    expect(cueAt(20, 40, lines)).toBe('Halfway. Keep it up.')
    expect(cueAt(FIRST_CUE + 3 * CUE_EVERY, 34, lines)).toBeNull() // 32 s into a 34 s hold: the beeps are next
    const said = Array.from({ length: 31 }, (_, s) => cueAt(s, 30, lines)).filter(Boolean)
    expect(said.length).toBeGreaterThanOrEqual(2)
  })
})
