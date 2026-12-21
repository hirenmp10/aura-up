import { Check, Clock, Flame, Moon, Play } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button, Card, Chip, PageHeader, cx } from '../components/ui'
import { exerciseById } from '../data/exercises'
import { completedDays, DAYS, nextDay, programById, programDay, programSession, PROGRAM_LEVELS, PROGRAMS, type ProgramLevel } from '../data/programs'
import { uid, useStore } from '../store/useStore'

const measureOf = (id: string) => exerciseById(id).measure
const amountLabel = (id: string, n: number) => {
  const m = measureOf(id)
  return m === 'reps' ? `× ${n}` : m === 'sec' ? `${n} s` : `${n} min`
}
const LEVEL_KEY = (id: string) => `fitnessapp:program-level:${id}`

/** Cards for the 30-day programmes, shown on the Workouts page. */
export function ProgramList() {
  const workouts = useStore((s) => s.workouts)
  return (
    <div className="grid gap-4 md:grid-cols-2" data-testid="program-list">
      {PROGRAMS.map((p) => {
        const best = Math.max(...PROGRAM_LEVELS.map((l) => completedDays(workouts, p.id, l).size))
        return (
          <Link key={p.id} to={`/programs/${p.id}`} className="rounded-3xl border border-line bg-panel p-5 hover:border-lime/60">
            <h2 className="display text-3xl italic">{p.name}</h2>
            <p className="mt-1 text-sm text-fog">{p.tagline}</p>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-raised"><div className="h-full bg-lime" style={{ width: `${(best / DAYS) * 100}%` }} /></div>
            <p className="mt-1 text-xs font-bold text-fog">{best ? `${best} days done` : '30 days · 3 levels · timed'}</p>
          </Link>
        )
      })}
    </div>
  )
}

export default function Program() {
  const { id } = useParams()
  const program = programById(id ?? '')
  const { workouts, session, update, stopRest } = useStore()
  const navigate = useNavigate()
  const [level, setLevelState] = useState<ProgramLevel>(() => {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(LEVEL_KEY(id ?? '')) : null
    return PROGRAM_LEVELS.find((l) => l === saved) ?? 'beginner'
  })
  const done = program ? completedDays(workouts, program.id, level) : new Set<number>()
  const [picked, setPicked] = useState<number | null>(null)
  if (!program) return <p className="py-20 text-center text-fog">That programme doesn’t exist. <Link to="/workouts?tab=30-day" className="underline">See all</Link></p>

  const setLevel = (l: ProgramLevel) => { setLevelState(l); setPicked(null); try { localStorage.setItem(LEVEL_KEY(program.id), l) } catch { /* storage off */ } }
  const next = nextDay(program, done)
  const dayNo = picked ?? next
  const day = programDay(program, level, dayNo, measureOf)
  const minutes = Math.max(1, Math.round(day.items.reduce((a, it) => {
    const m = measureOf(it.exerciseId)
    const work = m === 'reps' ? it.amount * 3 : m === 'sec' ? it.amount : it.amount * 60
    return a + it.sets * (work + program.restSec)
  }, 0) / 60))

  const start = () => {
    stopRest()
    const s = programSession(program, level, day, uid(), Date.now())
    update(() => ({ session: s }))
    navigate('/session?mode=timed')
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader eyebrow="30-day programme" title={program.name} />
      <p className="text-fog">{program.tagline}</p>
      <p className="mt-2 rounded-2xl border border-line p-3 text-sm text-fog" data-testid="program-note">{program.note}</p>

      <div className="mt-4 flex flex-wrap gap-2">
        {PROGRAM_LEVELS.map((l) => <Chip key={l} active={l === level} onClick={() => setLevel(l)}><span className="capitalize">{l}</span></Chip>)}
      </div>
      <p className="mt-2 text-sm font-bold">{done.size} of {DAYS - Math.floor(DAYS / program.restEvery)} training days done</p>

      <ol className="mt-3 grid grid-cols-6 gap-2 sm:grid-cols-10" aria-label="Days">
        {Array.from({ length: DAYS }, (_, i) => i + 1).map((d) => {
          const rest = d % program.restEvery === 0
          const finished = done.has(d)
          return (
            <li key={d}>
              <button
                type="button" aria-label={`Day ${d}${rest ? ', rest day' : finished ? ', done' : ''}`} aria-pressed={d === dayNo}
                onClick={() => setPicked(d)}
                className={cx('grid aspect-square w-full place-items-center rounded-xl border text-sm font-extrabold',
                  finished ? 'border-lime bg-lime text-ink' : rest ? 'border-line text-fog' : 'border-line bg-panel',
                  d === dayNo && 'ring-2 ring-lime')}
              >{finished ? <Check size={16} strokeWidth={3} /> : rest ? <Moon size={14} /> : d}</button>
            </li>
          )
        })}
      </ol>

      <Card className="mt-4" data-testid="program-day">
        <div className="flex items-center justify-between gap-2">
          <h2 className="display text-3xl">Day {dayNo}</h2>
          {!day.rest && <p className="flex items-center gap-3 text-sm font-bold text-fog"><span className="flex items-center gap-1"><Clock size={14} />~{minutes} min</span><span className="flex items-center gap-1"><Flame size={14} />{day.items.length} moves</span></p>}
        </div>
        {day.rest
          ? <p className="mt-2 text-fog">Rest day. A walk or light stretching is fine; muscles get stronger while they recover.</p>
          : <>
              <ul className="mt-3 divide-y divide-line">
                {day.items.map((it) => (
                  <li key={it.exerciseId} className="flex items-center justify-between py-2">
                    <span>{exerciseById(it.exerciseId).name}</span>
                    <span className="text-sm font-bold text-fog">{it.sets} × {amountLabel(it.exerciseId, it.amount)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-fog">{program.restSec} s rest between sets. Runs in timed mode; you can switch to logging sets yourself at any time.</p>
              {session && <p className="mt-3 text-sm text-fog">Finish or discard your current workout before starting another.</p>}
              <Button className="mt-4 w-full" disabled={!!session} onClick={start}><Play size={16} /> {done.has(dayNo) ? `Repeat day ${dayNo}` : `Start day ${dayNo}`}</Button>
            </>}
      </Card>
    </div>
  )
}
