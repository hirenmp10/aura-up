import { motion } from 'framer-motion'
import { Check, Pause, Play, Plus, Repeat2, SkipForward, Timer, Trash2, Trophy, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ExerciseBrowser } from '../components/ExerciseBrowser'
import { WorkoutReview } from '../components/coach/WorkoutReview'
import { GuidedPlayer } from '../components/training/GuidedPlayer'
import { FeedbackForm } from '../components/FeedbackForm'
import { LimitNote } from '../components/LimitNote'
import { useNow } from '../components/RestTimer'
import { Button, Card, NumberInput, ProgressBar, Segmented, Sheet, cx } from '../components/ui'
import { exerciseById } from '../data/exercises'
import { constraintsFor } from '../engine/generator'
import { activeSeconds, currentIndex, pause, previousPerformance, replaceInSession, resume, sessionReplacements, setNote, setSkipped } from '../engine/player'
import { groupLabels } from '../engine/workouts'
import { doneSets, fromUnit, toUnit, workoutVolume } from '../lib/calc'
import { clock, dayLabel, todayKey } from '../lib/date'
import { trainingInput } from '../store/training'
import { useStore } from '../store/useStore'
import type { Session as ActiveSession, WorkoutLog } from '../types'

/** Applies a pure player transition to the active session. */
const edit = (fn: (s: ActiveSession, now: number) => ActiveSession | null) =>
  useStore.getState().update((d) => {
    const next = d.session && fn(d.session, Date.now())
    return next ? { session: next } : {}
  })

