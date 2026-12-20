import { ArrowDown, ArrowUp, Copy, Link2, Pencil, Play, Plus, Star, Trash2, X } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ExerciseBrowser } from '../components/ExerciseBrowser'
import { LimitNote } from '../components/LimitNote'
import { Button, Card, Chip, Empty, Field, NumberInput, PageHeader, SectionTitle, Sheet, cx, inputClass } from '../components/ui'
import { exerciseById } from '../data/exercises'
import { GROUP_CATEGORY, GROUP_IDS, MUSCLE_GROUPS } from '../data/muscles'
import { EQUIPMENT_OPTIONS } from '../data/profileDefaults'
import { AREA_LABELS, type Area } from '../engine/types'
import {
  archiveCustomExercise, deleteTemplate, duplicateTemplate, groupLabels, keepGroups, moveItem, newItem, saveCustomExercise, saveTemplate,
  scheduleTemplate, sessionFromLog, sessionFromTemplate, sortTemplates, templateFromLog, templateProblem, toggleFavorite,
} from '../engine/workouts'
import { fromUnit, toUnit } from '../lib/calc'
import { dayLabel, todayKey } from '../lib/date'
import { uid, useStore } from '../store/useStore'
import type { CustomExercise, Experience, Session, WorkoutTemplate } from '../types'

const icon = 'grid size-10 shrink-0 place-items-center rounded-full bg-raised disabled:opacity-30'

export default function Builder() {
  const { templates, workouts, session, customExercises, update } = useStore()
  const [editing, setEditing] = useState<WorkoutTemplate | null>(null)
  const [deleting, setDeleting] = useState<WorkoutTemplate | null>(null)
  const [scheduling, setScheduling] = useState<WorkoutTemplate | null>(null)
  const [exercise, setExercise] = useState<CustomExercise | 'new' | null>(null)
  const [message, setMessage] = useState('')
  const navigate = useNavigate()
  const closeDelete = useCallback(() => setDeleting(null), [])
  const closeSchedule = useCallback(() => setScheduling(null), [])
  const closeExercise = useCallback(() => setExercise(null), [])

  const start = (next: Session) => {
    if (session) return setMessage('Finish or discard your current workout first.')
    update(() => ({ session: next, rest: null }))
    navigate('/session')
  }

  if (editing) {
    return <Editor template={editing} onClose={() => setEditing(null)} onSave={(t) => { update((d) => saveTemplate(d, t)); setEditing(null) }} />
  }

  const recent = workouts.filter((w) => !w.demo).slice(-5).reverse()
  const mine = customExercises.filter((e) => !e.archived)

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader eyebrow="Train" title="My workouts" action={<Button onClick={() => setEditing({ id: `tpl-${uid()}`, name: '', items: [] })}><Plus size={15} /> Create</Button>} />
      {message && <p role="status" className="mb-4 rounded-2xl border border-line p-3 text-sm">{message}</p>}

      <div className="space-y-3">
        {!templates.length && <Empty>No saved workouts yet. Create one, or save a past workout below.</Empty>}
        {sortTemplates(templates).map((t) => (
          <Card key={t.id} className="!p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="display truncate text-2xl">{t.name}</h2>
                <p className="truncate text-sm text-fog">{t.items.map((x) => exerciseById(x.exerciseId).name).join(' · ')}</p>
              </div>
              <button type="button" className={icon} aria-pressed={!!t.favorite} aria-label={`Favourite ${t.name}`} onClick={() => update((d) => toggleFavorite(d, t.id))}>
                <Star size={17} className={cx(t.favorite && 'fill-lime text-lime')} />
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={() => start(sessionFromTemplate(t, uid(), Date.now()))}><Play size={15} /> Start</Button>
              <Button variant="ghost" onClick={() => setScheduling(t)}>Schedule</Button>
              <button type="button" className={cx(icon, 'ml-auto')} aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}><Pencil size={16} /></button>
              <button type="button" className={icon} aria-label={`Duplicate ${t.name}`} onClick={() => update((d) => duplicateTemplate(d, t.id, `tpl-${uid()}`))}><Copy size={16} /></button>
              <button type="button" className={cx(icon, 'text-ember')} aria-label={`Delete ${t.name}`} onClick={() => setDeleting(t)}><Trash2 size={16} /></button>
            </div>
          </Card>
        ))}
      </div>

      <div className="mt-8">
        <SectionTitle title="Repeat a workout" />
        {!recent.length && <Empty>Completed workouts appear here.</Empty>}
        <ul className="space-y-2">
          {recent.map((w) => (
            <li key={w.id} className="flex items-center justify-between gap-2 rounded-2xl border border-line/70 bg-panel p-3">
              <span className="min-w-0"><b className="block truncate">{w.name}</b><span className="text-xs text-fog">{dayLabel(w.date)}</span></span>
              <span className="flex shrink-0 gap-2">
                <Button variant="ghost" onClick={() => { update((d) => saveTemplate(d, templateFromLog(w, `tpl-${uid()}`))); setMessage(`Saved “${w.name}” to your workouts.`) }}>Save</Button>
                <Button onClick={() => start(sessionFromLog(w, uid(), Date.now()))}>Repeat</Button>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-8">
        <SectionTitle title="My exercises" action={<Button variant="ghost" onClick={() => setExercise('new')}><Plus size={15} /> New</Button>} />
        {!mine.length && <Empty>Add exercises that aren’t in the library.</Empty>}
        <ul className="space-y-2">
          {mine.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-2 rounded-2xl border border-line/70 bg-panel p-3">
              <span className="min-w-0 flex-1"><b>{e.name}</b><span className="block text-xs text-fog">{e.muscles.map((m) => MUSCLE_GROUPS[m]).join(', ') || e.muscle}</span><LimitNote id={e.id} /></span>
              <button type="button" className={icon} aria-label={`Edit exercise ${e.name}`} onClick={() => setExercise(e)}><Pencil size={16} /></button>
              <button type="button" className={cx(icon, 'text-ember')} aria-label={`Remove ${e.name}`} onClick={() => update((d) => archiveCustomExercise(d, e.id))}><X size={16} /></button>
            </li>
          ))}
        </ul>
      </div>

      <Sheet open={!!deleting} onClose={closeDelete} title="Delete workout?">
        <p className="mb-5 text-fog">“{deleting?.name}” and its upcoming dates will be removed. Your workout history is kept.</p>
        <div className="flex gap-2">
          <Button variant="ghost" className="flex-1" onClick={closeDelete}>Keep it</Button>
          <Button variant="danger" className="flex-1" onClick={() => { update((d) => deleteTemplate(d, deleting!.id, todayKey())); closeDelete() }}>Delete</Button>
        </div>
      </Sheet>
      <Sheet open={!!scheduling} onClose={closeSchedule} title="Schedule">
        {scheduling && <ScheduleForm template={scheduling} onDone={(text) => { setMessage(text); closeSchedule() }} />}
      </Sheet>
      <Sheet open={!!exercise} onClose={closeExercise} title={exercise === 'new' ? 'New exercise' : 'Edit exercise'}>
        {exercise && <ExerciseForm existing={exercise === 'new' ? undefined : exercise} onDone={closeExercise} />}
      </Sheet>
    </div>
  )
}

