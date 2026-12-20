import { Link } from 'react-router-dom'
import { exerciseById } from '../../data/exercises'
import { guidance } from '../../engine/review'
import { todayKey } from '../../lib/date'
import { trainingInput } from '../../store/training'
import { useStore } from '../../store/useStore'
import { feelings, type PracticeNote } from '../../types'
import { Card, inputClass } from '../ui'

export function WorkoutReview({id}:{id:string}) {
  const state = useStore()
  const log = state.workouts.find(w=>w.id===id && !w.demo)
  const input = trainingInput(state,todayKey())
  if (!input || !log) return null
  const review = guidance(log,input)
  const rate = (exercise:string, patch:Partial<PracticeNote>) => state.update(d=>({
    workouts:d.workouts.map(w=>w.id!==id ? w : {...w,practice:{...w.practice,[exercise]:{...w.practice?.[exercise],...patch}}}),
  }))
  return <Card className="mt-5 space-y-3 text-left text-sm">
    <h2 className="display text-2xl">Your session review</h2>
    <p>{review.suggestion}</p>
    <p className="text-xs text-fog">Optional feedback saves on this device. Control is your own assessment. With consent and personalisation, Coach can share these ratings.</p>
    {review.facts.map((f,i)=>{
      const e = exerciseById(f.id)
      const name = e?.name ?? 'Unknown movement'
      const fields = [
        ['feeling','Difficulty',feelings],
        ['control','Control',['Controlled','Unsteady']],
        ['assistance','Assistance',['Band','Machine','Partner','Other']],
      ] as const
      return <div key={i} className="rounded-xl bg-raised p-3">
        <b>{name}</b>
        <p>{f.sets} sets · {f.total} {f.unit} · best set {f.best} {f.unit}</p>
        <p className="text-fog">{f.previousBest === null ? 'No comparable earlier day' : `Previous best set on a comparable day · ${f.previousBest} ${f.unit}`}{f.newBest && ' · New personal best'}</p>
        <details><summary className="my-2 cursor-pointer font-bold text-lime">Rate this movement{f.feeling && ' · '+f.feeling}</summary>
          {fields.map(([key,label,choices])=><label key={key} className="block py-1">{label}
            <select aria-label={name+' '+label} className={inputClass} value={f[key] ?? ''}
              onChange={event=>rate(f.id,{[key]:event.target.value || undefined})}>
              <option value="">Unreported</option>
              {choices.map(v=><option key={v}>{v}</option>)}
            </select></label>)}
        </details>
      </div>
    })}
    {!!log.skippedIds?.length && <p>No sets recorded · {log.skippedIds.map(x=>exerciseById(x)?.name ?? 'Unknown movement').join(', ')}</p>}
    <Link className="block font-bold text-lime" to="/coach?review=last">Review my latest workout with Coach →</Link>
    <p className="text-xs text-fog">Review the question and press Send. Nothing is sent automatically.</p>
  </Card>
}
