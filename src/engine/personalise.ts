/**
 * Fits a ready-made workout (body focus, 30-day programme) to the person: their age and sex, height and weight,
 * experience, chosen effort, protected body areas, and how their last workouts of the same kind felt.
 *
 * What is measured data and what is the app's own rule is kept apart, and every change says which it is:
 * - Age and sex: the published median strength curve (Dodds et al. 2014, see data/strengthNorms). From 30 on,
 *   amounts follow the median for your age and sex relative to its peak. Under 30 nothing is scaled.
 * - Height and weight: body mass index by the WHO categories. From 30 (obesity), jumping moves are swapped for
 *   low-impact ones to spare the joints; the swap itself is the app's rule.
 * - Effort, ratings, longer rests and the limit on changes: the app's rules, stated as such.
 * None of this is a fitness test of you: averages describe groups, so your ratings after each workout correct it.
 */
import { exerciseById, type LibraryExercise } from '../data/exercises'
import { GRIP_P50, GRIP_SOURCE } from '../data/strengthNorms'
import type { Profile, WorkoutLog } from '../types'
import { buildConstraints } from './constraints'

export interface PlanItem { exerciseId: string; amount: number; sets: number }
export interface Reason { text: string; basis: 'research' | 'standard' | 'rule' | 'you' }
export interface Fit {
  /** multiplier for reps and seconds */
  factor: number
  /** seconds added to the plan's rest */
  restSec: number
  noImpact: boolean
  areas: string[]
  reasons: Reason[]
}
export interface Change { from: string; to: string | null }

const MIN_FACTOR = 0.5
const MAX_FACTOR = 1.2

/** Median strength at this age relative to the peak for the sex, from the published centiles; 1 under 30. */
export function ageStrength(age: number, sex: Profile['sex']): number {
  if (!Number.isFinite(age) || age < 30) return 1
  const one = (s: 'male' | 'female') => {
    const rows = GRIP_P50[s]
    const peak = Math.max(...rows.map(([, kg]) => kg))
    const a = Math.min(age, rows.at(-1)![0])
    const i = rows.findIndex(([x]) => x >= a)
    const [x1, y1] = rows[i]
    const [x0, y0] = rows[Math.max(0, i - 1)]
    const kg = x1 === x0 ? y1 : y0 + ((y1 - y0) * (a - x0)) / (x1 - x0)
    return kg / peak
  }
  return sex === 'male' || sex === 'female' ? one(sex) : (one('male') + one('female')) / 2
}

export const bmiOf = (p: Pick<Profile, 'heightCm' | 'weightKg'>) => {
  const m = p.heightCm / 100
  return m > 0 && p.weightKg > 0 ? p.weightKg / (m * m) : NaN
}

/** Low-impact stand-ins for jumping moves, same body area. */
const GENTLER: Record<string, string> = {
  'jumping-jack': 'step-jack', 'plank-jack': 'step-jack', 'squat-jump': 'bw-squat', burpee: 'bw-squat', skater: 'reverse-lunge',
  'high-knees': 'march', 'butt-kicks': 'march', run: 'march', climber: 'shadow-box',
}

const loads = (e: LibraryExercise, areas: Set<string>) => e.stresses.some((a) => areas.has(a))

