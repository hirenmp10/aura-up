/**
 * The training home and the body-focus workout page: this week's goal, the 30-day challenge in progress, and
 * one-off workouts by body area and level, each started in timed mode.
 */
import { Check, ChevronRight, Clock, Flame, Play } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { MuscleMap } from '../components/MuscleMap'
import { Button, Card, Chip, cx } from '../components/ui'
import { exerciseById } from '../data/exercises'
import { startLevel } from '../engine/personalise'
import { PhotoBg } from '../components/PhotoBg'
import { areaPhoto, pick } from '../data/images'
import { FitCard, fitted, usePersonalFit } from '../components/training/PersonalFit'
import { areaById, FOCUS_AREAS, focusMinutes, focusSession, focusWorkout, REST_SEC, type FocusArea } from '../data/focusWorkouts'
import { combineProgram, COMBO_ID, completedDays, DAYS, nextDay, parseProgramKey, programById, PROGRAM_LEVELS, type ProgramLevel } from '../data/programs'
import { savedParts } from './Program'
import { TodayCard } from '../components/training/TodayCard'
import { useTraining } from '../components/training/useTraining'
import { uid, useStore } from '../store/useStore'

const measureOf = (id: string) => exerciseById(id).measure
const amountLabel = (id: string, n: number, sets = 1) => {
  const m = measureOf(id)
  const amount = m === 'sec' ? `${n} s` : m === 'min' ? `${n} min` : `${n}`
  return sets > 1 ? `${sets} × ${amount}` : m === 'reps' ? `× ${n}` : amount
}
const LEVEL_KEY = 'fitnessapp:focus-level'
const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

function isoDay(d: Date) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** Monday-to-Sunday dates of the current week. */
export function weekDates(today = new Date()): string[] {
  const monday = new Date(today)
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + i); return isoDay(d) })
}

function WeekGoal() {
  const { workouts, profile } = useStore()
  const week = weekDates()
  const trained = new Set(workouts.filter((w) => !w.demo).map((w) => w.date.slice(0, 10)))
  const done = week.filter((d) => trained.has(d)).length
  const goal = Math.max(1, profile?.daysPerWeek ?? 3)
  const today = isoDay(new Date())
  return (
    <Card data-testid="week-goal">
      <div className="flex items-baseline justify-between">
        <h2 className="display text-2xl">Weekly goal</h2>
        <p className="text-sm font-bold"><span className="text-lime">{done}</span>/{goal} days</p>
      </div>
      <ol className="mt-3 grid grid-cols-7 gap-2">
        {week.map((d, i) => (
          <li key={d} className="text-center">
            <p className={cx('text-xs font-bold', d === today ? 'text-lime' : 'text-fog')}>{DAY_LETTERS[i]}</p>
            <span aria-label={`${d}${trained.has(d) ? ', trained' : ''}`} className={cx('mx-auto mt-1 grid size-9 place-items-center rounded-full border text-xs font-extrabold',
              trained.has(d) ? 'border-lime bg-lime text-ink' : d === today ? 'border-lime' : 'border-line')}>
              {trained.has(d) ? <Check size={15} strokeWidth={3} /> : Number(d.slice(8))}
            </span>
          </li>
        ))}
      </ol>
    </Card>
  )
}

function ChallengeCard() {
  const workouts = useStore((s) => s.workouts)
  const last = [...workouts].reverse().map((w) => (!w.demo ? parseProgramKey(w.planId) : null)).find(Boolean)
  const program = last ? (last.id === COMBO_ID ? combineProgram(savedParts()) : programById(last.id)) : null
  if (!last || !program) {
    return (
      <Link to="/workouts?tab=30-day" className="relative isolate block overflow-hidden rounded-3xl border border-lime/30 bg-panel p-5" data-testid="challenge">
        <PhotoBg name={pick('fat-burn')} />
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-br from-lime/25 to-transparent" />
        <div className="relative">
        <p className="text-xs font-extrabold uppercase tracking-widest text-lime">30-day challenge</p>
        <h2 className="display text-3xl italic">Start a 30-day plan</h2>
        <p className="mt-1 text-sm text-fog">Fat burn, abs, arms, face, or all of them combined.</p>
        <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-lime px-4 py-2 text-sm font-extrabold text-ink">Choose a plan <ChevronRight size={15} /></span>
        </div>
      </Link>
    )
  }
  const done = completedDays(workouts, program.id, last.level)
  const training = DAYS - Math.floor(DAYS / program.restEvery)
  const pct = Math.round((done.size / training) * 100)
  const next = nextDay(program, done)
  return (
    <Link to={`/programs/${program.id}`} className="relative isolate block overflow-hidden rounded-3xl border border-lime/30 bg-panel p-5" data-testid="challenge">
      <PhotoBg name={areaPhoto(program.id)} />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-br from-lime/25 to-transparent" />
      <div className="relative">
      <p className="text-xs font-extrabold uppercase tracking-widest text-lime">Your challenge · <span className="capitalize">{last.level}</span></p>
      <h2 className="display text-3xl italic">{program.name}</h2>
      <p className="mt-1 text-sm text-fog">{training - done.size} training days left</p>
      <div className="mt-3 flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-raised"><div className="h-full bg-lime" style={{ width: `${pct}%` }} /></div>
        <span className="text-sm font-extrabold">{pct}%</span>
      </div>
      <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-lime px-4 py-2 text-sm font-extrabold text-ink"><Play size={14} /> Day {next}</span>
      </div>
    </Link>
  )
}

function TodayPlan() {
  const t = useTraining()
  return <div data-testid="today-plan"><TodayCard t={t} /></div>
}

