import { CalendarClock, Check, Clock, Dumbbell, Play, Shuffle, Timer, BatteryLow } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { exerciseById } from '../../data/exercises'
import { PHOTOS, pick } from '../../data/images'
import { planById } from '../../data/plans'
import { FOCUS_TITLES, generateSession, sessionMuscles } from '../../engine/generator'
import { changeFocus, makeEasier, makeSafe, shorten, withoutEquipment } from '../../engine/modify'
import { nextFreeDay, moveProblem } from '../../engine/schedule'
import type { Focus, PlannedSession } from '../../engine/types'
import { dayLabel } from '../../lib/date'
import { useStore } from '../../store/useStore'
import { Button, Photo, Sheet } from '../ui'
import { SessionPreview } from './SessionPreview'
import type { Training } from './useTraining'

type Panel = 'view' | 'time' | 'change' | 'move' | null

export function TodayCard({ t }: { t: Training }) {
  const [panel, setPanel] = useState<Panel>(null)
  const [message, setMessage] = useState('')
  const close = useCallback(() => setPanel(null), [])
  const active = useStore((s) => s.session)
  const activePlanId = useStore((s) => s.activePlanId)
  const navigate = useNavigate()
  const { session, planned, day, today } = t

  const apply = (next: PlannedSession, text: string) => {
    if (!next.exercises.length) {
      setMessage('No exercises fit that change. Your plan is unchanged. Check the equipment and modes in Workouts.')
      close()
      return
    }
    useStore.getState().setDaySession(today, next)
    setMessage(text)
    close()
  }
  const start = () => {
    if (!active) useStore.getState().startPlanned(session!)
    navigate('/session')
  }
  // Rest days can still be changed into a session.
  const base = () => planned ?? generateSession(t.input, { id: `${today}.extra`, focus: 'full', constraints: t.constraints })

  // On a day off, say what comes next so the dashboard still points somewhere.
  const next = t.plan?.days.find((d) => d.date > today && d.session?.exercises.length)
  const upcoming = next ? ` Next: ${dayLabel(next.date)} · ${next.session!.title}, about ${next.session!.minutes} min.` : ''
  const title = active ? active.name : session ? session.title : t.readiness?.suggestion === 'rest' ? 'Rest today' : day?.type === 'recovery' ? 'Recovery day' : day?.movedTo ? 'Moved' : 'Rest day'
  const sub = session
    ? session.exercises.map((p) => exerciseById(p.exerciseId).name).join(' · ') || 'No matching exercises. Review your equipment and restrictions.'
    : t.readiness?.suggestion === 'rest' ? 'Your check-in suggests taking the day off.'
    : day?.movedTo ? `Today’s session is now on ${dayLabel(day.movedTo)}.`
    : day?.type === 'recovery' ? `An easy walk or gentle stretching helps you recover.${upcoming}` : `Nothing scheduled. Enjoy the break.${upcoming}`

  const plan = planById(activePlanId)
  const quick = [
    { label: 'Less time', icon: Timer, onClick: () => setPanel('time') },
    { label: 'Feeling tired', icon: BatteryLow, onClick: () => apply(makeEasier(base()), 'Made today easier.') },
    { label: 'No equipment', icon: Dumbbell, onClick: () => apply(withoutEquipment(base(), t.input, t.constraints), 'Switched to a no-equipment session.') },
    { label: 'Change workout', icon: Shuffle, onClick: () => setPanel('change') },
    { label: 'Reschedule', icon: CalendarClock, onClick: () => setPanel('move'), disabled: !planned },
  ]
  const moveTargets = t.plan?.days.filter((d) => !moveProblem(t.plan!, today, d.date, t.input.workouts, today)) ?? []
  const unsafe = !!t.checkIn?.redFlag

  return (
    <section className="overflow-hidden rounded-3xl border border-line/70 bg-panel">
      <div className="relative flex min-h-60 flex-col justify-end p-5">
        <Photo src={PHOTOS[pick('today')]} alt="" className="absolute inset-0" />
        <div className="absolute inset-0 bg-gradient-to-t from-panel via-ink/70 to-ink/20" />
        <div className="relative">
          <p className="mb-2 flex items-center gap-2 text-xs font-extrabold uppercase tracking-widest text-lime">
            {t.doneToday ? <><Check size={14} /> Trained today</> : active ? 'Workout in progress' : 'Today’s personalised workout'}
          </p>
          <h2 className="display text-5xl italic">{title}</h2>
          {session && !active && <p className="mt-1 flex items-center gap-1.5 text-sm text-chalk/80"><Clock size={14} /> ~{session.minutes} min · {sessionMuscles(session.exercises).join(', ')}</p>}
          <p className="mt-1 line-clamp-2 text-sm text-fog">{active ? 'Pick up where you left off.' : sub}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {(active || (session && session.exercises.length > 0 && !t.doneToday)) && <Button onClick={start}><Play size={16} fill="currentColor" /> {active ? 'Continue workout' : 'Start workout'}</Button>}
            {session && <Button variant="ghost" onClick={() => setPanel('view')}>View & edit</Button>}
          </div>
        </div>
      </div>
      {!active && !t.doneToday && !unsafe && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto border-t border-line p-3">
          {quick.map(({ label, icon: Icon, onClick, disabled }) => (
            <Button key={label} variant="ghost" className="!min-h-10 shrink-0 !px-4" disabled={disabled} onClick={onClick}><Icon size={15} /> {label}</Button>
          ))}
        </div>
      )}
      {message && <p role="status" className="border-t border-line px-5 py-3 text-sm text-lime">{message}</p>}

      <Sheet open={panel === 'view' && !!session} onClose={close} title={session?.title ?? ''}>
        {session && <SessionPreview session={session} t={t} date={today} />}
      </Sheet>
      <Sheet open={panel === 'time'} onClose={close} title="How long have you got?">
        <div className="grid grid-cols-3 gap-2">
          {[15, 20, 30].map((m) => <Button key={m} variant="ghost" onClick={() => apply(shorten(base(), m), `Trimmed today to about ${m} minutes.`)}>{m} min</Button>)}
        </div>
      </Sheet>
      <Sheet open={panel === 'change'} onClose={close} title="Change today">
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(FOCUS_TITLES) as Focus[]).map((f) => <Button key={f} variant="ghost" onClick={() => apply(changeFocus(base(), f, t.input, t.constraints), `Switched to ${FOCUS_TITLES[f]}.`)}>{FOCUS_TITLES[f]}</Button>)}
        </div>
        {plan && (
          <>
            <p className="mb-2 mt-5 text-xs font-bold uppercase tracking-wider text-fog">From your saved plan: {plan.name}</p>
            <div className="grid grid-cols-2 gap-2">
              {plan.days.map((d) => (
                <Button key={d.name} variant="ghost" onClick={() => {
                  const from = base()
                  const fromPlan = { ...from, title: d.name, notes: [], exercises: d.items.map((i) => ({ exerciseId: i.exerciseId, sets: i.sets, reps: i.reps, restSec: useStore.getState().profile!.restSeconds, weightKg: 0, why: `Part of your saved plan, ${plan.name}.` })) }
                  const safe = makeSafe(fromPlan, t.input, t.constraints)
                  apply(shorten(safe, Math.max(plan.minutes, safe.minutes)), `Switched to ${d.name}.`)
                }}>{d.name}</Button>
              ))}
            </div>
          </>
        )}
      </Sheet>
      <Sheet open={panel === 'move'} onClose={close} title="Move today’s workout">
        {moveTargets.length ? (
          <div className="space-y-2">
            {moveTargets.map((d) => (
              <Button key={d.date} variant="ghost" className="w-full" onClick={() => { const error = useStore.getState().reschedule(today, d.date); setMessage(error ?? `Moved to ${dayLabel(d.date)}.`); close() }}>
                {dayLabel(d.date)}{t.plan && nextFreeDay(t.plan, today, t.input.workouts, today) === d.date ? ' (suggested)' : ''}
              </Button>
            ))}
          </div>
        ) : <p className="text-fog">No free day left this week without crowding your rest. It’s fine to skip this one.</p>}
      </Sheet>
    </section>
  )
}