export default function Session() {
  const { session, profile, workouts, addExercise, removeExercise, addSet, removeSet, updateSet, startRest, stopRest, finishWorkout, discardWorkout } = useStore()
  const [picker, setPicker] = useState(false)
  const [swap, setSwap] = useState<number | null>(null)
  const limits = useMemo(() => {
    const input = profile ? trainingInput(useStore.getState(), todayKey()) : null
    return input ? { input, c: constraintsFor(input) } : null
  }, [profile])
  const [confirm, setConfirm] = useState<'finish' | 'discard' | null>(null)
  const [summary, setSummary] = useState<WorkoutLog | null>(null)
  const [params, setParams] = useSearchParams()
  const mode = params.get('mode') === 'timed' ? 'timed' : 'non-timed'
  const setMode = (m: 'timed' | 'non-timed') => setParams(m === 'timed' ? { mode: 'timed' } : {}, { replace: true })
  const unit = profile!.unit
  const closePicker = useCallback(() => setPicker(false), [])
  const closeConfirm = useCallback(() => setConfirm(null), [])

  if (summary) return <Complete log={summary} />
  if (!session) {
    return (
      <div className="py-24 text-center">
        <h1 className="display text-4xl">No active workout</h1>
        <p className="mb-6 mt-2 text-fog">Pick a plan or start an empty session.</p>
        <Link to="/workouts" className="inline-block rounded-full bg-lime px-6 py-3 font-bold text-ink">Browse workouts</Link>
      </div>
    )
  }

  const total = session.exercises.reduce((a, e) => a + (e.skipped ? e.sets.filter((x) => x.done).length : e.sets.length), 0)
  const done = doneSets(session)
  const groups = groupLabels(session.exercises)
  const current = currentIndex(session)
  const paused = !!session.pausedAt
  const options = swap !== null && limits ? sessionReplacements(session, swap, limits.c) : []
  /** Linked exercises are done back to back, so rest only after the last one in the group. */
  const rest = (ex: number) => {
    const item = session.exercises[ex]
    if (!session.exercises[ex + 1]?.linked) startRest(item.restSec ?? profile!.restSeconds)
  }
  const finish = () => {
    setConfirm(null)
    setSummary(finishWorkout())
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="sticky top-0 z-20 -mx-4 mb-4 border-b border-line bg-ink/95 px-4 py-3 backdrop-blur sm:mx-0 sm:px-0">
        <div className="mb-2 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="display truncate text-3xl">{session.name}</h1>
            <p className="flex items-center gap-1.5 text-sm font-bold text-fog"><Timer size={14} /><Elapsed session={session} />{paused && ' · paused'} · {done}/{total} sets</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button variant="ghost" aria-label={paused ? 'Resume workout' : 'Pause workout'} className="!px-3"
              onClick={() => { if (!paused) stopRest(); edit(paused ? resume : pause) }}>{paused ? <Play size={17} /> : <Pause size={17} />}</Button>
            <Button disabled={!done} onClick={() => (done < total ? setConfirm('finish') : finish())}>Finish</Button>
          </div>
        </div>
        <ProgressBar value={done} max={total} />
        <div className="mt-3"><Segmented id="session-mode" options={['non-timed', 'timed'] as const} value={mode} onChange={(m) => { stopRest(); setMode(m) }} /></div>
      </div>

      {mode === 'timed' && <GuidedPlayer onExit={() => setMode('non-timed')} onFinish={finish} />}
      <div className={cx('space-y-4', mode === 'timed' && 'hidden')}>
        {session.exercises.map((item, ex) => {
          const info = exerciseById(item.exerciseId)
          const tube = info.equipment === 'resistance tube'
          const weighted = !tube && info.equipment !== 'bodyweight'
          const repsLabel = info.measure === 'reps' ? 'Reps' : info.measure === 'sec' ? 'Seconds' : 'Minutes'
          const grid = 'grid grid-cols-[2rem_1fr_1fr_2.75rem_2rem] items-center gap-2'
          return (
            <Card key={`${item.exerciseId}-${ex}`} className={cx('!p-4', groups[ex] && '!border-lime/50', ex === current && 'ring-2 ring-lime/60', item.skipped && 'opacity-60')}>
              {ex === current && <p className="mb-1 text-xs font-extrabold uppercase text-lime" data-testid="current-exercise">Now</p>}
              {groups[ex] && <p className="mb-1 text-xs font-extrabold uppercase text-lime">{groups[ex]} · no rest until the last one</p>}
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="display text-2xl">{info.name}</h2>
                  {tube && <p className="text-xs text-fog">{info.cues.join(' ')}</p>}
                  <LimitNote id={item.exerciseId} />
                  <PreviousLine workouts={workouts} exerciseId={item.exerciseId} sessionId={session.id} unit={unit} measure={info.measure} weighted={weighted} />
                </div>
                <button type="button" aria-label={`Remove ${info.name}`} onClick={() => removeExercise(ex)} className="grid size-9 place-items-center text-fog hover:text-ember"><Trash2 size={17} /></button>
              </div>
              <div className="mb-2 flex flex-wrap gap-2">
                <Button variant="ghost" className="!min-h-10 !px-3 text-xs" aria-pressed={!!item.skipped} onClick={() => edit((s, now) => setSkipped(s, ex, !item.skipped, now))}>
                  <SkipForward size={14} /> {item.skipped ? 'Bring back' : 'Skip'}
                </Button>
                {!item.sets.some((x) => x.done) && limits && (
                  <Button variant="ghost" className="!min-h-10 !px-3 text-xs" onClick={() => setSwap(ex)}><Repeat2 size={14} /> Replace</Button>
                )}
              </div>
              {item.skipped ? <p className="text-sm text-fog">Skipped. Unfinished sets won’t be saved.</p> : <>
              <div className={cx(grid, 'mb-1 text-center text-[11px] font-bold uppercase text-fog')}>
                <span>Set</span><span>{weighted ? `Weight (${unit})` : 'Load'}</span><span>{repsLabel}</span><span>Done</span><span />
              </div>
              {item.sets.map((s, i) => (
                <div key={i} className={cx(grid, 'mb-2 rounded-xl p-1 transition-colors', s.done && 'bg-lime/10')}>
                  <span className="display text-center text-xl text-fog">{i + 1}</span>
                  {weighted
                    ? <NumberInput label={`${info.name} set ${i + 1} weight`} value={toUnit(s.weight, unit)} max={2000} className="text-center" onChange={(v) => updateSet(ex, i, { weight: fromUnit(v, unit) })} />
                    : <span className="text-center text-sm text-fog">{tube ? 'Variable' : 'Bodyweight'}</span>}
                  <NumberInput label={`${info.name} set ${i + 1} ${repsLabel}`} value={s.reps} min={1} max={999} className="text-center" onChange={(reps) => updateSet(ex, i, { reps })} />
                  <motion.button
                    type="button" whileTap={{ scale: 0.8 }} aria-pressed={s.done} aria-label={`Mark ${info.name} set ${i + 1} done`}
                    disabled={paused}
                    onClick={() => { updateSet(ex, i, { done: !s.done }); if (!s.done) rest(ex) }}
                    className={cx('grid h-11 place-items-center rounded-xl border', s.done ? 'border-lime bg-lime text-ink' : 'border-line text-fog')}
                  ><Check size={19} strokeWidth={3} /></motion.button>
                  <button type="button" aria-label={`Delete set ${i + 1}`} onClick={() => removeSet(ex, i)} className="grid h-9 place-items-center text-fog hover:text-ember"><X size={15} /></button>
                </div>
              ))}
              {info.measure !== 'reps' && item.sets.some((s) => !s.done) && (() => {
                const next = item.sets.findIndex((s) => !s.done)
                const seconds = item.sets[next].reps * (info.measure === 'min' ? 60 : 1)
                return <SetTimer key={next} set={next + 1} seconds={seconds} onDone={() => { updateSet(ex, next, { done: true }); rest(ex) }} />
              })()}
              <Button variant="ghost" className="mt-1 w-full !min-h-10" onClick={() => addSet(ex)}><Plus size={15} /> Add set</Button>
              </>}
              <details className="mt-2 text-sm" open={!!session.notes?.[item.exerciseId]}>
                <summary className="cursor-pointer text-xs font-bold text-fog">Note{session.notes?.[item.exerciseId] ? '' : ' (optional)'}</summary>
                <textarea aria-label={`${info.name} note`} maxLength={500} rows={2} className="mt-1 w-full rounded-xl border border-line bg-raised p-2"
                  placeholder="Seat height, grip, how it felt…" value={session.notes?.[item.exerciseId] ?? ''}
                  onChange={(e) => edit((s, now) => setNote(s, item.exerciseId, e.target.value, now))} />
              </details>
            </Card>
          )
        })}
      </div>

      <Button variant="ghost" className="mt-4 w-full" onClick={() => setPicker(true)}><Plus size={16} /> Add exercise</Button>
      <Button variant="danger" className="mt-3 w-full" onClick={() => setConfirm('discard')}>Discard workout</Button>

      <Sheet open={swap !== null} onClose={() => setSwap(null)} title="Replace exercise">
        {!options.length && <p className="text-sm text-fog">No safe alternative fits your equipment and limits.</p>}
        <ul className="space-y-2">
          {options.map((o) => (
            <li key={o.id}><Button variant="ghost" className="w-full justify-start" onClick={() => {
              if (swap !== null && limits) edit((s, now) => replaceInSession(s, swap, o.id, limits.input, limits.c, now))
              setSwap(null)
            }}>{o.name} <span className="text-xs text-fog">· {o.equipment}</span></Button></li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-fog">Only alternatives that fit your equipment, injuries and avoided exercises are listed.</p>
      </Sheet>
      <Sheet open={picker} onClose={closePicker} title="Add exercise">
        <ExerciseBrowser mode="add" onSelect={(e) => { addExercise(e.id); setPicker(false) }} />
      </Sheet>
      <Sheet open={!!confirm} onClose={closeConfirm} title={confirm === 'finish' ? 'Finish early?' : 'Discard workout?'}>
        <p className="mb-5 text-fog">
          {confirm === 'finish' ? `${total - done} sets are unchecked and won't be saved.` : 'Nothing from this session will be saved.'}
        </p>
        <div className="flex gap-2">
          <Button variant="ghost" className="flex-1" onClick={closeConfirm}>Keep going</Button>
          {confirm === 'finish'
            ? <Button className="flex-1" onClick={finish}>Finish workout</Button>
            : <Button variant="danger" className="flex-1" onClick={() => { setConfirm(null); discardWorkout() }}>Discard</Button>}
        </div>
      </Sheet>
    </div>
  )
}

/** Countdown for a timed set. Ticks the set off when it reaches zero. */
function SetTimer({ set, seconds, onDone }: { set: number; seconds: number; onDone: () => void }) {
  const [endsAt, setEndsAt] = useState<number | null>(null)
  if (endsAt === null) {
    return <Button variant="ghost" className="mb-1 w-full !min-h-10" onClick={() => setEndsAt(Date.now() + seconds * 1000)}><Timer size={15} /> Time set {set} ({clock(seconds)})</Button>
  }
  return <Running endsAt={endsAt} onDone={onDone} onCancel={() => setEndsAt(null)} />
}

function Running({ endsAt, onDone, onCancel }: { endsAt: number; onDone: () => void; onCancel: () => void }) {
  const now = useNow(250)
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000))
  const finished = left === 0
  useEffect(() => {
    if (finished) onDone()
    // Runs once: the timer is replaced as soon as the set is ticked.
  }, [finished]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div role="timer" className="mb-1 flex items-center justify-between rounded-full bg-raised px-4 py-2">
      <span className="display text-2xl tabular-nums">{clock(left)}</span>
      <button type="button" className="text-sm font-bold underline" onClick={onCancel}>Cancel</button>
    </div>
  )
}

/** Ticks on its own so the whole set list doesn't re-render every second. */
function Elapsed({ session }: { session: ActiveSession }) {
  const now = useNow(1000)
  return <span className="tabular-nums">{clock(activeSeconds(session, now))}</span>
}

/** What the user did last time, from their own real workouts. */
function PreviousLine({ workouts, exerciseId, sessionId, unit, measure, weighted }: {
  workouts: WorkoutLog[]; exerciseId: string; sessionId?: string; unit: 'kg' | 'lb'; measure: 'reps' | 'sec' | 'min'; weighted: boolean
}) {
  const last = previousPerformance(workouts, exerciseId, sessionId)
  if (!last) return <p className="text-xs text-fog">First time logging this one.</p>
  const amount = `${last.best.reps} ${measure === 'reps' ? 'reps' : measure === 'sec' ? 's' : 'min'}`
  const load = weighted && last.best.weight ? ` @ ${Math.round(toUnit(last.best.weight, unit) * 10) / 10} ${unit}` : ''
  return <p className="text-xs text-fog" data-testid="previous">Last time ({dayLabel(last.date)}): {last.sets} sets, best {amount}{load}</p>
}

function Complete({ log }: { log: WorkoutLog }) {
  const { unit, weightKg } = useStore((s) => s.profile!)
  const volume = workoutVolume(log)
  const stats = [
    [log.durationMin, 'minutes'],
    [doneSets(log), 'sets'],
    volume > 0
      ? [Math.round(toUnit(volume, unit)).toLocaleString(), `${unit} volume`]
      // Bodyweight session: a rough energy estimate at about 5 METs (moderate circuit training), shown as approximate.
      : [`≈ ${Math.round(5 * weightKg * (log.durationMin / 60))}`, 'kcal (estimate)'],
  ]
  return (
    <div className="mx-auto max-w-md py-10 text-center">
      <motion.div initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 200 }} className="mx-auto grid size-28 place-items-center rounded-full bg-lime text-ink">
        <Trophy size={52} />
      </motion.div>
      <h1 className="display mt-6 text-5xl italic">Workout complete</h1>
      <p className="mt-2 text-fog">{log.name} is saved to your history.</p>
      <div className="mt-8 grid grid-cols-3 gap-3">
        {stats.map(([v, l], i) => (
          <motion.div key={l} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 + i * 0.1 }} className="rounded-2xl border border-line bg-panel p-4">
            <p className="display text-3xl text-lime">{v}</p><p className="text-xs font-bold text-fog">{l}</p>
          </motion.div>
        ))}
      </div>
      <WorkoutReview id={log.id} />
      <FeedbackForm workoutId={log.id} />
      <div className="mt-8 flex justify-center gap-2">
        <Link to="/"className="rounded-full bg-lime px-6 py-3 text-sm font-bold text-ink">Back home</Link>
        <Link to="/progress" className="rounded-full border border-line px-6 py-3 text-sm font-bold">View progress</Link>
      </div>
    </div>
  )
}
