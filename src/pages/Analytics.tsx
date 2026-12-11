import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, DemoBanner, Empty, PageHeader, ProgressBar, SectionTitle, Segmented, inputClass } from '../components/ui'
import { exerciseById } from '../data/exercises'
import { MUSCLE_GROUPS } from '../data/muscles'
import { consistency, personalRecords } from '../engine/analytics'
import { E1RM_SOURCE, exerciseHistory, isPlateau, monthlySummaries, muscleDistribution, weeklySummaries } from '../engine/strength'
import { toUnit } from '../lib/calc'
import { fmt, todayKey } from '../lib/date'
import { useStore } from '../store/useStore'

const axis = { stroke: 'var(--color-fog)', fontSize: 11 }
const tip = { contentStyle: { background: 'var(--color-panel)', border: '1px solid var(--color-line)', borderRadius: 12 } }

function Chart({ data, dataKey, name, type = 'bar' }: { data: object[]; dataKey: string; name: string; type?: 'bar' | 'line' }) {
  const parts = (
    <>
      <CartesianGrid stroke="var(--color-line)" vertical={false} />
      <XAxis dataKey="label" {...axis} />
      <YAxis {...axis} width={44} domain={type === 'line' ? ['auto', 'auto'] : undefined} />
      <Tooltip {...tip} />
    </>
  )
  return (
    <div className="h-48" role="img" aria-label={`${name} chart`}>
      <ResponsiveContainer>
        {type === 'bar'
          ? <BarChart data={data}>{parts}<Bar dataKey={dataKey} name={name} fill="var(--color-lime)" radius={[6, 6, 0, 0]} isAnimationActive={false} /></BarChart>
          : <LineChart data={data}>{parts}<Line dataKey={dataKey} name={name} stroke="var(--color-lime)" strokeWidth={3} isAnimationActive={false} /></LineChart>}
      </ResponsiveContainer>
    </div>
  )
}

