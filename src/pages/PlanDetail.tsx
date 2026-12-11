import { ArrowLeft, Check, Play } from 'lucide-react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { Button, Card, Photo, SectionTitle } from '../components/ui'
import { exerciseById } from '../data/exercises'
import { planById } from '../data/plans'
import { useStore } from '../store/useStore'

export default function PlanDetail() {
  const plan = planById(useParams().planId)
  const { activePlanId, session, setActivePlan, startPlanDay } = useStore()
  const navigate = useNavigate()
  if (!plan) return <Navigate to="/workouts" replace />
  const active = plan.id === activePlanId

  return (
    <>
      <Link to="/workouts" className="mb-4 inline-flex items-center gap-2 text-sm font-bold text-fog hover:text-chalk"><ArrowLeft size={16} /> All plans</Link>
      <div className="relative mb-5 flex min-h-60 flex-col justify-end overflow-hidden rounded-3xl p-6">
        <Photo src={plan.image} alt="" className="absolute inset-0" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/60 to-transparent" />
        <div className="relative">
          <h1 className="display text-5xl italic">{plan.name}</h1>
          <p className="mt-1 max-w-md text-chalk/80">{plan.blurb}</p>
          <Button className="mt-4" variant={active ? 'ghost' : 'primary'} disabled={active} onClick={() => setActivePlan(plan.id)}>
            {active ? <><Check size={16} /> Current plan</> : 'Set as my plan'}
          </Button>
        </div>
      </div>
      {session && <p className="mb-4 rounded-2xl border border-line p-3 text-sm text-fog">Finish or discard your current workout before starting another.</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        {plan.days.map((day, i) => (
          <Card key={day.name}>
            <SectionTitle title={`Day ${i + 1} · ${day.name}`} />
            <ul className="mb-4 divide-y divide-line/60">
              {day.items.map((it) => {
                const e = exerciseById(it.exerciseId)
                return (
                  <li key={it.exerciseId} className="flex justify-between gap-3 py-2.5 text-sm">
                    <span className="font-semibold">{e.name}</span>
                    <span className="shrink-0 text-fog">{it.sets} × {it.reps}{e.measure !== 'reps' && ` ${e.measure}`}</span>
                  </li>
                )
              })}
            </ul>
            <Button className="w-full" disabled={!!session} onClick={() => { startPlanDay(plan.id, i); navigate('/session') }}>
              <Play size={15} fill="currentColor" /> Start {day.name}
            </Button>
          </Card>
        ))}
      </div>
    </>
  )
}
