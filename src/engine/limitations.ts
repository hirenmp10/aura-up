/**
 * Reads a free-text limitation note into suggestions the user can confirm.
 * Structured selections are authoritative; the note only adds caution until answered.
 */
import type { Area } from './types'

const AREA_WORDS: [Area, string][] = [
  ['knee', 'knees?|acl|meniscus'],
  ['lower_back', '(?:lower |low )?back|spine|disc|sciatica'],
  ['shoulder', 'shoulders?|rotator cuff'],
  ['wrist', 'wrists?|carpal'],
  ['elbow', 'elbows?'],
  ['ankle', 'ankles?|achilles|foot|feet'],
  ['hip', 'hips?|groin'],
  ['neck', 'neck|cervical'],
]
const ANY_AREA = AREA_WORDS.map(([, w]) => w).join('|')
const PROBLEM = '(?:problem|pain|issue|injur\\w*|trouble|concern|limitation|ache)s?'
const MEDICAL = /heart|cardiac|chest pain|blood pressure|hypertension|pregnan|surgery|dizz|faint|asthma|diabet|epilep|seizure/i
const IMPACT = /jump|impact|running/i
const UNSURE = /\b(used to|previous\w*|old|past|history|sometimes|occasional\w*|maybe|might|healed|recovered|not sure|was|were|had)\b/i

export interface Reading {
  /** mentioned as a current problem */
  areas: Area[]
  /** explicitly stated to be fine */
  cleared: Area[]
  /** unclear: ask the user */
  ambiguous: Area[]
  noImpact: boolean
  medical: boolean
}

/** "no knee problems", "no pain in my knee", "no knee or back issues", "knee is fine". */
function negated(clause: string, word: string) {
  const list = `(?:(?:left |right )?(?:${ANY_AREA})(?:\\s*(?:,|or|and|nor|/)\\s*))*`
  const side = '(?:(?:current|known|more|any|left|right)\\s+)*'
  const noProblemIn = new RegExp(`\\b(?:no|without(?: any)?|never had(?: any)?)\\s+(?:current |known )?${PROBLEM}\\s+(?:with|in)\\s+(?:my |the |either )?${side}${list}(?:${word})\\b`)
  const noAreaProblem = new RegExp(`\\b(?:no|without(?: any)?|never had(?: any)?)\\s+${side}${list}(?:${word})\\b(?:\\s*(?:or|and|nor|/)\\s*(?:left |right )?(?:${ANY_AREA}))*\\s*(?:${PROBLEM}\\b|$)`)
  const isFine = new RegExp(`\\b(?:${word})\\b\\s+(?:is|are|feels?)\\s+(?:completely |totally |now )?(?:fine|ok|okay|good|healthy|pain[- ]free)\\b`)
  return noProblemIn.test(clause) || noAreaProblem.test(clause) || isFine.test(clause)
}

export function readLimitations(text: string): Reading {
  const out: Reading = { areas: [], cleared: [], ambiguous: [], noImpact: false, medical: false }
  const clauses = text.toLowerCase().split(/[.;!?\n]|\bbut\b|\bhowever\b|\bthough\b|,(?=\s*(?:my|i|the|and my)\b)/)
  for (const clause of clauses.map((c) => c.trim()).filter(Boolean)) {
    for (const [area, word] of AREA_WORDS) {
      if (!new RegExp(`\\b(?:${word})\\b`).test(clause)) continue
      if (negated(clause, word)) out.cleared.push(area)
      // A leftover negation or a hedge means we can't tell what the person meant.
      else if (UNSURE.test(clause) || /\b(no|not|never)\b/.test(clause)) out.ambiguous.push(area)
      else out.areas.push(area)
    }
    const denies = /\b(no|not|never|without)\b[^,]*\b(condition|problem|disease|issue|history|pregnan\w*|asthma|diabet\w*|surgery)/.test(clause)
    if (MEDICAL.test(clause) && !denies) out.medical = true
    if (IMPACT.test(clause) && !/\b(can|fine|ok|okay|love|enjoy)\b|no (problem|issue)/.test(clause)) out.noImpact = true
  }
  const unique = (list: Area[]) => [...new Set(list)]
  out.areas = unique(out.areas)
  out.ambiguous = unique(out.ambiguous).filter((a) => !out.areas.includes(a))
  out.cleared = unique(out.cleared).filter((a) => !out.areas.includes(a) && !out.ambiguous.includes(a))
  return out
}
