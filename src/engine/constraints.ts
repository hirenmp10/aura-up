import { readModes, type TrainingModes } from './modes'
import type { LibraryExercise } from '../data/exercises'
import { EQUIPMENT_OPTIONS } from '../data/profileDefaults'
import type { Experience, Intensity, Profile, WorkoutLog } from '../types'
import { addDays } from '../lib/date'
import { readLimitations } from './limitations'
import { AREA_LABELS, type Area, type CheckIn, type ExercisePrefs } from './types'

/** Areas a note says are (or may be) a problem. Explicit negations are left out. */
export function areasFromText(text: string): Area[] {
  const r = readLimitations(text)
  return [...r.areas, ...r.ambiguous]
}

/** Areas to protect: the user's selections, plus anything in their note they haven't ruled out. */
export function protectedAreas(profile: Partial<Profile>): Area[] {
  const ok = new Set(profile.okAreas ?? [])
  const fromNote = areasFromText(typeof profile.limitations === 'string' ? profile.limitations : '').filter((a) => !ok.has(a))
  return [...new Set([...((profile.avoidAreas ?? []) as Area[]), ...fromNote])]
}

/** Areas reported as painful recently: check-ins (3 days) and workout feedback (14 days). */
export function recentPainAreas(checkIns: CheckIn[], workouts: WorkoutLog[], today: string): Area[] {
  const fromCheckIns = checkIns.filter((c) => c.date >= addDays(today, -2) && c.date <= today).flatMap((c) => c.painAreas)
  const fromFeedback = workouts
    .filter((w) => !w.demo && w.date >= addDays(today, -13) && w.date <= today && w.feedback?.discomfort)
    .flatMap((w) => areasFromText(w.feedback!.discomfortNotes))
  return [...new Set([...fromCheckIns, ...fromFeedback])]
}

export interface Constraints {
  training?: TrainingModes
  venue?: Profile['location']
  equipment: Set<string>
  areas: Set<Area>
  level: Experience
  intensity: Intensity
  noImpact: boolean
  maxDays: number
  avoided: Set<string>
  favorites: Set<string>
  /** plain-language reasons for anything held back */
  notes: string[]
}

/** Training-modes kit that is not tube-specific. */
export const CALISTHENICS_GEAR = ['mat', 'parallel', 'station', 'rings', 'parallettes', 'assistance']

const LEVELS: Experience[] = ['beginner', 'intermediate', 'advanced']
const oneOf = <T,>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback)