function ScheduleForm({ template, onDone }: { template: WorkoutTemplate; onDone: (message: string) => void }) {
  const update = useStore((s) => s.update)
  const [date, setDate] = useState(todayKey())
  const [weeks, setWeeks] = useState(1)
  const [error, setError] = useState('')
  const save = () => {
    const result = scheduleTemplate(useStore.getState(), template.id, date, todayKey(), uid(), weeks)
    if (result.error) return setError(result.error)
    update(() => result.patch)
    onDone(`Added “${template.name}” to your calendar.`)
  }
  return (
    <div className="space-y-4">
      <Field label="Date"><input type="date" className={inputClass} min={todayKey()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Repeat weekly for (weeks)"><NumberInput label="Weeks" value={weeks} min={1} max={12} onChange={setWeeks} /></Field>
      {error && <p role="alert" className="text-sm text-ember">{error}</p>}
      <Button className="w-full" onClick={save}>Add to calendar</Button>
    </div>
  )
}

function ExerciseForm({ existing, onDone }: { existing?: CustomExercise; onDone: () => void }) {
  const update = useStore((s) => s.update)
  const [name, setName] = useState(existing?.name ?? '')
  const [muscles, setMuscles] = useState<CustomExercise['muscles']>(existing?.muscles ?? [])
  const [measure, setMeasure] = useState<CustomExercise['measure']>(existing?.measure ?? 'reps')
  const [equipment, setEquipment] = useState<CustomExercise['equipment']>(existing?.equipment ?? 'bodyweight')
  // null means the question hasn't been answered, which is different from "none of these".
  const [stresses, setStresses] = useState<string[] | null>(existing?.limits?.stresses ?? null)
  const [needs, setNeeds] = useState<string[]>(existing?.limits?.needs ?? [])
  const [level, setLevel] = useState<Experience>(existing?.limits?.level ?? 'beginner')
  const [impact, setImpact] = useState(existing?.limits?.impact ?? false)
  const [error, setError] = useState('')
  const flip = (list: string[], item: string) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item])
  const save = () => {
    const result = saveCustomExercise(useStore.getState(), {
      id: existing?.id ?? `custom-ex-${uid()}`, name, muscles, measure, equipment, muscle: muscles[0] ? GROUP_CATEGORY[muscles[0]] : 'Cardio',
      ...(stresses && { limits: { stresses, needs, level, impact } }),
    })
    if (result.error) return setError(result.error)
    update(() => result.patch)
    onDone()
  }
  const legend = 'mb-2 text-xs font-bold uppercase text-fog'
  return (
    <div className="space-y-4">
      <Field label="Name"><input className={inputClass} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div>
        <p className={legend}>Main muscles (none for cardio)</p>
        <div className="flex flex-wrap gap-2">
          {GROUP_IDS.map((g) => <Chip key={g} active={muscles.includes(g)} onClick={() => setMuscles(muscles.includes(g) ? muscles.filter((x) => x !== g) : [...muscles, g])}>{MUSCLE_GROUPS[g]}</Chip>)}
        </div>
      </div>
      <Field label="Counted in">
        <select className={inputClass} value={measure} onChange={(e) => setMeasure(e.target.value as CustomExercise['measure'])}>
          <option value="reps">Reps</option><option value="sec">Seconds (timed)</option><option value="min">Minutes (timed)</option>
        </select>
      </Field>
      <Field label="Equipment">
        <select className={inputClass} value={equipment} onChange={(e) => setEquipment(e.target.value as CustomExercise['equipment'])}>
          <option value="bodyweight">Bodyweight</option><option value="dumbbells">Dumbbells</option><option value="gym">Gym</option>
        </select>
      </Field>
      <div role="group" aria-label="Areas this exercise loads">
        <p className={legend}>Which of these does it load? (for limit checks)</p>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(AREA_LABELS) as Area[]).map((a) => <Chip key={a} active={!!stresses?.includes(a)} onClick={() => { const next = flip(stresses ?? [], a); setStresses(next.length ? next : null) }}>{AREA_LABELS[a]}</Chip>)}
          <Chip active={stresses?.length === 0} onClick={() => setStresses(stresses?.length === 0 ? null : [])}>None of these</Chip>
        </div>
      </div>
      {stresses ? (
        <>
          <div role="group" aria-label="Equipment this exercise needs">
            <p className={legend}>Equipment it needs (leave empty for none)</p>
            <div className="flex flex-wrap gap-2">
              {EQUIPMENT_OPTIONS.map(([id, label]) => <Chip key={id} active={needs.includes(id)} onClick={() => setNeeds(flip(needs, id))}>{label}</Chip>)}
            </div>
          </div>
          <Field label="Difficulty">
            <select className={inputClass} value={level} onChange={(e) => setLevel(e.target.value as Experience)}>
              <option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="advanced">Advanced</option>
            </select>
          </Field>
          <label className="flex items-center gap-3 text-sm font-bold">
            <input type="checkbox" className="size-4 accent-lime" checked={impact} onChange={(e) => setImpact(e.target.checked)} />
            Involves jumping or hard landings
          </label>
          <p className="text-xs text-fog">The app compares these answers with your settings before suggesting this exercise. It is not a medical safety check.</p>
        </>
      ) : <p className="text-xs text-fog">Until you answer this, the exercise is marked “Not checked”: you can log it, but the app won’t suggest it.</p>}
      {error && <p role="alert" className="text-sm text-ember">{error}</p>}
      <Button className="w-full" onClick={save}>{existing ? 'Save exercise' : 'Add exercise'}</Button>
    </div>
  )
}

