/**
 * Cook with what you have: type the ingredients, or take a photo of the fridge or shelf (friends' site, with AI
 * consent). Meals come from the app's recipe list, ranked by how little is missing; diet and allergy rules are
 * hard limits; nutrition for each is worked out from the food table.
 */
import { Camera, ChefHat, Loader2, X } from 'lucide-react'
import { useState } from 'react'
import { foodById } from '../../data/foodDb'
import { ingredientById } from '../../data/ingredients'
import { scale, servingView } from '../../nutrition/foods'
import { kitchenSteps } from '../../nutrition/kitchen'
import { cookSuggestions, pantryFrom, splitList } from '../../nutrition/photo'
import { Link } from 'react-router-dom'
import { AI_SETTINGS_PATH, photoForVision, recognisePhoto, VISION_AVAILABLE } from '../../services/vision'
import { planContext } from '../../store/nutrition'
import { useStore } from '../../store/useStore'
import { todayKey } from '../../lib/date'
import type { Meal } from '../../types'
import { Button, Card, Chip, Empty, Sheet, inputClass } from '../ui'
import { CameraCapture } from './CameraCapture'

const MEALS: Meal[] = ['Breakfast', 'Lunch', 'Snack', 'Dinner']
const nameOf = (id: string) => ingredientById(id)?.name ?? id

