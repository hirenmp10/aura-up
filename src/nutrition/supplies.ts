import type { Supply } from '../../cloudflare/coach/recipe'
import { FOOD_DB } from '../data/foodDb'
import { restrictionReason } from './foods'
import type { PlanContext } from './planner'
import { pantryFrom, splitList } from './photo'
import type { SeenItem } from '../services/vision'

export function photoEntry(item: SeenItem) {
  return [item.count ? item.count+'x' : '', item.name, item.grams ? item.grams+'g' : ''].filter(Boolean).join(' ')
}
export function inventory(text: string, ctx: Pick<PlanContext,'diet'|'prefs'|'custom'>) {
  const pantry: Supply[] = [], omitted: string[] = []
  for (const part of splitList(text)) {
    const weight = part.match(/\b(\d+(?:\.\d+)?)\s*(kg|grams?|g)\b/i)
    const rest = weight ? part.replace(weight[0],'').trim() : part
    const units = rest.match(/^(\d+)\s*(?:[x×]\s*|\s+)/i)
    const name = rest.slice(units?.[0].length ?? 0).trim()
    const ids = pantryFrom([name]).have
    const id = ids[0]
    const grams = weight ? Math.round(Number(weight[1])*(weight[2].toLowerCase()==='kg'?1000:1)) : undefined
    const count = units ? Number(units[1]) : undefined
    const food = FOOD_DB.find(f=>f.id===id) ?? FOOD_DB.find(f=>Object.keys(f.recipe).length===1 && Object.hasOwn(f.recipe,id))
    if (ids.length!==1 || !food || ctx.prefs.dislikes.includes(food.id) || restrictionReason(food.id,ctx.diet,ctx.prefs,ctx.custom)
      || (grams!==undefined && (grams<1 || grams>5000)) || (count!==undefined && (count<1 || count>100))
      || pantry.some(p=>p.id===id) || pantry.length>=12) {
      omitted.push(part)
      continue
    }
    pantry.push({id,grams,count})
  }
  return {pantry,omitted}
}
