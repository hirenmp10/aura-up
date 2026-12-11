import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Card, DemoBanner, PageHeader, Segmented, cx, inputClass } from '../components/ui'
import { exerciseById } from '../data/exercises'
import { calendarDays, monthGrid, shiftMonth, weekGrid } from '../engine/calendar'
import { readiness } from '../engine/readiness'
import { moveScheduled, unschedule } from '../engine/workouts'
import { doneSets, toUnit } from '../lib/calc'
import { addDays, dayLabel, fmt, todayKey } from '../lib/date'
import { useStore } from '../store/useStore'

type Day = ReturnType<typeof calendarDays>[number]

/** Colour plus a symbol, so the calendar doesn't rely on colour alone. */
function marks(d: Day) {
  return [
    d.workouts.length && { text: '●', className: 'text-lime', label: 'workout done' },
    d.planned.length && { text: '○', className: 'text-chalk', label: 'workout planned' },
    d.missed.length && { text: '×', className: 'text-ember', label: 'missed' },
    d.records.length && { text: '★', className: 'text-iris', label: 'personal record' },
    d.rest && { text: '–', className: 'text-fog', label: 'rest day' },
  ].filter(Boolean) as { text: string; className: string; label: string }[]
}

export default function CalendarPage() {
  const data = useStore()
  const today = todayKey()
  const [view, setView] = useState<'month' | 'week'>('month')
  const [selected, setSelected] = useState(today)
  const dates = view === 'month' ? monthGrid(selected) : weekGrid(selected)
  const days = calendarDays(data, dates, today)
  const day = days.find((d) => d.date === selected)!
  const step = (by: -1 | 1) => setSelected(view === 'month' ? shiftMonth(selected, by) : addDays(selected, 7 * by))
  const nav = 'grid size-10 place-items-center rounded-full bg-raised'

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader eyebrow="History and plan" title="Calendar" action={<Button variant="ghost" onClick={() => setSelected(today)}>Today</Button>} />
      <DemoBanner />
      <div className="mb-4"><Segmented id="calview" options={['month', 'week'] as const} value={view} onChange={setView} /></div>
      <Card className="!p-3">
        <div className="mb-2 flex items-center justify-between">
          <button type="button" className={nav} aria-label={`Previous ${view}`} onClick={() => step(-1)}><ChevronLeft size={18} /></button>
          <h2 className="display text-2xl">{view === 'month' ? fmt(selected, { month: 'long', year: 'numeric' }) : `Week of ${fmt(dates[0])}`}</h2>
          <button type="button" className={nav} aria-label={`Next ${view}`} onClick={() => step(1)}><ChevronRight size={18} /></button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {weekGrid(today).map((d) => <span key={d} className="text-[11px] font-bold uppercase text-fog">{fmt(d, { weekday: 'narrow' })}</span>)}
          {days.map((d) => (
            <button
              key={d.date} type="button" data-date={d.date} aria-pressed={d.date === selected}
              aria-label={[fmt(d.date, { weekday: 'long', day: 'numeric', month: 'long' }), ...marks(d).map((m) => m.label)].join(', ')}
              onClick={() => setSelected(d.date)}
              className={cx(
                'flex min-h-14 flex-col items-center justify-center rounded-xl border text-sm font-bold',
                d.date === selected ? 'border-lime bg-lime/10' : d.date === today ? 'border-fog' : 'border-transparent',
                view === 'month' && d.date.slice(0, 7) !== selected.slice(0, 7) && 'opacity-35',
              )}
            >
              {Number(d.date.slice(8))}
              <span aria-hidden className="flex h-4 gap-0.5 text-xs leading-4">{marks(d).map((m) => <span key={m.label} className={m.className}>{m.text}</span>)}</span>
            </button>
          ))}
        </div>
        <p className="mt-2 text-center text-xs text-fog">● done · ○ planned · × missed · ★ record · – rest</p>
      </Card>
      <DayDetail key={day.date} day={day} />
    </div>
  )
}

