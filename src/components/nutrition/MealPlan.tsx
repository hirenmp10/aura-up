import {needsReview,reviewMessage} from "../../science/safety"
import { Check, Lock, LockOpen, RefreshCw, Shuffle, X } from 'lucide-react'
import { useState } from 'react'
import { sumFood } from '../../lib/calc'
import { addDays, dayLabel, todayKey } from '../../lib/date'
import { estimateNutrition } from '../../nutrition/estimate'
import { restrictionReason, searchFoods, servingView, totals } from '../../nutrition/foods'
import { addToMeal, checkMenu, cheaperOption, costOf, dailyBudget, menuItems, removeFromMeal, replaceMeal, scaleMeal, type PlanContext } from '../../nutrition/planner'
import { mealOfSlot } from '../../nutrition/summary'
import type { DayMenu, PlannedMeal } from '../../nutrition/types'
import { planContext } from '../../store/nutrition'
import { useStore } from '../../store/useStore'
import { Button, Card, Chip, Stepper, cx, inputClass } from '../ui'

export function MealPlan() {
  const state = useStore()
  const restricted=needsReview(state.profile!,state.nutritionPrefs.conditions)
  const today = todayKey()
  const [date, setDate] = useState(today)
  const [variant, setVariant] = useState(0)
  const ctx = planContext(state)!
  const showCalories = estimateNutrition(state.profile!, state.nutritionPrefs).showCalories
  const stored = state.menus.find((m) => m.date === date)
  // Re-checked on every render so a new allergy is flagged on old plans immediately.
  const menu = stored && checkMenu(stored, ctx)
  const regenerate = (days: 1 | 7) => {
    state.generateMenus(days === 7 ? today : date, days, variant)
    setVariant(variant + 1)
  }
  const planned = menu ? totals(menuItems(menu), state.customFoods) : null
  const eaten = sumFood(state.food.filter((f) => f.date === date && !f.demo))
  const cost = menu ? costOf(menuItems(menu), ctx) : null
  const budget = dailyBudget(ctx.prefs)

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="no-scrollbar flex gap-2 overflow-x-auto py-1">
        {Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((d) => <Chip key={d} active={d === date} onClick={() => setDate(d)}>{dayLabel(d)}</Chip>)}
      </div>
      {restricted ? <p>{reviewMessage}</p> : <div className="flex gap-2">
        <Button className="flex-1" onClick={() => regenerate(1)}><RefreshCw size={15} /> {menu ? 'New options' : 'Plan this day'}</Button>
        <Button variant="ghost" className="flex-1" onClick={() => regenerate(7)}>Plan 7 days</Button>
      </div>}
      {!restricted && !menu && <p className="py-8 text-center text-sm text-fog">No plan for this day yet. Set your diet, allergies and budget under Setup, then generate one.</p>}

      {menu && planned && cost && (
        <>
          <Card className="!p-4">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase text-fog"><th className="pb-1" /><th>Planned</th><th>Eaten</th><th>Target left</th></tr></thead>
              <tbody>
                {showCalories && <tr><td className="py-1 font-bold">kcal</td><td>{Math.round(planned.kcal)}</td><td>{Math.round(eaten.kcal)}</td><td>{Math.max(0, Math.round(ctx.kcal - eaten.kcal))}</td></tr>}
                <tr><td className="py-1 font-bold">Protein</td><td>{Math.round(planned.protein)} g</td><td>{Math.round(eaten.protein)} g</td><td>{Math.max(0, Math.round(ctx.protein - eaten.protein))} g</td></tr>
                <tr><td className="py-1 font-bold">Fibre</td><td>{Math.round(planned.fibre)} g{!planned.fibreComplete && '+'}</td><td>—</td><td>—</td></tr>
              </tbody>
            </table>
            <p className={cx('mt-2 text-sm font-bold', budget && cost.inr > budget ? 'text-ember' : 'text-lime')}>
              About ₹{cost.inr}{budget ? ` of ₹${budget} budget` : ''}{cost.unpriced && ' (some foods have no price)'}
            </p>
            <p className="text-xs text-fog">Estimates only. Prices are illustrative and editable under Shopping.</p>
          </Card>
          {menu.problems.length > 0 && (
            <ul role="alert" className="space-y-1 rounded-2xl border border-ember/40 bg-ember/10 p-3 text-sm">{menu.problems.map((p) => <li key={p}>{p}</li>)}</ul>
          )}
          {menu.meals.map((meal) => <MealCard key={meal.slot} menu={menu} meal={meal} ctx={ctx} showCalories={showCalories} />)}
        </>
      )}
    </div>
  )
}