export default function Analytics() {
  const { workouts, profile } = useStore()
  const today = todayKey()
  const unit = profile!.unit
  const [range, setRange] = useState<'weekly' | 'monthly'>('weekly')
  const real = workouts.filter((w) => !w.demo)
  const done = [...new Set(real.flatMap((w) => w.exercises.map((e) => e.exerciseId)))].filter(exerciseById)
  const [picked, setPicked] = useState('')
  const exerciseId = done.includes(picked) ? picked : done[0]
  const periods = (range === 'weekly' ? weeklySummaries(workouts, today) : monthlySummaries(workouts, today))
    .map((p) => ({ ...p, label: range === 'weekly' ? fmt(p.start) : fmt(p.start, { month: 'short' }), volume: Math.round(toUnit(p.volumeKg, unit)) }))
  const history = exerciseId ? exerciseHistory(workouts, exerciseId) : []
  const hasEstimate = history.some((p) => p.e1rm !== null)
  const strength = history.map((p) => ({
    label: fmt(p.date),
    value: hasEstimate ? (p.e1rm === null ? null : toUnit(p.e1rm, unit)) : p.topWeightKg ? toUnit(p.topWeightKg, unit) : p.bestReps,
  }))
  const measure = exerciseId ? exerciseById(exerciseId).measure : 'reps'
  const strengthName = hasEstimate ? `Estimated 1RM (${unit})` : history.some((p) => p.topWeightKg) ? `Top weight (${unit})` : measure === 'reps' ? 'Best reps' : `Longest (${measure})`
  const bestEstimate = Math.max(0, ...history.map((p) => p.e1rm ?? 0))
  const records = exerciseId ? personalRecords(workouts).filter((r) => r.exerciseId === exerciseId) : []
  const plateaus = done.filter((id) => isPlateau(exerciseHistory(workouts, id)))
  const distribution = muscleDistribution(workouts, today)
  const weeks = consistency(real, profile!.daysPerWeek, today, 8)

  if (!real.length) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader eyebrow="Progress" title="Strength" />
        <DemoBanner />
        <Empty>Finish a workout to see analytics. Demo data is not included.</Empty>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader eyebrow="Progress" title="Strength" />
      <DemoBanner />
      <Card>
        <SectionTitle title="Exercise" />
        <select aria-label="Exercise" className={inputClass} value={exerciseId} onChange={(e) => setPicked(e.target.value)}>
          {done.map((id) => <option key={id} value={id}>{exerciseById(id).name}</option>)}
        </select>
        <h3 className="mb-2 mt-4 text-sm font-bold">{strengthName}</h3>
        {strength.length > 1 ? <Chart data={strength} dataKey="value" name={strengthName} type="line" /> : <p className="text-sm text-fog">Do this exercise on one more day to see a trend.</p>}
        <dl className="mt-3 space-y-1 text-sm">
          {bestEstimate > 0 && <div className="flex justify-between"><dt>Best estimated 1RM <span className="text-fog">(estimate)</span></dt><dd className="font-bold">{toUnit(bestEstimate, unit)} {unit}</dd></div>}
          {records.map((r) => (
            <div key={r.type} className="flex justify-between">
              <dt>{{ max_weight: 'Heaviest set', max_reps: 'Most reps', max_volume: 'Most volume in a session', longest_duration: 'Longest set' }[r.type]} <span className="text-fog">(recorded)</span></dt>
              <dd className="font-bold">{r.type === 'max_weight' || r.type === 'max_volume' ? `${toUnit(r.value, unit)} ${unit}` : r.type === 'max_reps' ? `${r.value} reps` : `${r.value} ${measure}`}</dd>
            </div>
          ))}
        </dl>
        {hasEstimate && <p className="mt-2 text-xs text-fog">{E1RM_SOURCE} An estimate, not a tested maximum.</p>}
      </Card>

      <Card>
        <SectionTitle title="Summaries" />
        <Segmented id="range" options={['weekly', 'monthly'] as const} value={range} onChange={setRange} />
        <h3 className="mb-2 mt-4 text-sm font-bold">Volume ({unit})</h3>
        <Chart data={periods} dataKey="volume" name={`Volume (${unit})`} />
        <h3 className="mb-2 mt-4 text-sm font-bold">Average session length (minutes)</h3>
        <Chart data={periods} dataKey="avgMinutes" name="Minutes" />
        <table className="mt-4 w-full text-right text-sm">
          <thead className="text-xs text-fog"><tr><th className="text-left">{range === 'weekly' ? 'Week of' : 'Month'}</th><th>Workouts</th><th>Days</th><th>Sets</th><th>Minutes</th></tr></thead>
          <tbody>
            {[...periods].reverse().map((p) => <tr key={p.start}><td className="text-left">{p.label}</td><td>{p.workouts}</td><td>{p.days}</td><td>{p.sets}</td><td>{p.minutes}</td></tr>)}
          </tbody>
        </table>
      </Card>

      <Card>
        <SectionTitle title="Consistency" />
        <ul className="space-y-2 text-sm">
          {weeks.map((w) => <li key={w.weekStart}><div className="mb-1 flex justify-between"><span>Week of {fmt(w.weekStart)}</span><span className="text-fog">{w.days} of {w.target} days</span></div><ProgressBar value={w.days} max={w.target} /></li>)}
        </ul>
      </Card>

      <Card>
        <SectionTitle title="Muscles, last 28 days" />
        {!distribution.length && <p className="text-sm text-fog">No muscle work logged in this period.</p>}
        <ul className="space-y-2 text-sm">
          {distribution.map((m) => <li key={m.muscle}><div className="mb-1 flex justify-between"><span>{MUSCLE_GROUPS[m.muscle]}</span><span className="text-fog">{m.sets} sets · {m.pct}%</span></div><ProgressBar value={m.pct} max={100} /></li>)}
        </ul>
      </Card>

      <Card>
        <SectionTitle title="Plateaus" />
        {plateaus.length
          ? <><ul className="list-disc pl-5 text-sm">{plateaus.map((id) => <li key={id}>{exerciseById(id).name}</li>)}</ul><p className="mt-2 text-sm text-fog">No new best in the last three sessions. A variation, an easier week or more sleep often helps.</p></>
          : <p className="text-sm text-fog">None found. This needs at least five sessions of an exercise.</p>}
      </Card>
    </div>
  )
}
