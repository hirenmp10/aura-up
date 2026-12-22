import { groupFrame } from '../../vision/food'
/**
 * Meal photo → calorie estimate. The camera view frames the plate; on the friends' site, with AI consent, the
 * photo model names the foods and guesses grams. Calories and macros always come from the app's food table and
 * are shown as an estimate: every item can be changed, re-weighed or removed before it is logged.
 */
import { Loader2, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { FOOD_DB, foodById } from '../../data/foodDb'
import { restrictionReason } from '../../nutrition/foods'
import { editLine, photoLines, photoTotal, type PhotoLine } from '../../nutrition/photo'
import { Link } from 'react-router-dom'
import { AI_SETTINGS_PATH, photoForVision, recognisePhoto, VISION_AVAILABLE } from '../../services/vision'
import { useStore } from '../../store/useStore'
import type { Meal } from '../../types'
import { Button, Chip, NumberInput, inputClass } from '../ui'
import { CameraCapture } from './CameraCapture'

const MEALS: Meal[] = ['Breakfast', 'Lunch', 'Snack', 'Dinner']
const FOODS = [...FOOD_DB].sort((a, b) => a.name.localeCompare(b.name))

export function PhotoMeal({ date, onDone }: { date: string; onDone: () => void }) {
  const { profile, nutritionPrefs, customFoods, addFood } = useStore()
  const [photo, setPhoto] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [needsConsent, setNeedsConsent] = useState(false)
  const [checkedLines, confirmLines] = useState<PhotoLine[] | null>(null)
  const [lines, setLines] = useState<PhotoLine[]>([])
  const [meal, setMeal] = useState<Meal>(() => { const h = new Date().getHours(); return h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 19 ? 'Snack' : 'Dinner' })
  const [adding, setAdding] = useState('')

  const take = async (blob: Blob, local?: import('../../vision/food').FoodBoxes) => {
    setNote(null)
    let image: string
    try { image = await photoForVision(blob) } catch { setNote('That file couldn’t be read as a photo.'); return }
    setPhoto(image)
    setNeedsConsent(false)
    if (local) {
      setLines(photoLines(groupFrame(local)))
      setNote(local.length ? 'On-device suggestions. Correct each food and standard serving before logging.' : 'No supported items found. Add foods below or retake in photo mode.')
      return
    }
    if (!VISION_AVAILABLE) { setNote('Photo recognition is only on the friends’ site. Add what’s on the plate below; the photo stays on this device.'); return }
    setBusy(true)
    const r = await recognisePhoto('meal', image).finally(() => setBusy(false))
    if (!r.ok) { setNote(r.reason); setNeedsConsent(r.code === 'no_consent'); return }
    setLines(photoLines(r.items))
    if (!r.items.length) setNote('No food was recognised. Add what’s on the plate below.')
  }

  const total = photoTotal(lines)
  const needsReview = lines.some(l => l.seen) && checkedLines !== lines
  const loggable = lines.filter((l) => l.food && l.nutrients)
  const log = () => {
    for (const l of loggable) {
      const n = l.nutrients!
      addFood({ date, meal, name: l.food!.name, serving: `${l.grams} g, photo estimate`, qty: 1, kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat, foodKey: l.food!.id, ...(n.fibre !== undefined && { fibre: n.fibre }) })
    }
    onDone()
  }

  if (!photo) return <>{note && <p role="alert">{note}</p>}<CameraCapture hint="Fit the whole plate inside the circle, from above" onPhoto={take} /></>

  return (
    <div className="space-y-4" data-testid="photo-meal">
      <div className="relative overflow-hidden rounded-3xl">
        <img src={photo} alt="Your meal" className="max-h-72 w-full object-cover" />
        {/* Labels over the photo, like a viewfinder overlay. The model gives no positions, so they sit along the bottom. */}
        <div className="absolute inset-x-2 bottom-2 flex flex-wrap gap-1.5">
          {lines.map((l, i) => (
            <span key={i} className="rounded-full bg-ink/80 px-2.5 py-1 text-xs font-bold text-chalk backdrop-blur">
              {l.food?.name ?? (l.seen || '?')}{l.nutrients ? ` · ≈${Math.round(l.nutrients.kcal)} kcal` : ' · ?'}
            </span>
          ))}
        </div>
        {busy && <div className="absolute inset-0 grid place-items-center bg-ink/60"><Loader2 className="animate-spin" size={32} aria-label="Looking at the photo" /></div>}
      </div>
      {lines.length > 0 && (
        <div className="grid grid-cols-4 gap-2 rounded-2xl bg-raised p-3 text-center" data-testid="photo-summary">
          <div><p className="display text-3xl text-lime">{total.kcal}</p><p className="text-xs font-bold text-fog">≈ kcal</p></div>
          {([['Protein', total.protein], ['Carbs', total.carbs], ['Fat', total.fat]] as const).map(([k, v]) => (
            <div key={k}><p className="display text-2xl">{Math.round(v)} g</p><p className="text-xs font-bold text-fog">{k}</p></div>
          ))}
        </div>
      )}
      {note && <p className="rounded-2xl border border-line p-3 text-sm text-fog" role="status">{note}</p>}
      {note && needsConsent && <Link to={AI_SETTINGS_PATH} className="mt-2 inline-flex items-center rounded-full bg-lime px-4 py-2 text-sm font-extrabold text-ink" data-testid="turn-on-ai">Review sharing permission</Link>}

      <ul className="space-y-3">
        {lines.map((l, i) => {
          const warn = l.food && restrictionReason(l.food.id, profile!.diet, nutritionPrefs, customFoods)
          return (
            <li key={i} className="rounded-2xl bg-raised p-3">
              <div className="flex items-center gap-2">
                <select aria-label={`Food ${i + 1}`} className={`${inputClass} flex-1`} value={l.food?.id ?? ''}
                  onChange={(e) => setLines(lines.map((x, j) => (j === i ? editLine(x, { foodId: e.target.value }) : x)))}>
                  {!l.food && <option value="">Pick a food for “{l.seen}”</option>}
                  {FOODS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
                <button type="button" aria-label={`Remove ${l.food?.name ?? (l.seen || `food ${i + 1}`)}`} className="grid size-10 place-items-center text-fog" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
              </div>
              <div className="mt-2 flex items-center gap-3 text-sm">
                <div className="w-24"><NumberInput label={`Grams of ${l.food?.name ?? l.seen}`} value={l.grams} min={1} max={2000} className="text-center"
                  onChange={(g) => setLines(lines.map((x, j) => (j === i ? editLine(x, { grams: g }) : x)))} /></div>
                <span className="text-fog">g</span>
                <span className="ml-auto font-bold">{l.nutrients ? `≈ ${Math.round(l.nutrients.kcal)} kcal` : '—'}</span>
              </div>
              {l.seen && <p className="mt-1 text-xs text-fog">{l.food ? `Seen as “${l.seen}”, ${l.confidence} confidence. Check the food and amount.` : `“${l.seen}” isn’t in the food table yet. Pick the closest food, or remove it.`}</p>}
              {warn && <p className="mt-1 text-xs text-ember">{warn}</p>}
            </li>
          )
        })}
      </ul>

      <div className="flex gap-2">
        <select aria-label="Add a food" className={`${inputClass} flex-1`} value={adding} onChange={(e) => setAdding(e.target.value)}>
          <option value="">Add a food…</option>
          {FOODS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <Button variant="ghost" disabled={!adding} onClick={() => {
          const f = foodById(adding)
          // Added by hand: no "seen as" note, since the photo model didn't name it.
          if (f) setLines([...lines, { ...photoLines([{ name: f.name, grams: f.portions[0].grams, confidence: 'high' }])[0], seen: '' }])
          setAdding('')
        }}><Plus size={15} /> Add</Button>
      </div>

      <div className="rounded-2xl border border-lime/40 p-3" data-testid="photo-total">
        <p className="display text-3xl">≈ {total.kcal} kcal</p>
        <p className="text-sm text-fog">P {total.protein} g · C {total.carbs} g · F {total.fat} g</p>
        <p className="mt-1 text-xs text-fog">Check the estimated food and weight before logging. Calories use approximate catalogue values. Oil, ghee and sauces are easy to miss.</p>
      </div>

       {lines.some(l => l.seen) && <label className="block"><input type="checkbox" checked={!needsReview} onChange={e=>confirmLines(e.target.checked ? lines : null)} /> I checked the foods and portions against my meal.</label>}
      <div className="flex flex-wrap gap-2">{MEALS.map((m) => <Chip key={m} active={m === meal} onClick={() => setMeal(m)}>{m}</Chip>)}</div>
      <div className="flex gap-2">
        <Button variant="ghost" onClick={() => { setPhoto(null); setLines([]); setNote(null) }}><RotateCcw size={15} /> Retake</Button>
        <Button className="flex-1" disabled={needsReview || !loggable.length || busy || loggable.length !== lines.length} onClick={log}>Log {loggable.length} item{loggable.length === 1 ? '' : 's'} to {meal}</Button>
      </div>
    </div>
  )
}
