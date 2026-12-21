/**
 * Where each food's numbers come from, and how far to trust them.
 *
 * Every catalogue food starts as an unverified estimate. It becomes "source-matched" only when
 * src/data/nutritionReferences.json holds a reviewer's entry that cites a known source, names the
 * same preparation, and agrees with the app's per-100 g values within tolerance. "Reviewed" also
 * needs a named reviewer and date. Nothing here is inferred or fetched automatically.
 */
import references from '../data/nutritionReferences.json'
import type { FoodItem, Nutrients } from './types'

export type SourceId = 'ifct2017' | 'usda_fdc' | 'pack_label'

export interface Source {
  name: string
  publisher: string
  /** what one value describes */
  basis: string
  /** what a reviewer must still confirm before relying on it */
  check: string
}

/** Candidate sources. Their reuse terms are listed as still to confirm, not as known facts. */
export const SOURCES: Record<SourceId, Source> = {
  ifct2017: {
    name: 'Indian Food Composition Tables 2017 (IFCT 2017)',
    publisher: 'ICMR – National Institute of Nutrition, Hyderabad',
    basis: 'per 100 g edible portion, mostly raw ingredients',
    check: 'Confirm reuse terms with the publisher before copying values into the app. Few cooked dishes are covered.',
  },
  usda_fdc: {
    name: 'USDA FoodData Central (Foundation Foods, SR Legacy)',
    publisher: 'U.S. Department of Agriculture, Agricultural Research Service',
    basis: 'per 100 g',
    check: 'Confirm the data licence on the FoodData Central site. US varieties and recipes may differ from Indian ones.',
  },
  pack_label: {
    name: 'Nutrition label on the product pack',
    publisher: 'The product’s manufacturer',
    basis: 'per 100 g or per serving as printed',
    check: 'Only for one named packaged product; labels have legal rounding tolerances.',
  },
}

export type Status = 'unverified' | 'source_matched' | 'reviewed'
export type Confidence = 'low' | 'medium' | 'high'

export interface Provenance {
  status: Status
  confidence: Confidence
  source: SourceId | null
  /** the source's own id for the food, e.g. an IFCT code or FDC id */
  reference: string | null
  /** what the numbers assume about how the food is prepared */
  preparation: string
  /** the amount the stored values describe */
  serving: string
  reviewedBy?: string
  reviewedOn?: string
}

export interface Reference {
  foodId: string
  source: SourceId
  reference: string
  preparation: string
  per100: Nutrients
  /** who copied the values from the source, and when */
  enteredBy: string
  enteredOn: string
  /** set only after a second person checked the entry against the source */
  reviewedBy?: string
  reviewedOn?: string
}

export const REFERENCES = (references as unknown as { entries: Reference[] }).entries

/** How far the app's value may sit from the reference: ±max(absolute, relative × reference). */
export const TOLERANCE: Record<keyof Nutrients, [absolute: number, relative: number]> = {
  kcal: [10, 0.05], protein: [1, 0.1], carbs: [2, 0.1], fat: [1, 0.1], fibre: [1, 0.15],
}

/** Nutrients where the app and the reference disagree beyond tolerance. */
export function mismatches(app: Nutrients, ref: Nutrients): (keyof Nutrients)[] {
  return (Object.keys(TOLERANCE) as (keyof Nutrients)[]).filter((k) => {
    const a = app[k]
    const r = ref[k]
    if (r === undefined) return false
    if (a === undefined) return true
    const [abs, rel] = TOLERANCE[k]
    return Math.abs(a - r) > Math.max(abs, rel * r)
  })
}

function preparationOf(food: FoodItem) {
  if (food.state === 'raw') return 'Raw, edible portion'
  if (food.state === 'ready') return 'Ready to eat as bought'
  return food.estimate === 'recipe'
    ? 'Cooked to a typical home recipe; oil, water and ingredients vary a lot'
    : 'Cooked plainly, without added fat unless named'
}

export function provenanceOf(food: FoodItem): Provenance {
  const base: Provenance = {
    status: 'unverified',
    confidence: food.estimate === 'recipe' ? 'low' : 'medium',
    source: null, reference: null,
    preparation: preparationOf(food),
    serving: 'per 100 g',
  }
  const ref = REFERENCES.find((r) => r.foodId === food.id)
  if (!ref || !(ref.source in SOURCES) || !ref.reference || mismatches(food.per100, ref.per100).length) return base
  const reviewed = !!(ref.reviewedBy && ref.reviewedOn && ref.reviewedBy !== ref.enteredBy)
  return {
    ...base,
    status: reviewed ? 'reviewed' : 'source_matched',
    // A recipe dish stays low: the source describes one recipe, not what was eaten.
    confidence: food.estimate === 'recipe' ? 'low' : reviewed ? 'high' : 'medium',
    source: ref.source, reference: ref.reference, preparation: ref.preparation,
    ...(reviewed && { reviewedBy: ref.reviewedBy, reviewedOn: ref.reviewedOn }),
  }
}

/** A short line a person can read next to the numbers. */
export function provenanceLabel(p: Provenance) {
  if (p.status === 'unverified') return p.confidence === 'low' ? 'Unverified estimate, depends on recipe' : 'Unverified typical value'
  const source = SOURCES[p.source!].name
  return p.status === 'reviewed' ? `Checked against ${source}` : `Matches ${source}, not yet double-checked`
}

/** Numbers shown for an unverified food are approximate: "~" and no false precision. */
export function shownKcal(kcal: number, p: Pick<Provenance, 'status'> | null) {
  if (!p || p.status !== 'unverified') return `${Math.round(kcal)}`
  return `~${kcal >= 100 ? Math.round(kcal / 10) * 10 : Math.round(kcal / 5) * 5}`
}

/** A logged entry from the catalogue carries that food's provenance; the user's own entries carry none. */
export function entryProvenance(foodKey: string | undefined, lookup: (id: string) => FoodItem | undefined) {
  const food = foodKey ? lookup(foodKey) : undefined
  return food ? provenanceOf(food) : null
}
