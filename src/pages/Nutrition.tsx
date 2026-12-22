import { Camera, ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FoodSheet } from '../components/FoodSheet'
import { CookWithWhatYouHave } from '../components/food/CookWithWhatYouHave'
import { PhotoMeal } from '../components/food/PhotoMeal'
import { NutritionHistory } from '../components/nutrition/History'
import { MealPlan } from '../components/nutrition/MealPlan'
import { NutritionSetup } from '../components/nutrition/Setup'
import { Shopping } from '../components/nutrition/Shopping'
import { Rings } from '../components/Rings'
import { Button, Card, DemoBanner, DemoTag, PageHeader, Photo, ProgressBar, Segmented, Sheet, Stepper, inputClass } from '../components/ui'
import { WaterTracker } from '../components/WaterTracker'
import { PHOTOS, pick } from '../data/images'
import { sumFood } from '../lib/calc'
import { foodById } from '../data/foodDb'
import { entryProvenance, shownKcal } from '../nutrition/provenance'
import { addDays, dayLabel, todayKey } from '../lib/date'
import { useStore } from '../store/useStore'
import type { Meal } from '../types'

const MEALS: Meal[] = ['Breakfast', 'Lunch', 'Snack', 'Dinner']

const TABS = ['log', 'cook', 'plan', 'shop', 'history', 'setup'] as const

export default function Nutrition() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((t) => t === params.get('tab')) ?? 'log'
  return (
    <>
      <PageHeader eyebrow="Fuel" title="Nutrition" />
      <DemoBanner />
      <div className="mb-4 max-w-md"><Segmented id="ntab" options={TABS} value={tab} onChange={(t) => setParams(t === 'log' ? {} : { tab: t }, { replace: true })} /></div>
      {tab === 'log' ? <FoodLog /> : tab === 'cook' ? <CookWithWhatYouHave /> : tab === 'plan' ? <MealPlan /> : tab === 'shop' ? <Shopping /> : tab === 'history' ? <NutritionHistory /> : <NutritionSetup />}
    </>
  )
}

