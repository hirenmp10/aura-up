import { Plus, Search, Star } from 'lucide-react'
import { useEffect, useState } from 'react'
import { DIET_ALLOWS, restrictionReason, scale, searchFoods, type ServingView } from '../nutrition/foods'
import { recentFoods } from '../nutrition/summary'
import { foodById } from '../data/foodDb'
import { useStore } from '../store/useStore'
import type { Meal } from '../types'
import { CustomFoodForm } from './nutrition/CustomFoodForm'
import { Button, Empty, Segmented, Sheet, Stepper, cx, inputClass } from './ui'
import { provenanceLabel, shownKcal } from '../nutrition/provenance'

import { Catalogue } from './nutrition/Catalogue'
const TABS = ['search', 'recent', 'custom','database'] as const

export function FoodSheet({ meal, date, onClose }: { meal: Meal | null; date: string; onClose: () => void }) {
  const { profile, nutritionPrefs, customFoods, favoriteFoods, food, addFood, toggleFavoriteFood } = useStore()
  const diet = profile!.diet
  const [tab, setTab] = useState<(typeof TABS)[number]>('search')
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [qty, setQty] = useState(1)

  useEffect(() => {
    if (meal) { setQuery(''); setPicked(null); setQty(1); setTab('search') }
  }, [meal])

  // Foods outside the user's diet are hidden; allergy matches stay visible with a warning.
  const list = searchFoods(query, customFoods)
    .filter((v) => {
      const item = foodById(v.id)
      return !item || (DIET_ALLOWS[diet].includes(item.diet) && (diet !== 'jain' || item.jain))
    })
    .sort((a, b) => Number(favoriteFoods.includes(b.id)) - Number(favoriteFoods.includes(a.id)))

  const log = (v: ServingView, servings: number) => {
    const n = scale(v, servings)
    addFood({ date, meal: meal!, name: v.name, serving: v.serving, qty: servings, kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat, foodKey: v.id, ...(n.fibre !== undefined && { fibre: n.fibre }) })
    onClose()
  }

  return (
    <Sheet open={!!meal} onClose={onClose} title={`Add to ${meal ?? ''}`}>
      <Segmented id="foodtab" options={TABS} value={tab} onChange={setTab} />
      {tab==='database' && meal ? <Catalogue meal={meal} date={date} close={onClose}/> : tab === 'search' ? (
        <>
          <div className="relative my-3">
            <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-fog" />
            <input type="search" aria-label="Search foods" placeholder="Search dal, dosa, paneer…" value={query} onChange={(e) => setQuery(e.target.value)} className={`${inputClass} !pl-11`} />
          </div>
          <p className="mb-3 text-xs text-fog">Approximate values. Recipes and portions vary.</p>
          {!list.length && <Empty>Nothing found. Use the Custom tab to add it.</Empty>}
          <ul className="space-y-2">
            {list.map((v) => {
              const open = picked === v.id
              const warning = restrictionReason(v.id, diet, nutritionPrefs, customFoods)
              const fav = favoriteFoods.includes(v.id)
              const n = scale(v, qty)
              return (
                <li key={v.id} className={cx('rounded-2xl border p-3', open ? 'border-lime' : 'border-line')}>
                  <div className="flex items-center gap-2">
                    <button type="button" aria-label={`${fav ? 'Remove' : 'Add'} ${v.name} ${fav ? 'from' : 'to'} favourites`} aria-pressed={fav} onClick={() => toggleFavoriteFood(v.id)} className={fav ? 'text-lime' : 'text-fog'}>
                      <Star size={17} fill={fav ? 'currentColor' : 'none'} />
                    </button>
                    <button type="button" aria-expanded={open} onClick={() => { setPicked(open ? null : v.id); setQty(1) }} className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left">
                      <span className="min-w-0">
                        <span className="block font-bold">{v.name}</span>
                        <span className="block text-xs text-fog">{v.serving} · P {Math.round(v.protein)} · C {Math.round(v.carbs)} · F {Math.round(v.fat)}{v.fibre !== undefined && ` · Fibre ${Math.round(v.fibre)}`}</span>
                        <span className="block text-[11px] text-fog">{v.provenance ? `${provenanceLabel(v.provenance)} · ${v.provenance.preparation}` : 'Your entry'}</span>
                        {warning && <span className="block text-xs font-bold text-ember">{warning}</span>}
                      </span>
                      <span className="display shrink-0 text-xl">{shownKcal(v.kcal, v.provenance)}<span className="text-xs text-fog"> kcal</span></span>
                    </button>
                  </div>
                  {open && (
                    <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3">
                      <Stepper label="servings" value={qty} min={0.25} max={10} step={0.25} onChange={setQty} />
                      <Button onClick={() => log(v, qty)}><Plus size={15} /> Add {shownKcal(n.kcal, v.provenance)} kcal</Button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      ) : tab === 'recent' ? (
        <ul className="mt-3 space-y-2">
          {!recentFoods(food).length && <Empty>Foods you log will appear here for quick adding.</Empty>}
          {recentFoods(food).map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-3 rounded-2xl border border-line p-3">
              <span className="min-w-0"><span className="block truncate font-bold">{f.name}</span><span className="text-xs text-fog">{f.qty} × {f.serving} · {Math.round(f.kcal)} kcal</span></span>
              <Button className="!min-h-9" aria-label={`Quick add ${f.name}`} onClick={() => { const { id: _, demo: __, ...rest } = f; addFood({ ...rest, date, meal: meal! }); onClose() }}><Plus size={15} /> Add</Button>
            </li>
          ))}
        </ul>
      ) : (
        <CustomFoodForm submitLabel="Save and add" onSaved={(v) => log(v, 1)} />
      )}
    </Sheet>
  )
}
