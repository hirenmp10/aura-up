import type { Profile } from '../types'
import { fromKey } from '../lib/date'

export const modes = ['home', 'gym', 'calisthenics', 'tube'] as const
export type Mode = typeof modes[number]
export const labels: Record<Mode, string> = { home: 'Home', gym: 'Gym', calisthenics: 'Calisthenics', tube: 'Resistance Tube' }
export const ratings = [10, 15, 20, 25, 30]
export const gear = {
  grips: 'Factory grips', handles: 'Handles', straps: 'Ankle straps', door: 'Rated door anchor', fixed: 'Rated fixed anchor',
  stackable: 'Rated stackable system', mat: 'Mat', parallel: 'Parallel bars', station: 'Dip station',
  rings: 'Rings', parallettes: 'Parallettes', assistance: 'Assistance bands',
}
export interface TrainingModes {
  modes: Mode[]
  ratings: number[]
  selected?: number
  gear: string[]
  gymDays: number[]
  weekendSplit?: boolean
}

export const presets: Record<string, Mode[]> = {
  'Hybrid Strength': ['gym', 'calisthenics'],
  'Home Beast': ['home', 'calisthenics', 'tube'],
  'Body Control': ['calisthenics'],
  'Tube Power': ['tube'],
  'Complete Hybrid': [...modes],
}

/** Only known values reach the engine or Coach, including after restoring an older backup. */
export function readModes(raw?: Partial<TrainingModes>): TrainingModes | undefined {
  const select = <T,>(values: readonly T[], list?: T[]) => values.filter(v => Array.isArray(list) && list.includes(v))
  const chosen = select(modes, raw?.modes)
  if (!chosen.length) return
  const owned = select(ratings, raw?.ratings)
  return {
    modes: chosen, ratings: owned, selected: owned.find(lb => lb === raw?.selected) ?? owned[0],
    ...(raw?.weekendSplit === true && chosen.length === 4 && {weekendSplit:true}),
    gear: select(Object.keys(gear), raw?.gear), gymDays: select([0,1,2,3,4,5,6], raw?.gymDays),
  }
}

export function venue(p: Partial<Profile>, date?: string) {
  const m = readModes(p.training)
  if (!m || !m.modes.some(x => x === 'home' || x === 'gym')) return p.location
  if (!m.modes.includes('gym')) return 'home'
  if (!m.modes.includes('home')) return 'gym'
  return date && m.gymDays.includes((fromKey(date).getDay()+6)%7) ? 'gym' : 'home'
}
