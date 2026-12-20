/** Sprint 05 tubes: like-for-like history, cautious progression with owned tubes only, never stacking, colour labels. */
import { describe, expect, it } from 'vitest'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { exerciseById } from '../src/data/exercises'
import { buildConstraints, isAllowed } from '../src/engine/constraints'
import { readModes } from '../src/engine/modes'
import { byRating, parseTubeId, TUBE_COLOURS, tubeHistory, tubeSuggestion } from '../src/engine/tubes'
import type { WorkoutLog } from '../src/types'

const log = (date: string, id: string, reps: number[], feeling?: 'Too difficult', demo = false): WorkoutLog => ({
  id: date + id, date, name: 'Tubes', durationMin: 20, ...(demo && { demo }),
  exercises: [{ exerciseId: id, sets: reps.map((r) => ({ weight: 0, reps: r, done: true })) }],
  ...(feeling && { practice: { [id]: { feeling } } }),
})

describe('tube history', () => {
  it('parses ids with hyphenated movement keys', () => {
    expect(parseTubeId('tube-standing-row-20')).toEqual({ key: 'standing-row', lb: 20 })
    expect(parseTubeId('pushup')).toBeNull()
  })

  it('groups by movement across ratings and ignores sample data', () => {
    const h = tubeHistory([log('2026-03-02', 'tube-row-15', [12, 12]), log('2026-03-05', 'tube-row-20', [10]), log('2026-03-06', 'tube-row-25', [20], undefined, true)])
    expect(h).toHaveLength(1)
    expect(h[0]).toMatchObject({ key: 'row', name: 'Bent Row' })
    expect(byRating(h[0])).toEqual([{ lb: 15, sessions: 1, bestReps: 12, last: '2026-03-02' }, { lb: 20, sessions: 1, bestReps: 10, last: '2026-03-05' }])
  })

  it('never records a kilogram load for tube sets', () => {
    expect(exerciseById('tube-row-15').equipment).toBe('resistance tube')
    const h = tubeHistory([log('2026-03-02', 'tube-row-15', [12])])
    expect(JSON.stringify(h)).not.toMatch(/kg|weight/i)
  })
})

describe('tube progression', () => {
  const at = (lb: number, reps: number, date: string, feeling?: 'Too difficult') => log(date, `tube-row-${lb}`, [reps], feeling)
  it('suggests the next owned tube only after two top-range sessions on the same tube', () => {
    const [m] = tubeHistory([at(15, 15, '2026-03-02'), at(15, 16, '2026-03-05')])
    expect(tubeSuggestion(m, [10, 15, 25])).toMatch(/try the 25 lb tube/)
    const [one] = tubeHistory([at(15, 16, '2026-03-05')])
    expect(tubeSuggestion(one, [10, 15, 25])).toMatch(/Repeat it once more/)
  })

  it('never suggests stacking, even at the heaviest tube', () => {
    const [m] = tubeHistory([at(30, 15, '2026-03-02'), at(30, 15, '2026-03-05')])
    const text = tubeSuggestion(m, [10, 30])
    expect(text).toMatch(/don’t stack/)
    expect(text).not.toMatch(/\b(add|combine) (a |another )?tube/i)
  })

  it('backs off after a hard session, to a lighter owned tube if there is one', () => {
    const [m] = tubeHistory([at(20, 15, '2026-03-02'), at(20, 8, '2026-03-05', 'Too difficult')])
    expect(tubeSuggestion(m, [10, 20])).toMatch(/Try the 10 lb tube/)
    expect(tubeSuggestion(m, [20])).toMatch(/Keep the 20 lb tube/)
  })
})

describe('tube kit', () => {
  it('keeps colours only for owned tubes and known colours', () => {
    const kit = readModes({ modes: ['tube'], ratings: [10, 15], gear: [], gymDays: [], colours: { 10: 'Yellow', 15: 'Chartreuse', 30: 'Red' } as never })
    expect(kit?.colours).toEqual({ 10: 'Yellow' })
    expect(TUBE_COLOURS).toContain('Yellow')
  })

  it('never assumes a door anchor: anchored moves need a saved rated anchor', () => {
    const profile = { ...DEFAULT_PROFILE, training: { modes: ['tube' as const], ratings: [15], selected: 15, gear: ['handles'], gymDays: [] } }
    const without = buildConstraints(profile)
    const withDoor = buildConstraints({ ...profile, training: { ...profile.training, gear: ['handles', 'door'] } })
    expect(isAllowed(exerciseById('tube-standing-row-15'), without)).toBe(false)
    expect(isAllowed(exerciseById('tube-standing-row-15'), withDoor)).toBe(true)
  })
})