export function CookWithWhatYouHave() {
  const state = useStore()
  const ctx = planContext(state)
  const [text, setText] = useState('')
  const [exact, setExact] = useState(false)
  const [camera, setCamera] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [needsConsent, setNeedsConsent] = useState(false)
  const [logged, setLogged] = useState<string | null>(null)
  const [meal, setMeal] = useState<Meal>('Lunch')
  if (!ctx) return null

  const { have, unknown } = pantryFrom(splitList(text))
  const recipes = have.length ? cookSuggestions(have, ctx).filter(r => !exact || !r.missing.length) : []

  const fromPhoto = async (blob: Blob, local?: import('../../vision/food').FoodBoxes) => {
    setCamera(false)
    setNote(null)
    setNeedsConsent(false)
    if (local) {
      setText(t => [...new Set([...splitList(t), ...local.map(b => b.name)])].join(', '))
      setNote(local.length ? 'Check the on-device suggestions before cooking.' : 'Nothing recognized. Type ingredients or try photo mode.')
      return
    }
    if (!VISION_AVAILABLE) { setNote('Photo recognition is only on the friends’ site. Type what you have instead.'); return }
    setBusy(true)
    try {
      const r = await recognisePhoto('pantry', await photoForVision(blob))
      if (!r.ok) { setNote(r.reason); setNeedsConsent(r.code === 'no_consent'); return }
      if (!r.items.length) { setNote('No ingredients were recognised. Type what you have instead.'); return }
      const names = r.items.map((i) => i.name)
      setText((t) => [...splitList(t), ...names].join(', '))
      setNote(`Added from the photo (AI): ${names.join(', ')}. Remove anything that’s wrong.`)
    } catch {
      setNote('That file couldn’t be read as a photo.')
    } finally {
      setBusy(false)
    }
  }

  const logRecipe = (name: string, items: { foodId: string; servings: number }[]) => {
    for (const it of items) {
      const v = servingView(it.foodId, ctx.custom)
      if (!v) continue
      const n = scale(v, it.servings)
      state.addFood({ date: todayKey(), meal, name: v.name, serving: v.serving, qty: it.servings, kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat, foodKey: v.id, ...(n.fibre !== undefined && { fibre: n.fibre }) })
    }
    setLogged(name)
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4" data-testid="cook">
      <Card>
        <h2 className="display flex items-center gap-2 text-3xl"><ChefHat size={24} /> Cook with what you have</h2>
        <label className="mt-3 block text-sm font-bold" htmlFor="pantry">What’s in your kitchen?</label>
        <textarea id="pantry" rows={3} maxLength={600} className={`${inputClass} mt-1 w-full`} placeholder="eggs, onion, tomato, rice, curd…" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => setCamera(true)}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Camera size={15} />} Use a photo</Button>
          {text && <Button variant="ghost" onClick={() => { setText(''); setNote(null) }}><X size={15} /> Clear</Button>}
        </div>
        {note && <p className="mt-2 text-sm text-fog" role="status">{note}</p>}
        {note && needsConsent && <Link to={AI_SETTINGS_PATH} className="mt-2 inline-flex items-center rounded-full bg-lime px-4 py-2 text-sm font-extrabold text-ink" data-testid="turn-on-ai">Turn on AI</Link>}
        {have.length > 0 && <p className="mt-3 text-sm"><span className="font-bold">Using:</span> {have.map(nameOf).join(', ')} <span className="text-fog">(plus oil, spices, sugar and tea, assumed in the kitchen)</span></p>}
        <label className="mt-3 flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" className="size-4 accent-lime" checked={exact} onChange={e => setExact(e.target.checked)} />
          Only show meals with no missing ingredients
        </label>
        {unknown.length > 0 && <p className="mt-1 text-xs text-fog">Not in the app’s ingredient list, so not used: {unknown.join(', ')}</p>}
      </Card>

      {text && !recipes.length && <Empty>No meal in the recipe list fits these ingredients and your diet yet. Add a staple or two, such as rice, dal or eggs.</Empty>}
      {recipes.length > 0 && (
        <>
          <div className="flex flex-wrap gap-2">{MEALS.map((m) => <Chip key={m} active={m === meal} onClick={() => setMeal(m)}>{m}</Chip>)}</div>
          <ul className="space-y-3">
            {recipes.map((r) => (
              <li key={r.template.id}>
                <Card className="!p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="display text-2xl">{r.template.name}</h3>
                      <p className="text-xs text-fog">{r.template.items.map((i) => foodById(i.foodId)?.name ?? i.foodId).join(' + ')}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-extrabold ${r.missing.length ? 'bg-raised text-fog' : 'bg-lime text-ink'}`}>
                      {r.missing.length ? `Missing ${r.missing.length}` : 'You have it all'}
                    </span>
                  </div>
                  {r.missing.length > 0 && <p className="mt-1 text-sm text-ember">Need: {r.missing.map(nameOf).join(', ')}</p>}
                  <p className="mt-2 text-sm">≈ {r.nutrients.kcal} kcal · P {r.nutrients.protein} g · C {r.nutrients.carbs} g · F {r.nutrients.fat} g <span className="text-fog">per standard serving, from the food table</span></p>
                  <details className="my-3 rounded-2xl bg-raised p-3 text-sm">
                    <summary className="cursor-pointer font-bold text-lime">Portions &amp; preparation</summary>
                    <p className="mt-2 text-fog">For one serving · finished weights</p>
                    {r.template.items.map(i => {
                      const item = foodById(i.foodId)!
                      return <p key={i.foodId}>{item.name} · {Math.round(item.portions[0].grams * i.servings)} g</p>
                    })}
                    <ol className="mt-3 list-decimal space-y-2 pl-5">
                      {kitchenSteps(r.template).map((line,i) => <li key={i}>{line}</li>)}
                    </ol>
                  </details>
                  <Button variant="ghost" className="mt-2 !min-h-10 text-sm" onClick={() => logRecipe(r.template.name, r.template.items)}>Log to {meal}</Button>
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
      {logged && <p className="text-sm font-bold text-lime" role="status">Logged {logged} to today’s {meal.toLowerCase()}.</p>}

      <Sheet open={camera} onClose={() => setCamera(false)} title="Photo of your ingredients">
        {camera && <CameraCapture hint="Show the ingredients clearly, labels facing you" onPhoto={fromPhoto} />}
      </Sheet>
    </div>
  )
}
