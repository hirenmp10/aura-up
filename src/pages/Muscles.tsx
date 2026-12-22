import { useState } from 'react'
import { Link } from 'react-router-dom'
import { LimitNote, useConstraints } from '../components/LimitNote'
import { mapSets, trainingOverlay } from '../engine/muscleMap'
import { FRONT, BACK, MuscleMap } from '../components/MuscleMap'
import { Card, Chip, DemoBanner, Empty, PageHeader, Segmented } from '../components/ui'
import { EXERCISES, exerciseById, isCustomId } from '../data/exercises'
import { GROUP_IDS, MUSCLE_GROUPS, musclesFor } from '../data/muscles'
import { isAllowed } from '../engine/constraints'
import { RECOVERY_COLOR, RECOVERY_LABEL, RECOVERY_NOTE, recoveryMap, trainNext } from '../engine/recovery'
import { currentSoreness, muscleStats } from '../engine/strength'
import { toUnit } from '../lib/calc'
import { dayLabel, todayKey } from '../lib/date'
import { useStore } from '../store/useStore'
import type { MuscleGroup } from '../types'

const SORENESS = ['None', 'Slight', 'Moderate', 'Sore', 'Very sore']

export default function Muscles() {
  const { workouts, soreness, customExercises, profile, update } = useStore()
  const today = todayKey()
  const [side, setSide] = useState<'front' | 'back'>('front')
  const [selected, setSelected] = useState<MuscleGroup | null>(null)
  const [view, setView] = useState<'training' | 'recovery'>('training')
  const stats = muscleStats(workouts, today)
  const recovery = recoveryMap(workouts, soreness, today)
  const next = trainNext(workouts, soreness, today)
  const [filter, setFilter] = useState('')
  const week = mapSets(workouts, today)
  const ids = [...new Set(week.map(row => row.exercise))]
  const active = ids.includes(filter) ? filter : ''
  const rows = active ? week.filter(row => row.exercise === active) : week
  const { intensity, colors: assists, main, supporting } = trainingOverlay(rows)
  const colors = view === 'recovery' ? Object.fromEntries(GROUP_IDS.map((g) => [g, RECOVERY_COLOR[recovery[g].state]])) : assists
  const selectGroup = (g: MuscleGroup) => {
    setSelected(g)
    if (!(side === 'front' ? FRONT : BACK).some(([id]) => id === g)) setSide(side === 'front' ? 'back' : 'front')
  }
  const rec = selected && recovery[selected]
  const unit = profile!.unit
  const stat = selected && stats[selected]
  const sore = selected && currentSoreness(soreness, selected, today)
  const constraints = useConstraints()
  const relevant = selected
    ? [...customExercises.filter((c) => !c.archived).map((c) => c.id), ...EXERCISES.map((e) => e.id)].filter((id) => musclesFor(id).primary.includes(selected))
    : []
  const exercises = relevant.filter((id) => isAllowed(exerciseById(id), constraints))
  const mineHeldBack = relevant.filter((id) => isCustomId(id) && !exercises.includes(id))

  const report = (level: number) =>
    update((d) => ({ soreness: [...d.soreness.filter((s) => !(s.date === today && s.muscle === selected)), { date: today, muscle: selected!, level }].slice(-500) }))

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader eyebrow="Training" title="Muscle map" />
      <DemoBanner />
      <div className="grid grid-cols-2 gap-2">
        <Segmented id="side" options={['front', 'back'] as const} value={side} onChange={v => { setSide(v); setSelected(null) }} />
        <Segmented id="view" options={['training', 'recovery'] as const} value={view} onChange={setView} />
      </div>
      <Card className="mt-4">
        {view === 'training' && <>
          <label className="block text-xs font-bold text-fog">Completed sets · last 7 days
            <select className="mt-1 block w-full rounded-xl border border-line bg-raised p-3 text-sm text-chalk"
              value={active} onChange={e => { setFilter(e.target.value); setSelected(null) }}>
              <option value="">All exercises</option>
              {ids.map(id => <option key={id} value={id}>{exerciseById(id).name}</option>)}
            </select>
          </label>
          <div className="mt-3 flex flex-wrap justify-center gap-4 text-xs font-bold">
            <span className="text-lime">● Main</span><span className="text-[#70b6db]">● Assisting only</span>
            <span className="text-fog">○ No sets</span>
          </div>
        </>}
        <MuscleMap side={side} intensity={intensity} selected={selected} onSelect={setSelected} colors={colors} />
        {view === 'training'
          ? <div className="mt-2 space-y-2 text-center text-xs text-fog" aria-live="polite">
              {!rows.length ? <p>Finish and save a set to see it here.</p> : <>
                <p>Brighter green means more main sets. Tap a group to see what counted.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {GROUP_IDS.filter(g => main.has(g) || supporting.has(g)).map(g =>
                    <button key={g} onClick={() => selectGroup(g)} className="rounded-xl bg-raised px-3 py-2">
                      {MUSCLE_GROUPS[g]} <strong className={main.has(g) ? 'text-lime' : 'text-[#70b6db]'}>{main.get(g) ?? 'assist'}</strong>
                    </button>)}
                  {!main.size && !supporting.size && <span>No mapped groups for these movements.</span>}
                </div>
              </>}
              {selected && <div className="rounded-xl bg-raised p-3 text-left">
                <strong className="text-chalk">{MUSCLE_GROUPS[selected]} · {active ? exerciseById(active).name : 'All exercises'}</strong>
                {rows.filter(r => r.primary.includes(selected) || r.secondary.includes(selected)).map((r,i) =>
                  <div key={i} className="mt-1 flex justify-between gap-2"><span>{exerciseById(r.exercise).name} · {dayLabel(r.date)}</span><span>{r.sets} × {r.primary.includes(selected) ? 'main' : 'assist'}</span></div>)}
                {!main.has(selected) && !supporting.has(selected) && <p>No matching sets.</p>}
              </div>}
            </div>
          : <>
              <ul className="mt-2 flex flex-wrap justify-center gap-3 text-xs" aria-label="Recovery legend">
                {(['ready', 'recovering', 'rest', 'fresh'] as const).map((s) => (
                  <li key={s} className="flex items-center gap-1.5"><span className="size-3 rounded-full" style={{ background: RECOVERY_COLOR[s] }} />{RECOVERY_LABEL[s]}</li>
                ))}
              </ul>
              <p className="mt-2 text-center text-xs text-fog">{RECOVERY_NOTE}</p>
            </>}
      </Card>
      {next.length > 0 && (
        <p className="mt-3 text-sm" data-testid="train-next"><span className="font-bold">Ready to train:</span> {next.map((g) => MUSCLE_GROUPS[g]).join(', ')}</p>
      )}
      <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto py-1">
        {GROUP_IDS.map((g) => <Chip key={g} active={g === selected} onClick={() => selectGroup(g)}>{MUSCLE_GROUPS[g]}</Chip>)}
      </div>

      {!selected || !stat ? <div className="mt-4"><Empty>Tap a muscle to see your training for it.</Empty></div> : (
        <Card className="mt-4">
          <h2 className="display text-3xl">{MUSCLE_GROUPS[selected]}</h2>
          {rec && (
            <div className="mt-2 rounded-2xl bg-raised p-3" data-testid="recovery">
              <div className="flex items-center justify-between text-sm font-bold">
                <span className="flex items-center gap-2"><span className="size-3 rounded-full" style={{ background: RECOVERY_COLOR[rec.state] }} />{RECOVERY_LABEL[rec.state]}</span>
                {rec.state !== 'fresh' && <span className="tabular-nums">{rec.percent}% · {rec.hoursLeft ? `about ${rec.hoursLeft} h to go` : 'ready'}</span>}
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink"><div className="h-full rounded-full" style={{ width: `${rec.percent}%`, background: RECOVERY_COLOR[rec.state] }} /></div>
              <p className="mt-1 text-xs text-fog">Estimated recovery. {RECOVERY_NOTE}</p>
            </div>
          )}
          {view === 'training' && active && <p className="mb-2 text-xs text-fog">Weekly totals below include all exercises.</p>}
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
            {[
              ['Main sets, last 7 days', String(stat.primarySets)],
              ['All sets incl. assisting', String(stat.weeklySets)],
              ['Volume, last 7 days', stat.weeklyVolumeKg ? `${Math.round(toUnit(stat.weeklyVolumeKg, unit)).toLocaleString()} ${unit}` : 'No weighted sets'],
              ['Days per week (4-week average)', String(stat.daysPerWeek)],
              ['Last trained', stat.lastTrained ? dayLabel(stat.lastTrained) : 'Not recorded'],
            ].map(([k, v]) => (
              <div key={k} className="rounded-2xl bg-raised p-3"><dt className="text-xs text-fog">{k}</dt><dd className="display text-2xl">{v}</dd></div>
            ))}
          </dl>
          <p className="mt-1 text-xs text-fog">Sets where this muscle only assists count as half.</p>

          <h3 className="mb-2 mt-5 text-xs font-bold uppercase text-fog">How sore is it today? (your own report)</h3>
          <div className="flex flex-wrap gap-2">
            {SORENESS.map((label, level) => <Chip key={label} active={sore?.date === today && sore.level === level} onClick={() => report(level)}>{label}</Chip>)}
          </div>
          {sore && sore.date !== today && <p className="mt-2 text-sm text-fog">You reported “{SORENESS[sore.level]}” {dayLabel(sore.date).toLowerCase()}.</p>}
          {sore && sore.level >= 3 && <p className="mt-2 text-sm text-ember">Consider training something else today. Sharp or lasting pain is worth showing to a doctor or physiotherapist.</p>}

          <h3 className="mb-2 mt-5 text-xs font-bold uppercase text-fog">Recent training</h3>
          {!stat.recent.length && <p className="text-sm text-fog">Nothing logged yet.</p>}
          <ul className="space-y-1 text-sm">
            {stat.recent.map((r, i) => <li key={i} className="flex justify-between gap-2"><span>{exerciseById(r.exerciseId).name}</span><span className="text-fog">{r.sets} sets · {dayLabel(r.date)}</span></li>)}
          </ul>

          <h3 className="mb-2 mt-5 text-xs font-bold uppercase text-fog">Suggested exercises</h3>
          {!exercises.length && <p className="text-sm text-fog">{relevant.length ? 'None of the exercises for this muscle match your current limits and equipment.' : 'No exercise in the library mainly trains this. You can add your own.'}</p>}
          <ul className="flex flex-wrap gap-2 text-sm">
            {exercises.map((id) => <li key={id} className="rounded-full border border-line px-3 py-1">{exerciseById(id).name}</li>)}
          </ul>
          {mineHeldBack.length > 0 && (
            <>
              <h3 className="mb-1 mt-4 text-xs font-bold uppercase text-fog">Yours, not suggested</h3>
              <ul className="space-y-1 text-sm">{mineHeldBack.map((id) => <li key={id}>{exerciseById(id).name}<LimitNote id={id} /></li>)}</ul>
            </>
          )}
          <div className="mt-3 flex flex-wrap gap-4">
            <Link to="/builder" className="text-sm font-bold text-lime underline">Build a workout</Link>
            <Link to={`/coach?ask=${encodeURIComponent(`How should I train my ${MUSCLE_GROUPS[selected].toLowerCase()} this week, given my recent training and recovery?`)}`} className="text-sm font-bold text-lime underline">Ask the Coach</Link>
          </div>
        </Card>
      )}
    </div>
  )
}
