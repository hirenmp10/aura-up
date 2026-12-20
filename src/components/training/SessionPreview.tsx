import { groupLabels } from '../../engine/workouts'
import { ChevronDown, ScanLine, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { specForExercise } from '../../vision/exercises'
import { exerciseById } from '../../data/exercises'
import { constraintsFor } from '../../engine/generator'
import { editExercise, removeExercise, substitutes, swapExercise } from '../../engine/modify'
import { AREA_LABELS, type PlannedSession } from '../../engine/types'
import { useStore } from '../../store/useStore'
import { ExerciseDetail } from '../ExerciseDetail'
import { Stepper, cx, inputClass } from '../ui'
import type { Training } from './useTraining'

export const prescription = (p: { exerciseId: string; sets: number; reps: number; weightKg: number }) => {
  const m = exerciseById(p.exerciseId).measure
  return `${p.sets} × ${p.reps}${m === 'reps' ? '' : ` ${m}`}${p.weightKg ? ` @ ${p.weightKg} kg` : ''}`
}

/** Full session with warm-up and cooldown. Editable when `date` is given. */
export function SessionPreview({ session, t, date }: { session: PlannedSession; t: Training; date?: string }) {
  const [open, setOpen] = useState<string | null>(null)
  const constraints = date ? constraintsFor(t.input, date) : t.constraints
  const save = (s: PlannedSession) => date && useStore.getState().setDaySession(date, s)
  const drills = (title: string, list: PlannedSession['warmup']) => (
    <div>
      <h3 className="mb-1 text-xs font-bold uppercase tracking-wider text-lime">{title}</h3>
      <ul className="text-sm text-fog">{list.map((d) => <li key={d.name}>{d.name} · {d.minutes} min</li>)}</ul>
    </div>
  )

  const groups = groupLabels(session.exercises)
  return (
    <div className="space-y-4">
      <p className="text-sm font-bold text-fog">About {session.minutes} min · {session.muscles.join(', ') || 'Rest'}{constraints.areas.size > 0 && ` · avoiding ${[...constraints.areas].map((a) => AREA_LABELS[a].toLowerCase()).join(', ')}`}</p>
      {session.notes.map((n) => <p key={n} className="rounded-xl bg-raised px-3 py-2 text-sm">{n}</p>)}
      {drills('Warm-up', session.warmup)}
      <ul className="space-y-2">
        {session.exercises.map((p, i) => {
          const e = exerciseById(p.exerciseId)
          const group = groups[i]
          const expanded = open === p.exerciseId
          const options = expanded ? substitutes(p.exerciseId, constraints, session.exercises.map((x) => x.exerciseId)) : []
          return (
            <li key={p.exerciseId} className={cx('rounded-2xl border p-3', expanded ? 'border-lime/60' : 'border-line')}>
              <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : p.exerciseId)} className="flex w-full items-center justify-between gap-3 text-left">
                <span>{group && <span className="block text-[10px] font-bold uppercase tracking-wider text-lime">{group}</span>}<span className="block font-bold">{e.name}</span><span className="text-xs text-fog">{prescription(p)} · {session.exercises[i + 1]?.linked ? 'straight into the next' : `rest ${p.restSec}s`}</span></span>
                <ChevronDown size={18} className={cx('shrink-0 text-fog transition', expanded && 'rotate-180')} />
              </button>
              {expanded && (
                <div className="mt-3 space-y-3 border-t border-line pt-3">
                  <p className="text-sm"><b>Why this one: </b>{p.why}</p>
                  {specForExercise(p.exerciseId) && (
                    <Link to={`/live?exercise=${p.exerciseId}`} className="flex items-center gap-1.5 text-sm font-bold text-lime"><ScanLine size={14} /> Track with camera</Link>
                  )}
                  {date && (
                    <>
                      <div className="flex items-center justify-between text-sm font-bold">Sets <Stepper label="sets" value={p.sets} min={1} max={5} onChange={(sets) => save(editExercise(session, p.exerciseId, { sets }))} /></div>
                      <div className="flex items-center justify-between text-sm font-bold">{e.measure === 'reps' ? 'Reps' : e.measure === 'sec' ? 'Seconds' : 'Minutes'} <Stepper label="reps" value={p.reps} min={1} max={90} onChange={(reps) => save(editExercise(session, p.exerciseId, { reps }))} /></div>
                      <select aria-label={`Replace ${e.name}`} className={inputClass} value="" onChange={(ev) => { save(swapExercise(session, p.exerciseId, ev.target.value, t.input, constraints)); setOpen(null) }}>
                        <option value="" disabled>{options.length ? 'Replace with…' : 'No safe alternative available'}</option>
                        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                      </select>
                      <button type="button" onClick={() => save(removeExercise(session, p.exerciseId))} className="flex items-center gap-1.5 text-sm font-bold text-ember"><Trash2 size={14} /> Remove</button>
                    </>
                  )}
                  <details><summary className="cursor-pointer text-sm font-bold text-lime">How to do it</summary><div className="mt-2"><ExerciseDetail exercise={e} /></div></details>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {drills('Cooldown', session.cooldown)}
    </div>
  )
}