function MealCard({ menu, meal, ctx, showCalories }: { menu: DayMenu; meal: PlannedMeal; ctx: PlanContext; showCalories: boolean }) {
  const { saveMenu, logMeal, removeFood } = useStore.getState()
  const [message, setMessage] = useState('')
  const eaten = !!meal.loggedIds?.length
  const restricted=useStore(s=>needsReview(s.profile!,s.nutritionPrefs.conditions))
  const frozen = eaten || meal.locked || restricted
  const n = totals(meal.items, ctx.custom)
  const cheaper = !frozen && meal.items.length ? cheaperOption(meal, ctx) : null
  const put = (meals: PlannedMeal[]) => saveMenu(checkMenu({ ...menu, meals }, ctx))
  const unsafe = meal.items.some((i) => restrictionReason(i.foodId, ctx.diet, ctx.prefs, ctx.custom))
  const addable = searchFoods('', ctx.custom).filter((v) => !restrictionReason(v.id, ctx.diet, ctx.prefs, ctx.custom) && !meal.items.some((i) => i.foodId === v.id))

  return (
    <Card className="!p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-lime">{meal.slot}</p>
          <h3 className="display text-2xl">{meal.name}</h3>
          <p className="text-xs text-fog">{showCalories && `${Math.round(n.kcal)} kcal · `}{Math.round(n.protein)} g protein · about ₹{costOf(meal.items, ctx).inr}</p>
        </div>
        <button type="button" aria-pressed={meal.locked} aria-label={`${meal.locked ? 'Unlock' : 'Lock'} ${meal.slot}`}
          onClick={() => put(menu.meals.map((m) => (m.slot === meal.slot ? { ...m, locked: !m.locked } : m)))}
          className={cx('grid size-10 shrink-0 place-items-center rounded-full border', meal.locked ? 'border-lime bg-lime text-ink' : 'border-line text-fog')}>
          {meal.locked ? <Lock size={16} /> : <LockOpen size={16} />}
        </button>
      </div>
      <ul className="mt-3 space-y-2">
        {meal.items.map((item) => {
          const v = servingView(item.foodId, ctx.custom)
          return (
            <li key={item.foodId} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
              <span className="min-w-40 flex-1"><span className="block font-bold">{v?.name ?? 'Unknown food'}</span><span className="block text-xs text-fog">{item.servings} × {v?.serving}</span></span>
              {!frozen && (
                <span className="flex shrink-0 items-center gap-1">
                  <Stepper label={`${v?.name} servings`} value={item.servings} min={0.25} max={10} step={0.25} onChange={(s) => saveMenu(scaleMeal(menu, meal.slot, item.foodId, s, ctx))} />
                  <button type="button" aria-label={`Remove ${v?.name} from ${meal.slot}`} onClick={() => saveMenu(removeFromMeal(menu, meal.slot, item.foodId, ctx))} className="grid size-8 place-items-center text-fog"><X size={14} /></button>
                </span>
              )}
            </li>
          )
        })}
      </ul>
      {!frozen && (
        <select aria-label={`Add food to ${meal.slot}`} className={`${inputClass} mt-3`} value=""
          onChange={(e) => { const r = addToMeal(menu, meal.slot, e.target.value, ctx); setMessage(r.error ?? ''); saveMenu(r.menu) }}>
          <option value="" disabled>Add a food…</option>
          {addable.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {eaten ? (
          <Button variant="ghost" className="!min-h-9" onClick={() => meal.loggedIds!.forEach(removeFood)}><Check size={15} className="text-lime" /> Eaten · undo</Button>
        ) : (
          <>
            {menu.date <= todayKey() && meal.items.length > 0 && !unsafe && <Button className="!min-h-9" onClick={() => logMeal(menu.date, meal.slot)}><Check size={15} /> Ate this ({mealOfSlot(meal.slot)})</Button>}
            {!restricted && !meal.locked && (
              <Button variant="ghost" className="!min-h-9" onClick={() => {
                const next = replaceMeal(menu, meal.slot, ctx)
                setMessage(next === menu ? 'No other meal fits your rules.' : '')
                saveMenu(next)
              }}><Shuffle size={15} /> Replace</Button>
            )}
          </>
        )}
      </div>
      {cheaper && (
        <button type="button" onClick={() => put(menu.meals.map((m) => (m.slot === meal.slot ? cheaper.meal : m)))} className="mt-3 text-left text-sm text-aqua underline underline-offset-4">
          Save about ₹{cheaper.saving}: switch to {cheaper.meal.name}
        </button>
      )}
      {message && <p role="status" className="mt-2 text-sm text-ember">{message}</p>}
    </Card>
  )
}