function Editor({ template, onSave, onClose }: { template: WorkoutTemplate; onSave: (t: WorkoutTemplate) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(template)
  const [picker, setPicker] = useState(false)
  const unit = useStore((s) => s.profile!.unit)
  const closePicker = useCallback(() => setPicker(false), [])
  const items = draft.items
  const labels = groupLabels(items)
  const problem = templateProblem(draft)
  const set = (next: WorkoutTemplate['items']) => setDraft({ ...draft, items: next })
  const patch = (i: number, p: Partial<WorkoutTemplate['items'][number]>) => set(items.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const circuit = items.length > 2 && items.slice(1).every((x) => x.linked)

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader eyebrow="Builder" title={template.name ? 'Edit workout' : 'New workout'} />
      <Field label="Name"><input className={inputClass} maxLength={60} value={draft.name} placeholder="e.g. Push day" onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
      {items.length > 2 && (
        <div className="mt-3"><Chip active={circuit} onClick={() => set(items.map((x, i) => ({ ...x, linked: !circuit && i > 0 })))}>Circuit: do all back to back</Chip></div>
      )}

      <ol className="mt-4 space-y-3">
        {items.map((x, i) => {
          const info = exerciseById(x.exerciseId)
          const reps = info.measure === 'reps' ? 'Reps' : info.measure === 'sec' ? 'Seconds' : 'Minutes'
          return (
            <li key={`${x.exerciseId}-${i}`}>
              <Card className={cx('!p-4', labels[i] && '!border-lime/50')}>
                {labels[i] && <p className="mb-1 text-xs font-extrabold uppercase text-lime">{labels[i]}</p>}
                <div className="mb-3 flex items-center gap-1">
                  <h2 className="display min-w-0 flex-1 truncate text-2xl">{info.name}</h2>
                  <button type="button" className={icon} aria-label={`Move ${info.name} up`} disabled={!i} onClick={() => set(moveItem(items, i, -1))}><ArrowUp size={16} /></button>
                  <button type="button" className={icon} aria-label={`Move ${info.name} down`} disabled={i === items.length - 1} onClick={() => set(moveItem(items, i, 1))}><ArrowDown size={16} /></button>
                  <button type="button" className={cx(icon, 'text-ember')} aria-label={`Remove ${info.name}`} onClick={() => set(keepGroups(items, (_, j) => j !== i))}><X size={16} /></button>
                </div>
                <div className="mb-2 empty:hidden"><LimitNote id={x.exerciseId} /></div>
                <div className="grid grid-cols-4 gap-2">
                  <Field label="Sets"><NumberInput label={`${info.name} sets`} value={x.sets} min={1} max={20} onChange={(sets) => patch(i, { sets })} /></Field>
                  <Field label={reps}><NumberInput label={`${info.name} ${reps}`} value={x.reps} min={1} max={999} onChange={(v) => patch(i, { reps: v })} /></Field>
                  {info.equipment !== 'resistance tube' && <Field label={unit}><NumberInput label={`${info.name} weight`} value={toUnit(x.weightKg, unit)} max={2000} onChange={(v) => patch(i, { weightKg: fromUnit(v, unit) })} /></Field>}
                  <Field label="Rest s"><NumberInput label={`${info.name} rest seconds`} value={x.restSec} max={900} onChange={(restSec) => patch(i, { restSec })} /></Field>
                </div>
                {i > 0 && (
                  <button type="button" aria-pressed={!!x.linked} onClick={() => patch(i, { linked: !x.linked })} className={cx('mt-3 flex items-center gap-2 text-sm font-bold', x.linked ? 'text-lime' : 'text-fog')}>
                    <Link2 size={15} /> {x.linked ? 'Linked with the exercise above' : 'Superset with the exercise above'}
                  </button>
                )}
              </Card>
            </li>
          )
        })}
      </ol>

      <Button variant="ghost" className="mt-4 w-full" onClick={() => setPicker(true)}><Plus size={16} /> Add exercise</Button>
      {problem && <p className="mt-3 text-sm text-fog">{problem}</p>}
      <div className="mt-3 flex gap-2">
        <Button variant="ghost" className="flex-1" onClick={onClose}>Cancel</Button>
        <Button className="flex-1" disabled={!!problem} onClick={() => onSave(draft)}>Save workout</Button>
      </div>
      <Sheet open={picker} onClose={closePicker} title="Add exercise">
        <ExerciseBrowser mode="add" onSelect={(e) => { set([...items, newItem(e.id)]); setPicker(false) }} />
      </Sheet>
    </div>
  )
}
