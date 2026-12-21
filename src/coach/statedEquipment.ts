/**
 * Equipment the user named in their own message, read by fixed rules from their words alone.
 *
 * A proposal may use a resistance tube that is not saved in Profile only when the user stated
 * that exact rating here. A rating the language model supplies without the user saying it is
 * never treated as available. Exactly one stated tube counts: two ratings are never combined
 * (no stacking), and nothing here ever implies an anchor.
 */
export type Accessory = 'yes' | 'no' | 'unknown'

export interface StatedEquipment {
  tube?: { pounds: number; handles: Accessory }
}

const RATING = /\b(10|15|20|25|30)\s*(?:-\s*)?(?:lbs?|pounds?)\b/gi
const TUBE = /\b(?:resistance\s+)?(?:tubes?|bands?)\b/i
const NO_HANDLES = /\b(?:no|without|missing|lost|broken|forgot(?:\s+the)?)\s+(?:the\s+|my\s+|its\s+|any\s+)?(?:handles?|grips?)\b|\b(?:handles?|grips?)\s+(?:are\s+|is\s+)?(?:missing|broken|at home)\b/i
const HANDLES = /\b(?:handles?|grips?)\b/i

export function statedEquipment(message: string): StatedEquipment {
  const text = message.slice(0, 500)
  if (!TUBE.test(text)) return {}
  const ratings = [...new Set([...text.matchAll(RATING)].map((m) => Number(m[1])))]
  if (ratings.length !== 1) return {}
  const handles: Accessory = NO_HANDLES.test(text) ? 'no' : HANDLES.test(text) ? 'yes' : 'unknown'
  return { tube: { pounds: ratings[0], handles } }
}
