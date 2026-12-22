import { FOOD_DB, foodById } from '../data/foodDb'
import { TEMPLATES } from '../data/mealTemplates'
import { KITCHEN } from './kitchen'

// Fit an empirical co-occurrence model from bundled recipes. Each distinct basket
// votes once. No user history is used. Unseen pairs have no preference.
export function trainPairings(rows: string[][]) {
  const baskets = new Set(rows.map(row => [...new Set(row.flatMap(x =>
    x === 'onion-tomato' ? ['onion','tomato'] : [x]))].sort().join('|')).filter(k => k.includes('|')))
  const counts = new Map<string,number>()
  const add = (k: string) => counts.set(k, (counts.get(k) ?? 0) + 1)
  for (const key of baskets) {
    const ids = key.split('|')
    for (const a of ids) {
      add(a)
      for (const b of ids) if (a !== b) add(a+'|'+b)
    }
  }
  return {
    samples: baskets.size,
    best(ids: string[]) {
      let best: string[] = [], max = 0
      for (const a of ids) for (const b of ids) {
        const score = (counts.get(a+'|'+b) ?? 0) / Math.sqrt(((counts.get(a) ?? 0)+1)*((counts.get(b) ?? 0)+1))
        if (score > max) { best = [a,b]; max = score }
      }
      return best
    },
  }
}
export const pairings = trainPairings([
  ...FOOD_DB.map(f => Object.keys(f.recipe)),
  ...[...TEMPLATES,...KITCHEN].map(t => t.items.flatMap(i => Object.keys(foodById(i.foodId)?.recipe ?? {}))),
])
