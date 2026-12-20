import { mondayOf } from '../../engine/generator'
import { Link } from 'react-router-dom'
import { completed, guidance } from '../../engine/review'
import { labels } from '../../engine/modes'
import { useStore } from '../../store/useStore'
import type { Training } from '../training/useTraining'
import { Button } from '../ui'

export function CoachOverview({t,fill}:{t:Training;fill:(q:string)=>void}) {
  const logs = completed(t.input.workouts,t.today)
  const last = logs.at(-1)
  const days = new Set(logs.filter(w=>w.date>=mondayOf(t.today)).map(w=>w.date)).size
  const review = guidance(last,t.input)
  const mode = t.constraints.training?.modes.map(m=>labels[m]).join(' + ') ?? t.input.profile.location
  const pending = useStore(s=>s.adjustments.filter(a=>a.status==='pending').length)
  return <section className="mb-4 space-y-2 rounded-3xl border border-line bg-panel p-4 text-sm">
    <p className="font-bold text-lime">{mode} · {t.session?.title ?? 'Rest day'}</p>
    {last && <p>Last recorded · {last.date} · {last.durationMin} min · {review.facts.reduce((n,x)=>n+x.sets,0)} sets</p>}
    {last && <p className="text-xs text-fog">{days} days logged this week · {t.input.profile.daysPerWeek} planned</p>}
    <p>{review.suggestion}</p>
    {!!pending && <Link className="block text-lime" to="/">Review suggestions on Home ({pending})</Link>}
    <div className="flex flex-wrap gap-2">
      {last && <Button variant="ghost" onClick={()=>fill('Review my last workout and suggest my next step')}>Review last workout</Button>}
      {!!review.flagged.length && <Button variant="ghost" onClick={()=>fill('Ease the flagged exercises from my last workout')}>Ease flagged exercises</Button>}
      <Button variant="ghost" onClick={()=>fill('I only have 20 minutes')}>Less time</Button>
      {t.session && <Button variant="ghost" onClick={()=>fill('Make it easier')}>Make today easier</Button>}
      <Button variant="ghost" onClick={()=>fill('Show my progress this month')}>Compare 28 days</Button>
      <Link to="/workouts" className="self-center font-bold text-lime">Plan a session →</Link>
    </div>
  </section>
}
