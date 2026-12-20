import { motion } from 'framer-motion'
import { Check, Plus, Timer, Trash2, Trophy, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExerciseBrowser } from '../components/ExerciseBrowser'
import { WorkoutReview } from '../components/coach/WorkoutReview'
import { FeedbackForm } from '../components/FeedbackForm'
import { LimitNote } from '../components/LimitNote'
import { useNow } from '../components/RestTimer'
import { Button, Card, NumberInput, ProgressBar, Sheet, cx } from '../components/ui'
import { exerciseById } from '../data/exercises'
import { groupLabels } from '../engine/workouts'
import { doneSets, fromUnit, toUnit, workoutVolume } from '../lib/calc'
import { clock } from '../lib/date'
import { useStore } from '../store/useStore'
import type { WorkoutLog } from '../types'

export default function Session() {
  const { session, profile, addExercise, removeExercise, addSet, removeSet, updateSet, startRest, finishWorkout, discardWorkout } = useStore()
  const [picker, setPicker] = useState(false)
  const [confirm, setConfirm] = useState<'finish' | 'discard' | null>(null)
  const [summary, setSummary] = useState<WorkoutLog | null>(null)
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

  const total = session.exercises.reduce((a, e) => a + e.sets.length, 0)
  const done = doneSets(session)
  const groups = groupLabels(session.exercises)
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
            <p className="flex items-center gap-1.5 text-sm font-bold text-fog"><Timer size={14} /><Elapsed since={session.startedAt} /> · {done}/{total} sets</p>
          </div>
          <Button disabled={!done} onClick={() => (done < total ? setConfirm('finish') : finish())}>Finish</Button>
        </div>
        <ProgressBar value={done} max={total} />
      </div>

      <div className="space-y-4">
        {session.exercises.map((item, ex) => {
          const info = exerciseById(item.exerciseId)
          const tube = info.equipment === 'resistance tube'
          const weighted = !tube && info.equipment !== 'bodyweight'
          const repsLabel = info.measure === 'reps' ? 'Reps' : info.measure === 'sec' ? 'Seconds' : 'Minutes'
          const grid = 'grid grid-cols-[2rem_1fr_1fr_2.75rem_2rem] items-center gap-2'
          return (
            <Card key={`${item.exerciseId}-${ex}`} className={cx('!p-4', groups[ex] && '!border-lime/50')}>
              {groups[ex] && <p className="mb-1 text-xs font-extrabold uppercase text-lime">{groups[ex]} · no rest until the last one</p>}
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="display text-2xl">{info.name}</h2>
                  {tube && <p className="text-xs text-fog">{info.cues.join(' ')}</p>}
                  <LimitNote id={item.exerciseId} />
                </div>
                <button type="button" aria-label={`Remove ${info.name}`} onClick={() => removeExercise(ex)} className="grid size-9 place-items-center text-fog hover:text-ember"><Trash2 size={17} /></button>
              </div>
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
            </Card>
          )
        })}
      </div>

      <Button variant="ghost" className="mt-4 w-full" onClick={() => setPicker(true)}><Plus size={16} /> Add exercise</Button>
      <Button variant="danger" className="mt-3 w-full" onClick={() => setConfirm('discard')}>Discard workout</Button>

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
function Elapsed({ since }: { since: number }) {
  const now = useNow(1000)
  return <span className="tabular-nums">{clock((now - since) / 1000)}</span>
}

function Complete({ log }: { log: WorkoutLog }) {
  const unit = useStore((s) => s.profile!.unit)
  const stats = [
    [log.durationMin, 'minutes'],
    [doneSets(log), 'sets'],
    [Math.round(toUnit(workoutVolume(log), unit)).toLocaleString(), `${unit} volume`],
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
