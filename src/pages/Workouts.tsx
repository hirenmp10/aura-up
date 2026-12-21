import { Clock, Flame, Play, Plus, Repeat, ScanLine } from 'lucide-react'
import { weekStreak } from '../engine/gamify'
import { fmt, todayKey } from '../lib/date'
import { useCallback, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ModeSession } from '../components/ModeSession'
import { ExerciseBrowser } from '../components/ExerciseBrowser'
import { ExerciseDetail } from '../components/ExerciseDetail'
import { ToolLinks } from '../components/ToolLinks'
import { Button, Photo, Segmented, Sheet } from '../components/ui'
import { PLANS } from '../data/plans'
import { ProgramList } from './Program'
import { TrainingHome } from './Training'
import { CalmHome } from '../components/calm/CalmHome'
import { useStore } from '../store/useStore'
import type { Exercise } from '../types'

export default function Workouts() {
  const [params, setParams] = useSearchParams()
  const tab = (['plans', 'exercises', '30-day', 'calm'] as const).find((t) => t === params.get('tab')) ?? 'training'
  const [open, setOpen] = useState<Exercise | null>(null)
  const state = useStore()
  const { activePlanId, session, startCustom, addExercise } = state
  const name = state.profile?.name ?? ''
  const streak = weekStreak(state, todayKey())
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const navigate = useNavigate()
  const close = useCallback(() => setOpen(null), [])

  return (
    <>
      <header className="mb-5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-fog">{fmt(todayKey(), { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 className="display mt-1 text-3xl leading-none sm:text-5xl">{greeting},<span className="block truncate text-lime sm:inline"> {name}</span></h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link to="/progress" className="flex items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-2 text-sm font-extrabold" aria-label={`${streak} week streak of meeting your training target`}>
            <Flame size={17} className="text-ember" /> {streak} wk
          </Link>
          <Button variant="ghost" aria-label={session ? 'Resume workout' : 'Start an empty workout'} onClick={() => { if (!session) startCustom(); navigate('/session') }}>
            {session ? <Play size={15} /> : <Plus size={15} />}<span className="hidden sm:inline">{session ? 'Resume' : 'Empty workout'}</span>
          </Button>
        </div>
      </header>
      <div className="mb-5 max-w-lg">
        <Segmented id="wtab" options={['training', '30-day', 'calm', 'plans', 'exercises'] as const} labels={{ calm: 'Yoga' }} value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} />
      </div>

      {tab === 'training' ? <TrainingHome /> : tab === 'calm' ? <CalmHome /> : tab === 'plans' ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {PLANS.map((p) => (
            <Link key={p.id} to={`/workouts/${p.id}`} className="group relative flex h-56 flex-col justify-end overflow-hidden rounded-3xl p-5">
              <Photo src={p.image} alt="" className="absolute inset-0 transition duration-500 group-hover:scale-105" />
              <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/60 to-transparent" />
              {p.id === activePlanId && <span className="absolute right-4 top-4 rounded-full bg-lime px-3 py-1 text-xs font-extrabold text-ink">Current plan</span>}
              <div className="relative">
                <h2 className="display text-4xl italic">{p.name}</h2>
                <p className="mt-1 flex flex-wrap gap-x-3 text-xs font-bold capitalize text-chalk/80">
                  <span>{p.level}</span><span>{p.equipment}</span>
                  <span className="flex items-center gap-1"><Repeat size={12} />{p.perWeek}×/week</span>
                  <span className="flex items-center gap-1"><Clock size={12} />{p.minutes} min</span>
                </p>
              </div>
            </Link>
          ))}
        </div>
      ) : tab === '30-day' ? (
        <ProgramList />
      ) : (
        <ExerciseBrowser onSelect={setOpen} />
      )}

      <Sheet open={!!open} onClose={close} title={open?.name ?? ''}>
        {open && (
          <>
            <ExerciseDetail exercise={open} />
            <Button className="mt-6 w-full" onClick={() => { if (session) addExercise(open.id); else startCustom(open.id); navigate('/session') }}>
              <Plus size={16} /> {session ? 'Add to current workout' : 'Start workout with this'}
            </Button>
          </>
        )}
      </Sheet>
      <h2 className="display mb-3 mt-10 text-2xl">More ways to train</h2>
      <ToolLinks />
      <details className="mb-4 rounded-3xl border border-lime/40 bg-panel p-4">
        <summary className="display cursor-pointer text-2xl">Build a session · Beast Mode</summary>
        <ModeSession />
      </details>
      <Link to="/live" className="mb-5 flex items-center gap-4 rounded-3xl border border-lime/40 bg-lime/10 p-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-lime text-ink"><ScanLine size={22} /></span>
        <span>
          <span className="display block text-2xl">Live Trainer</span>
          <span className="block text-sm text-fog">Count reps with your camera, on your device.</span>
        </span>
      </Link>
    </>
  )
}