/** `history` is the person's saved workouts; `planPrefix` picks out earlier ones of this kind (e.g. "focus:abs"). */
export function fitFor(profile: Profile, history: WorkoutLog[], planPrefix: string): Fit {
  const reasons: Reason[] = []
  const c = buildConstraints(profile)
  let factor = 1
  let restSec = 0

  const age = Number(profile.age)
  const strength = ageStrength(age, profile.sex)
  if (strength < 0.995) {
    factor *= strength
    const who = profile.sex === 'male' ? 'men' : profile.sex === 'female' ? 'women' : 'adults'
    reasons.push({ basis: 'research', text: `App rule for reps and holds at ${Math.round(strength * 100)}%: using median grip strength for ${who} aged ${Math.round(age)} compared with its peak (${GRIP_SOURCE}).` })
  }
  if (age >= 50) {
    restSec += age >= 65 ? 10 : 5
    reasons.push({ basis: 'rule', text: `${age >= 65 ? 10 : 5} s more rest between sets at ${Math.round(age)}.` })
  }

  const bmi = bmiOf(profile)
  const heavy = bmi >= 30
  const noImpact = c.noImpact || heavy
  if (heavy) reasons.push({ basis: 'standard', text: `BMI ${bmi.toFixed(1)} (WHO: 30 or more is obesity), and the app chooses lower impact as a precaution. BMI alone cannot measure fitness.` })
  else if (c.noImpact) reasons.push({ basis: 'you', text: age >= 65 ? 'Low-impact moves only from 65.' : 'Low-impact moves only, as set in your profile.' })
  if (c.areas.size) reasons.push({ basis: 'you', text: `Moves that load your ${[...c.areas].map((a) => a.replace('_', ' ')).join(', ')} are swapped or left out.` })

  const effort = { light: 0.85, moderate: 1, hard: 1.1 }[c.intensity]
  if (effort !== 1) {
    factor *= effort
    reasons.push({ basis: 'you', text: `${c.intensity === 'light' ? 'Light' : 'Hard'} effort${c.intensity !== profile.intensity ? ' (capped for safety)' : ', as you chose'}: ${effort > 1 ? '+' : ''}${Math.round((effort - 1) * 100)}%.` })
  }
  if (c.intensity === 'light') restSec += 5

  // The last three rated workouts of the same kind.
  const rated = history.filter((w) => !w.demo && w.feedback && w.planId?.startsWith(planPrefix)).sort((a, b) => a.date.localeCompare(b.date)).slice(-3)
  if (rated.length) {
    const avg = rated.reduce((s, w) => s + w.feedback!.difficulty, 0) / rated.length
    const sore = rated.some((w) => w.feedback!.discomfort)
    if (sore) { factor *= 0.85; reasons.push({ basis: 'you', text: 'You reported discomfort last time: 15% easier.' }) }
    else if (avg >= 4) { factor *= 0.9; reasons.push({ basis: 'you', text: `Your last ${rated.length > 1 ? `${rated.length} of these` : 'one'} felt hard (${avg.toFixed(1)}/5): 10% easier.` }) }
    else if (avg <= 2) { factor *= 1.1; reasons.push({ basis: 'you', text: `Your last ${rated.length > 1 ? `${rated.length} of these` : 'one'} felt easy (${avg.toFixed(1)}/5): 10% more.` }) }
  }

  const clamped = Math.min(MAX_FACTOR, Math.max(MIN_FACTOR, factor))
  if (clamped !== factor) reasons.push({ basis: 'rule', text: `Changes are kept between ${MIN_FACTOR * 100}% and ${MAX_FACTOR * 100}% of the plan.` })

  return { factor: Math.round(clamped * 100) / 100, restSec, noImpact, areas: [...c.areas], reasons }
}

/** The exercise to do instead (itself when it is fine), or null when nothing safe can stand in. */
export function swapFor(id: string, fit: Pick<Fit, 'noImpact' | 'areas'>): string | null {
  const areas = new Set(fit.areas)
  const unsafe = (e: LibraryExercise) => (fit.noImpact && !!e.impact) || loads(e, areas)
  const e = exerciseById(id)
  if (!e || !unsafe(e)) return id
  const options = [GENTLER[id], ...(e.alternativeIds ?? [])].filter((x): x is string => !!x).map(exerciseById)
    .filter((x) => x && x.equipment === 'bodyweight' && !x.needs.length && !unsafe(x))
  return options[0]?.id ?? null
}

const STEP: Record<LibraryExercise['measure'], number> = { reps: 1, sec: 5, min: 0.5 }

/** Converts an amount between rep and timed exercises: about 3 s a rep. */
function convert(amount: number, from: LibraryExercise['measure'], to: LibraryExercise['measure']) {
  const sec = from === 'reps' ? amount * 3 : from === 'sec' ? amount : amount * 60
  return to === 'reps' ? sec / 3 : to === 'sec' ? sec : sec / 60
}

/** The plan with the fit applied, and what was swapped. Exercises with no safe swap are left out. */
export function applyFit(items: PlanItem[], fit: Fit): { items: PlanItem[]; changes: Change[] } {
  const out: PlanItem[] = []
  const changes: Change[] = []
  for (const it of items) {
    const swapped = swapFor(it.exerciseId, fit)
    if (swapped !== it.exerciseId && !changes.some((c) => c.from === it.exerciseId)) changes.push({ from: it.exerciseId, to: swapped })
    if (!swapped) continue
    const from = exerciseById(it.exerciseId).measure
    const to = exerciseById(swapped).measure
    const step = STEP[to]
    const raw = convert(it.amount, from, to) * fit.factor
    const min = to === 'reps' ? 3 : to === 'sec' ? 10 : 0.5
    out.push({ exerciseId: swapped, sets: it.sets, amount: Math.max(min, Math.round(raw / step) * step) })
  }
  // A swap can repeat an exercise already in the plan; keep the first.
  return { items: out.filter((x, i) => out.findIndex((y) => y.exerciseId === x.exerciseId) === i), changes }
}

/** The level a ready-made workout starts at: your experience, lowered where safety caps it (under 18, a health condition). */
export const startLevel = (profile: Profile | null | undefined): 'beginner' | 'intermediate' | 'advanced' =>
  profile ? buildConstraints(profile).level : 'beginner'
