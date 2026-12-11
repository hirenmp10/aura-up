/** Rule-based nutrition answers from the user's own log and plan. */
import type { CoachAction, CoachReply } from '../engine/coach'
import { sumFood } from '../lib/calc'
import { addDays } from '../lib/date'
import type { FoodEntry, WaterEntry } from '../types'
import { servingView, totals } from './foods'
import {
  cheaperOption, cookableWith, costOf, dailyBudget, generateDay, generateWeekMenus, ingredientsInText, portioned,
  replaceMeal, shoppingList, templatesFor, type PlanContext,
} from './planner'
import { weeklyNutrition } from './summary'
import type { DayMenu, Slot } from './types'

export interface NutritionState {
  today: string
  food: FoodEntry[]
  water: WaterEntry[]
  menus: DayMenu[]
  ctx: PlanContext
  showCalories: boolean
}

export const NUTRITION_QUESTIONS = [
  'What have I eaten today?', 'How much protein have I consumed?', 'Suggest an affordable meal', 'Suggest a vegetarian alternative',
  'What can I cook with rice, dal and curd?', 'Show my weekly nutrition summary', 'Replace my lunch', 'Generate my shopping list',
]

type Intent = 'eaten' | 'protein' | 'week' | 'shopping' | 'cook' | 'replace-meal' | 'vegetarian' | 'affordable'

export function nutritionIntent(q: string): Intent | null {
  const s = q.toLowerCase()
  if (/shopping|grocer/.test(s)) return 'shopping'
  if (/(week|weekly).*(nutrition|food|diet|eating|calorie)|(nutrition|food|diet).*(week|summary)/.test(s)) return 'week'
  if (/(replace|swap|change).*(breakfast|lunch|dinner|snack|\bmeal\b)/.test(s)) return 'replace-meal'
  if (/(cook|prepare|make).*(with|ingredient)|ingredients/.test(s) || (/\bi (have|got)\b/.test(s) && ingredientsInText(s).length)) return 'cook'
  if (/(vegetarian|vegan|veg)\b.*(alternative|option|instead|meal)|(alternative|option).*(vegetarian|vegan)/.test(s)) return 'vegetarian'
  if (/(afford|cheap|budget).*(meal|food|eat|breakfast|lunch|dinner|snack|option)?|suggest.*(meal|food|breakfast|lunch|dinner|snack)/.test(s)) return 'affordable'
  if (/protein/.test(s)) return 'protein'
  if (/(have|did) i (eat|eaten|had)|eaten today|food today|my (calories|intake)/.test(s)) return 'eaten'
  return null
}

const slotIn = (q: string): Slot | null =>
  /breakfast/i.test(q) ? 'Breakfast' : /dinner/i.test(q) ? 'Dinner' : /snack/i.test(q) ? 'Snack' : /lunch/i.test(q) ? 'Lunch' : null

const names = (items: { foodId: string; servings: number }[], ctx: PlanContext) =>
  items.map((i) => `• ${servingView(i.foodId, ctx.custom)?.name ?? 'Food'} × ${i.servings}`).join('\n')

