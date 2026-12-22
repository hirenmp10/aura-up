import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Sparkles } from 'lucide-react'
import type { Dish, Supply } from '../../../cloudflare/coach/recipe'
import { ingredientById } from '../../data/ingredients'
import { pairings } from '../../nutrition/pairings'
import { AI_SETTINGS_PATH, reasonText, requestDish } from '../../services/vision'
import { Button, Card } from '../ui'

export function CreativeCook({pantry, meal, online, onFallback}: {online:boolean; pantry:Supply[]; meal:string; onFallback:(show:boolean)=>void}) {
  const [dish,setDish] = useState<Dish>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const history = useRef<string[]>([])
  const controller = useRef<AbortController | null>(null)
  const attempt = useRef(0)
  useEffect(()=>()=>controller.current?.abort(),[])
  useEffect(()=>{ onFallback(!!error) },[error,onFallback])
  useEffect(()=>{
    if (!online) {
      controller.current?.abort()
      controller.current = null
      setBusy(false)
      setError('')
    }
  },[online])
  async function create() {
    if (!online || busy || !pantry.length) return
    const request = controller.current = new AbortController()
    const {signal} = request
    setBusy(true)
    setError('')
    const timeout = setTimeout(()=>request.abort(),30000)
    try {
      const r = await requestDish({task:'recipe',pantry,meal,style:attempt.current++ % 5,
        pair:pairings.best(pantry.map(p=>p.id)), avoid:history.current},signal)
      if (controller.current !== request) return
      if (signal.aborted) { setError('timeout'); return }
      if (!r.dish) { setError(r.error ?? 'invalid_response'); return }
      history.current = [...history.current,r.dish.title].slice(-6)
      setDish(r.dish)
    } catch { if (controller.current === request) setError(signal.aborted?'timeout':'provider_error') }
    finally { clearTimeout(timeout); if (controller.current === request) setBusy(false) }
  }
  if (!online && !dish) return null
  return <Card>
    {online && <>
    <h3 className="display text-2xl">Kitchen studio</h3>
    <p className="my-2 text-sm text-fog">Online · AI · One serving · {meal} · only the ingredients below and water</p>
    <div className="mb-3 flex flex-wrap gap-2">
      {pantry.map(p=><span key={p.id} className="rounded-xl bg-white/5 px-3 py-2 text-sm">
        {ingredientById(p.id)?.name}{p.count ? ' × '+p.count : ''}{p.grams ? ' · '+p.grams+' g' : ''}
      </span>)}
    </div>
    <Button disabled={busy || !pantry.length} onClick={create}><Sparkles size={17}/>{busy?'Creating…':dish?'Try another idea':'Create recipe'}</Button>
    <p className="mt-2 text-xs text-fog">Sends this list, meal and recent dish titles to Cloudflare AI. Uses one AI request.</p>
    {error && <p role="status" className="mt-2 text-sm">{error==='no_consent' ?
      <Link className="text-lime" to={AI_SETTINGS_PATH}>Review sharing permission for AI recipes</Link> :
      ['paused','quota_exceeded','rate_limited','signed_out','offline'].includes(error) ? reasonText(error) :
      error==='invalid_response' ? 'The AI recipe didn’t match the kitchen checks. Showing local options.'
      : error==='not_configured' ? 'AI cooking is unavailable on this site. Showing local options.'
      : error==='timeout' ? 'AI took too long. Showing local options.'
      : 'The AI service couldn’t complete this request. Showing local options.'}</p>}
    </>}
    {dish && <article aria-live="polite" className="mt-4 space-y-3 border-t border-white/10 pt-4">
      <p className="text-xs font-bold uppercase tracking-wider text-lime">AI recipe · serves 1</p>
      <h3 className="display text-3xl">{dish.title}</h3>
      <ul>{dish.ingredients.map(i=><li key={i.id} className="flex justify-between border-b border-white/10 py-1">
        {ingredientById(i.id)?.name} <strong>{i.grams} g</strong></li>)}</ul>
      <ol className="list-decimal space-y-2 pl-5">{dish.steps.map((s,i)=><li key={i}>{s}</li>)}</ol>
      <p className="text-xs text-fog">Check every step for allergens, available quantities and safe cooking before you start.</p>
    </article>}
  </Card>
}