function DayDetail({ day }: { day: Day }) {
  const data = useStore()
  const { update, reschedule, weekPlans, profile } = data
  const today = todayKey()
  const unit = profile!.unit
  const [message, setMessage] = useState('')
  const planDay = weekPlans.flatMap((w) => w.days).find((d) => d.date === day.date)
  const movePlan = day.plan && !day.plan.done && day.date >= today && planDay
  const empty = !day.workouts.length && !day.planned.length && !day.missed.length && !day.rest && day.kcal === null && !day.checkIn && !day.weight

  const move = (id: string, to: string) => {
    const result = moveScheduled(useStore.getState(), id, to, today)
    update(() => result.patch)
    setMessage(result.error ?? `Moved to ${fmt(to)}.`)
  }

  return (
    <Card className="mt-4">
      <h2 className="display mb-3 text-2xl">{dayLabel(day.date)}</h2>
      {message && <p role="status" className="mb-3 text-sm text-lime">{message}</p>}
      {empty && <p className="text-sm text-fog">Nothing recorded or planned.</p>}
      <ul className="space-y-3 text-sm">
        {day.workouts.map((w) => (
          <li key={w.id}>
            <b>✓ {w.name}</b>{w.demo && ' (demo)'}
            <span className="block text-fog">{w.durationMin} min · {doneSets(w)} sets · {w.exercises.map((e, i) => `${i ? (e.linked ? ' + ' : ', ') : ''}${exerciseById(e.exerciseId)?.name}`).join('')}</span>
          </li>
        ))}
        {day.plan && !day.plan.done && (
          <li>
            <b>{day.date < today ? 'Missed' : 'Planned'}: {day.plan.title}</b> <span className="text-fog">(training plan)</span>
            {movePlan && (
              <label className="mt-1 flex items-center gap-2 text-fog">Move to
                <input type="date" className={cx(inputClass, '!w-auto !py-1')} min={today} onChange={(e) => e.target.value && setMessage(reschedule(day.date, e.target.value) ?? `Moved to ${fmt(e.target.value)}.`)} />
              </label>
            )}
          </li>
        )}
        {day.scheduled.filter((s) => !s.done).map((s) => (
          <li key={s.id}>
            <b>{day.date < today ? 'Missed' : 'Scheduled'}: {s.name}</b>
            {day.date >= today && (
              <span className="mt-1 flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-fog">Move to
                  <input type="date" className={cx(inputClass, '!w-auto !py-1')} min={today} onChange={(e) => e.target.value && move(s.id, e.target.value)} />
                </label>
                <button type="button" className="font-bold text-ember underline" onClick={() => update((d) => unschedule(d, s.id))}>Remove</button>
              </span>
            )}
          </li>
        ))}
        {day.rest && <li className="text-fog">Rest day. Recovery is part of training.</li>}
        {day.records.map((r) => (
          <li key={`${r.exerciseId}${r.kind}`}>★ Record: {exerciseById(r.exerciseId)?.name}, {r.kind === 'weight' ? `${toUnit(r.value, unit)} ${unit}` : `${r.value} reps`}</li>
        ))}
        {day.kcal !== null && <li>{data.nutritionPrefs.conditions.includes('eating_disorder') ? 'Food logged' : `Food logged: ${day.kcal} kcal`}</li>}
        {day.checkIn && <li>Check-in: readiness {readiness(day.checkIn).score}/100, slept {Math.round(day.checkIn.sleepHours * 10) / 10} h</li>}
        {day.weight && <li>Weight: {toUnit(day.weight.kg, unit)} {unit}{day.weight.demo && ' (demo)'}</li>}
      </ul>
      {day.date >= today && <Link to="/builder" className="mt-4 inline-block text-sm font-bold text-lime underline">Schedule a workout</Link>}
    </Card>
  )
}