/** Turns a (possibly incomplete or invalid) profile into safe limits. Unknown means conservative. */
export function buildConstraints(profile: Partial<Profile>, prefs: ExercisePrefs = { favorites: [], avoided: [] }, painAreas: Area[] = []): Constraints {
  const notes: string[] = []
  let level = oneOf(profile.experience, LEVELS, 'beginner')
  let intensity = oneOf(profile.intensity, ['light', 'moderate', 'hard'] as const, 'light')
  let noImpact = false
  let maxDays = level === 'beginner' ? 4 : 6

  const equipment = new Set(Array.isArray(profile.availableEquipment) ? profile.availableEquipment : [])
  const training = readModes(profile.training)
  if (training) {
    // Only the dedicated kit selector may grant tube capabilities.
    for (const key of equipment) if (!EQUIPMENT_OPTIONS.some(([id]) => key === id)) equipment.delete(key)
    if (training.modes.includes('tube') && training.selected) {
      equipment.add('tube-' + training.selected)
      for (const key of training.gear) equipment.add(key)
      if (equipment.has('handles') || equipment.has('grips')) equipment.add('grip')
      if (equipment.has('fixed') || equipment.has('door')) equipment.add('anchor')
    }
    if (!training.modes.some(x => x === 'home' || x === 'gym')) {
      for (const key of ['machines','barbell','dumbbells','cables','cardio','bands']) equipment.delete(key)
    }
    // Bodyweight kit chosen in Training modes (bars, rings, a dip station) counts for calisthenics on any day.
    if (training.modes.includes('calisthenics')) for (const key of CALISTHENICS_GEAR) if (training.gear.includes(key)) equipment.add(key)
    if (training.modes.includes('tube') && profile.goal === 'bodyweight') notes.push('Your bodyweight-only goal excludes tubes. Change your goal to include resisted work.')
    if (training.modes.includes('tube')) notes.push('Single tube only. Check fittings and rated stretch. Use built-in grips or compatible handles. Warm-up and cooldown are optional and unresisted.')
  }
  if (profile.location === 'home') {
    if (training) {
      equipment.delete('cardio')
      equipment.delete('barbell')
    }
    equipment.delete('machines')
    equipment.delete('cables')
  }
  if (profile.goal === 'bodyweight') {
    for (const e of [...equipment]) if (e !== 'pullup_bar' && !CALISTHENICS_GEAR.includes(e)) equipment.delete(e)
  }

  const age = Number(profile.age)
  if (!Number.isFinite(age) || age < 13 || age > 120) {
    level = 'beginner'
    intensity = 'light'
    maxDays = 3
    notes.push('Your age is missing or invalid, so the plan is kept gentle.')
  } else if (age < 18) {
    if (level === 'advanced') level = 'intermediate'
    if (intensity === 'hard') intensity = 'moderate'
    maxDays = Math.min(maxDays, 4)
    notes.push('Under 18: moderate effort and no maximal lifting. Train with a qualified adult supervising.')
  } else if (age >= 65) {
    if (intensity === 'hard') intensity = 'moderate'
    noImpact = true
    maxDays = Math.min(maxDays, 4)
    notes.push('65+: no high-impact moves and effort capped at moderate.')
  }

  const text = typeof profile.limitations === 'string' ? profile.limitations.trim() : ''
  const reading = readLimitations(text)
  const areas = new Set<Area>([...protectedAreas(profile), ...painAreas])
  // An explicit answer always beats what the note appears to say.
  if ((profile.noImpact ?? reading.noImpact) || areas.has('knee') || areas.has('ankle')) noImpact = true
  const understood = reading.areas.length || reading.cleared.length || reading.ambiguous.length || reading.noImpact || reading.medical
  if (profile.medicalCondition ?? reading.medical) {
    level = 'beginner'
    intensity = 'light'
    noImpact = true
    maxDays = Math.min(maxDays, 3)
    notes.push('You mentioned a health condition. Please get clearance from a doctor before training; the plan is kept light.')
  } else if (text && !understood && profile.avoidAreas === undefined && !/^(no|none|nil|n\/?a)\b/i.test(text)) {
    if (intensity === 'hard') intensity = 'moderate'
    notes.push('I couldn’t interpret your limitation note, so effort is capped. Select affected body areas in Profile.')
  }
  if (areas.size) notes.push(`Avoiding exercises that load: ${[...areas].map((a) => a.replace('_', ' ')).join(', ')}.`)

  return { training, venue: profile.location, equipment, areas, level, intensity, noImpact, maxDays, avoided: new Set(prefs.avoided), favorites: new Set(prefs.favorites), notes }
}

const EQUIPMENT_LABELS = new Map<string, string>(EQUIPMENT_OPTIONS)

/** Every known reason this exercise conflicts with the current limits, in plain words. */
export function restrictionReasons(e: LibraryExercise, c: Constraints): string[] {
  const out: string[] = []
  const modes = c.training?.modes
  if (e.equipment === 'resistance tube' && !modes?.includes('tube')) out.push('Select Resistance Tube and confirm your kit first.')
  if (modes?.length === 1 && modes[0] === 'tube' && e.equipment !== 'resistance tube') out.push('Tube-only session.')
  if (modes && !modes.some(x => x === 'home' || x === 'gym') && e.equipment !== 'resistance tube' && (e.equipment !== 'bodyweight' || e.pattern === 'conditioning')) out.push('Outside your selected disciplines.')
  const loaded = e.stresses.filter((a) => c.areas.has(a))
  if (loaded.length) out.push(`Loads your ${loaded.map((a) => AREA_LABELS[a].toLowerCase()).join(' and ')}, which you’re protecting.`)
  if (c.noImpact && e.impact) out.push('High impact, which is switched off for you.')
  const missing = e.needs.filter((n) => !c.equipment.has(n))
  if (missing.length) out.push(`Needs equipment that isn’t available to you: ${missing.map((n) => (EQUIPMENT_LABELS.get(n) ?? n).toLowerCase()).join(', ')}.`)
  if (LEVELS.indexOf(e.level) > LEVELS.indexOf(c.level)) out.push(`Marked ${e.level}, above your current ${c.level} setting.`)
  const avoidedVariant = e.equipment === 'resistance tube' && [...c.avoided].some(id =>
    id.replace(/-\d+$/, '') === e.id.replace(/-\d+$/, ''))
  if (avoidedVariant || c.avoided.has(e.id)) out.push('You asked not to have it suggested.')
  return out
}

/** Whether the app may suggest it. An unassessed or removed custom exercise never qualifies. */
export const isAllowed = (e: LibraryExercise, c: Constraints) =>
  (!e.custom || (e.custom.assessed && !e.custom.archived)) && !restrictionReasons(e, c).length