export function nutritionReply(question: string, n: NutritionState): CoachReply | null {
  const intent = nutritionIntent(question)
  if (!intent) return null
  const { ctx, today, showCalories } = n
  const reply = (text: string, actions: CoachAction[] = []): CoachReply => ({ text, actions })
  const open = (label: string, path: '/nutrition' | '/nutrition?tab=plan' | '/nutrition?tab=shop'): CoachAction => ({ type: 'open', label, path })
  const eaten = n.food.filter((f) => f.date === today && !f.demo)
  const sum = sumFood(eaten)
  const describe = (items: { foodId: string; servings: number }[]) => {
    const t = totals(items, ctx.custom)
    return `About ${showCalories ? `${Math.round(t.kcal)} kcal, ` : ''}${Math.round(t.protein)} g protein, ₹${costOf(items, ctx).inr} (estimates).`
  }

  if (intent === 'eaten') {
    if (!eaten.length) return reply('You haven’t logged any food today.', [open('Log food', '/nutrition')])
    const lines = eaten.map((f) => `• ${f.meal}: ${f.name} × ${f.qty}`).join('\n')
    return reply(`Logged today:\n${lines}\nTotal about ${showCalories ? `${Math.round(sum.kcal)} kcal, ` : ''}${Math.round(sum.protein)} g protein. These are estimates.`, [open('Open food log', '/nutrition')])
  }
  if (intent === 'protein') {
    const left = Math.max(0, Math.round(ctx.protein - sum.protein))
    return reply(
      `About ${Math.round(sum.protein)} g of protein logged today, against your target of ${ctx.protein} g.${left ? ` Roughly ${left} g to go.` : ' You’ve reached it.'}`,
      left ? [{ type: 'ask', label: 'Suggest a meal', question: 'Suggest an affordable meal' }] : [],
    )
  }
  if (intent === 'week') {
    const w = weeklyNutrition(n.food.filter((f) => !f.demo), n.water.filter((x) => !x.demo), today)
    if (!w.loggedDays && !w.waterDays) return reply('Nothing logged in the last 7 days, so there’s no summary yet.', [open('Log food', '/nutrition')])
    return reply(
      [
        'Last 7 days:',
        w.loggedDays ? `• Food logged on ${w.loggedDays} of 7 days` : '• No food logged',
        w.avgKcal !== null && showCalories ? `• About ${w.avgKcal} kcal on logged days` : '',
        w.avgProtein !== null ? `• About ${w.avgProtein} g protein on logged days (target ${ctx.protein} g)` : '',
        w.avgWaterMl !== null ? `• ${w.avgWaterMl} ml water on days you recorded it` : '',
      ].filter(Boolean).join('\n'),
    )
  }
  if (intent === 'shopping') {
    const planned = n.menus.filter((m) => m.date >= today && m.date <= addDays(today, 6))
    const menus = planned.length ? planned : generateWeekMenus(today, ctx)
    const list = shoppingList(menus, ctx)
    if (!list.lines.length && !list.other.length) return reply(`I couldn’t build a list. ${menus[0]?.problems[0] ?? 'There is nothing left to buy in your plan.'}`, [open('Open meal plan', '/nutrition?tab=plan')])
    const lines = list.lines.map((l) => `• ${l.name}: ${l.grams} g`).join('\n')
    return reply(
      `${planned.length ? `For your ${planned.length} planned day${planned.length > 1 ? 's' : ''}` : 'For a suggested week (not saved yet)'}:\n${lines}\nAbout ₹${list.total} at illustrative prices.`,
      planned.length ? [open('Open shopping list', '/nutrition?tab=shop')] : [{ type: 'save-menus', label: 'Save this week’s plan', menus }],
    )
  }
  if (intent === 'cook') {
    const have = ingredientsInText(question)
    if (!have.length) return reply('Tell me what you have, for example: “I have rice, dal and curd”.')
    const options = cookableWith(have, ctx).slice(0, 4)
    if (!options.length) return reply('I don’t have a meal that uses only those ingredients and fits your diet and allergies. Try adding one or two more.')
    return reply(`With those (plus oil and spices) you could make:\n${options.map((t) => `• ${t.name}`).join('\n')}`, [open('Open meal plan', '/nutrition?tab=plan')])
  }
  if (intent === 'replace-meal') {
    const slot = slotIn(question) ?? 'Lunch'
    const current = n.menus.find((m) => m.date === today) ?? generateDay(today, ctx)
    const meal = current.meals.find((m) => m.slot === slot)
    if (!meal) return reply(`Your plan has no ${slot.toLowerCase()}.`)
    if (meal.locked) return reply(`Your ${slot.toLowerCase()} is locked. Unlock it in the meal plan first.`, [open('Open meal plan', '/nutrition?tab=plan')])
    if (meal.loggedIds?.length) return reply(`You’ve already logged today’s ${slot.toLowerCase()}.`)
    const next = replaceMeal(current, slot, ctx)
    if (next === current) return reply(`No other ${slot.toLowerCase()} fits your diet, allergies and settings.`)
    const replacement = next.meals.find((m) => m.slot === slot)!
    return reply(`Instead of ${meal.name}, how about ${replacement.name}?\n${names(replacement.items, ctx)}\n${describe(replacement.items)}`, [{ type: 'save-menus', label: `Use for ${slot.toLowerCase()}`, menus: [next] }])
  }

  const slot = slotIn(question) ?? 'Lunch'
  // A vegetarian suggestion never loosens a stricter diet.
  const use: PlanContext = intent === 'vegetarian' && (ctx.diet === 'any' || ctx.diet === 'eggetarian') ? { ...ctx, diet: 'vegetarian' } : ctx
  const share = slot === 'Snack' ? 0.12 : 0.33
  const options = templatesFor(slot, use)
    .map((t) => ({ t, items: portioned(t, use.kcal * share) }))
    .map((o) => ({ ...o, cost: costOf(o.items, use).inr, protein: totals(o.items).protein }))
    .sort((a, b) => (intent === 'affordable' ? a.cost - b.cost : b.protein - a.protein))
  // For "affordable", prefer the best protein among the cheaper third.
  const pool = intent === 'affordable' ? options.slice(0, Math.max(3, Math.ceil(options.length / 3))).sort((a, b) => b.protein - a.protein) : options
  const best = pool[0]
  if (!best) return reply(`Nothing in the library fits your diet, allergies and settings for ${slot.toLowerCase()}.`, [open('Review settings', '/nutrition')])
  const budget = dailyBudget(use.prefs)
  const planned = n.menus.find((m) => m.date === today)?.meals.find((m) => m.slot === slot)
  const cheaper = intent === 'affordable' && planned ? cheaperOption(planned, ctx) : null
  return reply(
    `${intent === 'vegetarian' ? 'A vegetarian' : 'An affordable'} ${slot.toLowerCase()}: ${best.t.name}\n${names(best.items, use)}\n${describe(best.items)}${budget ? ` Your daily budget is ₹${budget}.` : ''}${cheaper ? `\nCompared with your planned ${slot.toLowerCase()}, ${cheaper.meal.name} would save about ₹${cheaper.saving}.` : ''}\nPrices are illustrative.`,
    [open('Open meal plan', '/nutrition?tab=plan')],
  )
}