/** The training home: weekly goal, the challenge in progress, then workouts by body area at the chosen level. */
export function TrainingHome() {
  const [level, setLevelState] = useState<ProgramLevel>(() => {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(LEVEL_KEY) : null
    return PROGRAM_LEVELS.find((l) => l === saved) ?? startLevel(useStore.getState().profile)
  })
  const setLevel = (l: ProgramLevel) => { setLevelState(l); try { localStorage.setItem(LEVEL_KEY, l) } catch { /* storage off */ } }
  return (
    <div className="space-y-4" data-testid="training-home">
      <div className="grid gap-4 md:grid-cols-2"><WeekGoal /><ChallengeCard /></div>
      <TodayPlan />
      <div className="flex flex-wrap items-center gap-2 pt-2">
        <h2 className="display mr-2 text-2xl">Body focus</h2>
        {PROGRAM_LEVELS.map((l) => <Chip key={l} active={l === level} onClick={() => setLevel(l)}><span className="capitalize">{l}</span></Chip>)}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="focus-list">
        {FOCUS_AREAS.map((a) => {
          const w = focusWorkout(a.id, level)!
          const lit = Object.fromEntries(a.groups.map((g) => [g, 1]))
          return (
            <Link key={a.id} to={`/focus/${a.id}/${level}`} className="relative isolate flex items-center gap-3 overflow-hidden rounded-3xl border border-line bg-panel p-4 hover:border-lime/60">
              <PhotoBg name={areaPhoto(a.id)} />
              <div className="relative min-w-0 flex-1">
                <p className="text-xs font-extrabold uppercase tracking-widest text-fog">{level}</p>
                <h3 className="display text-2xl">{a.name}</h3>
                <p className="mt-1 flex gap-3 text-xs font-bold text-fog"><span className="flex items-center gap-1"><Clock size={12} />{focusMinutes(w, measureOf)} min</span><span className="flex items-center gap-1"><Flame size={12} />{w.items.length} exercises</span></p>
              </div>
              <MuscleMap side={a.side} intensity={lit} selected={null} onSelect={() => {}} decorative className="relative h-28 w-16 shrink-0 drop-shadow-[0_2px_8px_rgba(0,0,0,.8)]" />
            </Link>
          )
        })}
      </div>
    </div>
  )
}

/** One body-focus workout: what it involves, then Start in timed mode. */
export default function FocusWorkoutPage() {
  const { area = '', level = '' } = useParams()
  const a = areaById(area)
  const lv = PROGRAM_LEVELS.find((l) => l === level)
  const base = a && lv ? focusWorkout(a.id as FocusArea, lv) : null
  const { session, update, stopRest } = useStore()
  const navigate = useNavigate()
  const { fit, on, setOn } = usePersonalFit(`focus:${area}:`)
  const tailored = fitted((base?.items ?? []).map(([exerciseId, amount, sets = 1]) => ({ exerciseId, amount, sets })), fit)
  const w = base && { ...base, items: tailored.items.map((it) => [it.exerciseId, it.amount, it.sets] as [string, number, number]) }
  const rest = REST_SEC + (fit?.restSec ?? 0)
  if (!a || !w) return <p className="py-20 text-center text-fog">That workout doesn’t exist. <Link to="/workouts" className="underline">See all</Link></p>
  const start = () => {
    stopRest()
    update(() => ({ session: focusSession(w, uid(), Date.now(), rest) }))
    navigate('/session?mode=timed')
  }
  return (
    <div className="mx-auto max-w-2xl">
      <div className="relative isolate -mx-4 mb-4 h-48 overflow-hidden sm:mx-0 sm:rounded-3xl">
        <PhotoBg name={areaPhoto(a.id)} fade="top" />
        <div className="absolute inset-x-4 bottom-4">
          <p className="text-xs font-extrabold uppercase tracking-widest text-lime">Body focus · {w.level}</p>
          <h1 className="display text-5xl">{a.name}</h1>
        </div>
      </div>
      <Card data-testid="focus-workout">
        <div className="flex items-center gap-4">
          <MuscleMap side={a.side} intensity={Object.fromEntries(a.groups.map((g) => [g, 1]))} selected={null} onSelect={() => {}} decorative className="h-40 w-20 shrink-0" />
          <div>
            <p className="flex gap-3 text-sm font-bold text-fog"><span className="flex items-center gap-1"><Clock size={14} />~{focusMinutes(w, measureOf)} min</span><span className="flex items-center gap-1"><Flame size={14} />{w.items.length} exercises</span></p>
            <p className="mt-2 text-sm text-fog">{rest} s rest between sets. Runs in timed mode with a get-ready countdown, timers and a voice coach.</p>
          </div>
        </div>
        <ol className="mt-4 divide-y divide-line">
          {w.items.map(([id, amount, sets = 1], i) => (
            <li key={id} className="flex items-center gap-3 py-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-raised text-xs font-extrabold">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{exerciseById(id).name}</span>
                <span className="block truncate text-xs text-fog">{exerciseById(id).cues[0]}</span>
              </span>
              <span className="text-sm font-extrabold text-lime">{amountLabel(id, amount, sets)}</span>
            </li>
          ))}
        </ol>
        <FitCard fit={fit} changes={tailored.changes} on={on} setOn={setOn} />
        {session && <p className="mt-3 text-sm text-fog">Finish or discard your current workout before starting another.</p>}
        <Button className="mt-4 w-full" disabled={!!session} onClick={start}><Play size={16} /> Start</Button>
      </Card>
    </div>
  )
}
