import {needsReview,reviewMessage} from '../../science/safety'
import { useConnection } from '../../services/connection'
import { CreativeCook } from './CreativeCook'
import { inventory, photoEntry } from '../../nutrition/supplies'
import { groupFrame } from '../../vision/food'
import type { SeenItem } from '../../services/vision'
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
  const link = useConnection()
  const [fallback, setFallback] = useState(false)
  const state = useStore()
  const ctx = planContext(state)
  const [text, setText] = useState('')
  const [scan, setScan] = useState<{image:string; items:SeenItem[]}>()
  const [exact, setExact] = useState(false)
  const [camera, setCamera] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [needsConsent, setNeedsConsent] = useState(false)
  const [logged, setLogged] = useState<string | null>(null)
  const [meal, setMeal] = useState<Meal>('Lunch')
  if (!ctx) return null
  if (needsReview(state.profile!,ctx.prefs.conditions)) return <Card>{reviewMessage}</Card>

  const {pantry,omitted} = inventory(text,ctx)
  const { have } = pantryFrom(splitList(text).map(s=>s.replace(/^\d+x /,'').replace(/\d+ ?g$/i,'').trim()))
  const onlineCook = VISION_AVAILABLE && link === 'online'
  const local = !onlineCook || fallback || !pantry.length
  const recipes = local && have.length ? cookSuggestions(have, ctx).filter(r => !exact || !r.missing.length) : []

  const fromPhoto = async (blob: Blob, local?: import('../../vision/food').FoodBoxes) => {
    setCamera(false)
    setNote(null)
    setNeedsConsent(false)
    setScan(undefined)
    if (local) {
      setText(t => [...new Set([...splitList(t), ...groupFrame(local).map(photoEntry)])].join(', '))
      setNote(local.length ? 'Counts are from one frame. Grams assume standard servings. Edit the list before cooking.' : 'Nothing recognized. Type ingredients or try photo mode.')
      return
    }
    if (!VISION_AVAILABLE) { setNote('Photo recognition is only on the friends’ site. Type what you have instead.'); return }
    setBusy(true)
    try {
      const image = await photoForVision(blob)
      const r = await recognisePhoto('pantry', image)
      if (!r.ok) { setNote(r.reason); setNeedsConsent(r.code === 'no_consent'); return }
      if (!r.items.length) { setNote('No ingredients were recognised. Type what you have instead.'); return }
      setScan({image, items:r.items})
      const names = r.items.map(photoEntry)
      setText((t) => [...splitList(t), ...names].join(', '))
      setNote(`AI estimates · check counts and total grams in the list above. The camera cannot weigh food.`)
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
        <textarea id="pantry" disabled={busy} rows={3} maxLength={600} className={`${inputClass} mt-1 w-full`} placeholder="eggs, onion, tomato, rice, curd…" value={text} onChange={(e) => { setText(e.target.value); setScan(undefined); setNote(null) }} />
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => setCamera(true)}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Camera size={15} />} Use a photo</Button>
          {text && !busy && <Button variant="ghost" onClick={() => { setText(''); setNote(null); setScan(undefined) }}><X size={15} /> Clear</Button>}
        </div>
        {note && <p className="mt-2 text-sm text-fog" role="status">{note}</p>}
        {note && needsConsent && <Link to={AI_SETTINGS_PATH} className="mt-2 inline-flex items-center rounded-full bg-lime px-4 py-2 text-sm font-extrabold text-ink" data-testid="turn-on-ai">Review sharing permission</Link>}
        {scan && <div className="relative mt-3">
          <img className="w-full rounded-xl" src={scan.image} alt="Original pantry scan"/>
          {scan.items.map(item=>item.x!==undefined && item.y!==undefined && <span key={item.name}
            className="absolute max-w-[42%] -translate-x-1/2 -translate-y-1/2 rounded-lg bg-black/90 px-2 py-1 text-xs text-lime"
            style={{left:Math.max(22,Math.min(78,item.x*100))+'%',top:Math.max(12,Math.min(88,item.y*100))+'%'}}>
            {item.name}{item.count?' × '+item.count:''}{item.grams?' ≈'+item.grams+' g':''} · {item.confidence}
          </span>)}
        </div>}
        <p className="mt-2 text-xs text-fog">Separate with commas. Try 2 eggs, 1 onion, 120g sweet corn. Weights are totals.</p>
      </Card>
      {text && <div className="flex flex-wrap gap-2">{MEALS.map(m=><Chip key={m} active={m===meal} onClick={()=>setMeal(m)}>{m}</Chip>)}</div>}
      {VISION_AVAILABLE && text && <>
        {onlineCook && omitted.length>0 && <p className="text-sm text-fog">Excluded from AI due to preferences, duplicates or unverified inputs (up to 12 foods) · {omitted.join(', ')}</p>}
        <CreativeCook key={JSON.stringify([pantry,meal])} pantry={pantry} meal={meal} online={onlineCook} onFallback={setFallback}/>
      </>}
      {text && local && <div data-testid="local-recipes">
        <h3 className="display text-2xl">{link === 'offline' ? 'Offline recipes' : 'On-device recipes'}</h3>
        {link !== 'online' && <p className="my-2 text-sm text-lime">Using your saved recipe list. AI returns automatically when you reconnect.</p>}
        <p className="text-xs text-fog">Matches by ingredient only. Assumes oil, spices, sugar and tea.</p>
        <label className="mt-3 flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" className="size-4 accent-lime" checked={exact} onChange={e => setExact(e.target.checked)} />
          Only show meals with no missing ingredients
        </label>
      </div>}
      {text && local && !recipes.length && <Empty>No meal in the recipe list fits these ingredients and your diet yet. Add a staple or two, such as rice, dal or eggs.</Empty>}
      {recipes.length > 0 && (
        <>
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
