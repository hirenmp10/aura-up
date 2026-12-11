import type { Constraints } from './constraints'
import { generateSession, type TrainingInput } from './generator'
import { makeEasier, makeSafe } from './modify'
import { AREA_LABELS, type CheckIn, type PlannedSession } from './types'

export type Suggestion = 'normal' | 'reduced' | 'light' | 'rest'

export const SUGGESTION_LABELS: Record<Suggestion, string> = {
  normal: 'Normal training', reduced: 'Reduced intensity', light: 'Light activity', rest: 'Rest today',
}

export interface Readiness { score: number; suggestion: Suggestion; reasons: string[]; care?: string }

const ORDER: Suggestion[] = ['normal', 'reduced', 'light', 'rest']
const atMost = (a: Suggestion, b: Suggestion) => ORDER[Math.max(ORDER.indexOf(a), ORDER.indexOf(b))]
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo))

/** A weighted average of self-reported answers. Not a medical or physiological measurement. */
export function readiness(c: CheckIn): Readiness {
  const rating = (v: number) => (clamp(v, 1, 5) - 1) / 4
  const hours = clamp(c.sleepHours, 0, 14)
  const sleep = hours >= 7 ? 1 : hours >= 6 ? 0.7 : hours >= 5 ? 0.45 : 0.15
  const parts: [weight: number, value: number, concern: string][] = [
    [25, sleep, `Short sleep (${hours} h)`],
    [15, rating(c.sleepQuality), 'Poor sleep quality'],
    [25, rating(c.energy), 'Low energy'],
    [15, 1 - rating(c.soreness), 'Sore muscles'],
    [10, 1 - rating(c.stress), 'High stress'],
    [10, rating(c.motivation), 'Low motivation'],
  ]
  const score = Math.round(parts.reduce((a, [w, v]) => a + w * v, 0))
  const reasons = parts.filter(([, v]) => v <= 0.45).map(([, , text]) => text)
  let suggestion: Suggestion = score >= 70 ? 'normal' : score >= 50 ? 'reduced' : score >= 30 ? 'light' : 'rest'
  if (hours < 4) suggestion = atMost(suggestion, 'light')
  if (c.soreness >= 5) suggestion = atMost(suggestion, 'reduced')

  let care: string | undefined
  if (c.painAreas.length) {
    suggestion = atMost(suggestion, 'reduced')
    reasons.push(`Pain reported: ${c.painAreas.map((a) => AREA_LABELS[a].toLowerCase()).join(', ')}. Exercises loading it are left out.`)
    care = 'If pain is severe, follows an injury, or lasts more than a few days, see a doctor or physiotherapist.'
  }
  if (c.redFlag) {
    suggestion = 'rest'
    reasons.unshift('You reported symptoms that need attention.')
    care = 'Do not exercise. Contact a doctor. For chest pain, fainting or trouble breathing, call your local emergency number now.'
  }
  if (!reasons.length) reasons.push('Your answers show no particular concerns.')
  return { score, suggestion, reasons, care }
}

/** Today's session after applying readiness. null means rest. */
export function applyReadiness(session: PlannedSession, r: Readiness, input: TrainingInput, c: Constraints): PlannedSession | null {
  if (r.suggestion === 'rest') return null
  if (r.suggestion === 'light') {
    const light = generateSession(input, { id: session.id, focus: 'mobility', minutes: Math.min(20, session.minutes), constraints: { ...c, intensity: 'light' } })
    return { ...light, title: 'Light Activity' }
  }
  const safe = makeSafe(session, input, c)
  return r.suggestion === 'reduced' ? makeEasier(safe) : safe
}