function FoodLog() {
  const { food, targets, removeFood, editFood, copyMeal } = useStore()
  const [date, setDate] = useState(todayKey())
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState<Meal | null>(null)
  const [scanning, setScanning] = useState(false)
  const close = useCallback(() => setAdding(null), [])
  const entries = food.filter((f) => f.date === date)
  const total = sumFood(entries)
  const approx = (list: typeof entries) => list.some((f) => entryProvenance(f.foodKey, foodById)?.status === 'unverified') ? { status: 'unverified' as const } : null
  const arrow = 'grid size-10 place-items-center rounded-full border border-line bg-panel'

  return (
    <>
      <div className="mb-4 flex items-center gap-2">
        <button type="button" className={arrow} aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}><ChevronLeft size={18} /></button>
        <span className="min-w-20 text-center text-sm font-bold">{dayLabel(date)}</span>
        <button type="button" className={`${arrow} disabled:opacity-30`} aria-label="Next day" disabled={date >= todayKey()} onClick={() => setDate(addDays(date, 1))}><ChevronRight size={18} /></button>
        <Button variant="ghost" className="ml-auto" onClick={() => setScanning(true)}><Camera size={16} /> Scan meal</Button>
      </div>
      <Sheet open={scanning} onClose={() => setScanning(false)} title="Scan your meal">
        {scanning && <PhotoMeal date={date} onDone={() => setScanning(false)} />}
      </Sheet>
      <div className="grid items-start gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          <Card>
            <div className="flex justify-center">
              <Rings size={200} stroke={18} rings={[{ label: 'Calories', value: total.kcal, max: targets.kcal, color: total.kcal > targets.kcal ? '#ff8a4c' : '#c8f542' }]}>
                <p className="display text-5xl">{shownKcal(total.kcal, approx(entries))}</p>
                <p className="text-xs font-bold text-fog">of {targets.kcal} kcal{approx(entries) && ', estimated'}</p>
              </Rings>
            </div>
            <div className="mt-6 grid grid-cols-3 gap-4">
              {([['Protein', total.protein, targets.protein, '#c8f542'], ['Carbs', total.carbs, targets.carbs, '#a99bff'], ['Fat', total.fat, targets.fat, '#ff8a4c']] as const).map(([l, v, max, c]) => (
                <div key={l}>
                  <p className="text-xs font-bold text-fog">{l}</p>
                  <p className="display mb-1.5 text-2xl">{Math.round(v)}<span className="text-sm text-fog">/{max}g</span></p>
                  <ProgressBar value={v} max={max} color={c} />
                </div>
              ))}
            </div>
          </Card>
          <WaterTracker date={date} />
        </div>

        <div className="space-y-4 lg:col-span-7">
          <div className="relative h-32 overflow-hidden rounded-3xl">
            <Photo src={PHOTOS[pick('food', new Date(), 1)]} alt="A healthy meal" className="absolute inset-0" />
            <div className="absolute inset-0 bg-ink/55" />
            <p className="display absolute bottom-4 left-5 text-3xl italic">Eat to perform</p>
          </div>
          {MEALS.map((meal) => {
            const items = entries.filter((f) => f.meal === meal)
            return (
              <Card key={meal} className="!p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="display text-2xl">{meal}</h2>
                    <p className="text-xs font-bold text-fog">{items.length ? `${shownKcal(sumFood(items).kcal, approx(items))} kcal` : 'Nothing logged'}</p>
                  </div>
                  <button type="button" aria-label={`Add food to ${meal}`} onClick={() => setAdding(meal)} className="grid size-11 place-items-center rounded-full bg-lime text-ink active:scale-90"><Plus size={20} /></button>
                </div>
                {!items.length && food.some((f) => f.date === addDays(date, -1) && f.meal === meal && !f.demo) && (
                  <button type="button" onClick={() => copyMeal(addDays(date, -1), date, meal)} className="mt-2 text-sm font-bold text-lime">Repeat {dayLabel(addDays(date, -1)).toLowerCase()}’s {meal.toLowerCase()}</button>
                )}
                {items.length > 0 && (
                  <ul className="mt-3 divide-y divide-line/60 border-t border-line/60">
                    {items.map((f) => (
                      <li key={f.id} className="py-2.5">
                        <div className="flex items-center gap-3">
                          <button type="button" aria-expanded={editing === f.id} aria-label={`Edit ${f.name}`} onClick={() => setEditing(editing === f.id ? null : f.id)} className="min-w-0 flex-1 text-left">
                            <span className="flex items-center gap-2 text-sm font-bold"><span className="truncate">{f.name}</span>{f.demo && <DemoTag />}</span>
                            <span className="block text-xs text-fog">{f.qty} × {f.serving} · P {Math.round(f.protein)} g</span>
                          </button>
                          <span className="text-sm font-bold">{shownKcal(f.kcal, entryProvenance(f.foodKey, foodById))}</span>
                          <button type="button" aria-label={`Delete ${f.name}`} onClick={() => removeFood(f.id)} className="grid size-9 place-items-center text-fog hover:text-ember"><Trash2 size={16} /></button>
                        </div>
                        {editing === f.id && (
                          <div className="mt-2 flex flex-wrap items-center gap-3">
                            <Stepper label="quantity" value={f.qty} min={0.25} max={20} step={0.25} onChange={(qty) => editFood(f.id, { qty })} />
                            <select aria-label="Move to meal" value={f.meal} onChange={(e) => editFood(f.id, { meal: e.target.value as Meal })} className={`${inputClass} !w-auto`}>
                              {MEALS.map((m) => <option key={m}>{m}</option>)}
                            </select>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )
          })}
        </div>
      </div>
      <FoodSheet meal={adding} date={date} onClose={close} />
    </>
  )
}
