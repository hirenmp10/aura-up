import { Link } from 'react-router-dom'
import { activityDays } from '../engine/reportActivity'
import { currentPlan } from '../store/training'
import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, DemoBanner, Empty, PageHeader, ProgressBar, SectionTitle, Segmented, inputClass } from '../components/ui'
import { exerciseById } from '../data/exercises'
import { MUSCLE_GROUPS } from '../data/muscles'
import { completionRate, consistency, personalRecords, weightTrend } from '../engine/analytics'
import { RANGE_OPTIONS, bucketFor, changePct, rangePeriods, rangeStart, rangeTotals, type Range } from '../engine/ranges'
import { E1RM_SOURCE, exerciseHistory, isPlateau, muscleDistribution } from '../engine/strength'
import { toUnit } from '../lib/calc'
import { fmt, todayKey } from '../lib/date'
import { useStore } from '../store/useStore'

const RANGE_NAMES: Record<Exclude<Range, 'all'>, string> = { '7d': '7 days', '28d': '28 days', '3m': '3 months', '6m': '6 months', '1y': 'year' }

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
          ? <BarChart data={data}>{parts}<Bar maxBarSize={36} dataKey={dataKey} name={name} fill="var(--color-lime)" radius={[6, 6, 0, 0]} isAnimationActive={false} /></BarChart>
          : <LineChart data={data}>{parts}<Line dataKey={dataKey} name={name} stroke="var(--color-lime)" strokeWidth={3} isAnimationActive={false} /></LineChart>}
      </ResponsiveContainer>
    </div>
  )
}

export default function Analytics() {
  const { workouts, profile, weights, weekPlans } = useStore()
  const today = todayKey()
  const unit = profile!.unit
  const [range, setRange] = useState<Range>('7d')
  const from = rangeStart(range, today)
  const bucket = bucketFor(range)
  const real = workouts.filter(w => !w.demo && w.date <= today)
  const selected = real.filter(w => w.date >= from)
  const days = activityDays(selected,today)
  const rate = completionRate(currentPlan({weekPlans},today),real,today)
  const weighIns = weights.filter(w => !w.demo && w.date <= today).sort((a,b)=>a.date.localeCompare(b.date))
  const latest = weighIns.at(-1)
  const trend = weightTrend(weighIns,today)
  const done = [...new Set([...selected,...real].flatMap((w) => w.exercises.filter(e=>e.sets.some(s=>s.done)).map((e) => e.exerciseId)))].filter(exerciseById)
  const [picked, setPicked] = useState('')
  const exerciseId = done.includes(picked) ? picked : done[0]
  const periods = rangePeriods(workouts, range, today)
    .map((p) => ({ ...p, label: bucket === 'month' ? fmt(p.start, { month: 'short', year: '2-digit' }) : bucket === 'day' ? fmt(p.start, { weekday: 'short' }) : fmt(p.start), volume: Math.round(toUnit(p.volumeKg, unit)) }))
  const { current: sum, previous: prev } = rangeTotals(workouts, range, today)
  const history = exerciseId ? exerciseHistory(workouts, exerciseId).filter((p) => p.date >= from && p.date <= today) : []
  const hasEstimate = history.length > 0 && history.every((p) => p.e1rm !== null)
  const strength = history.map((p) => ({
    label: fmt(p.date),
    value: hasEstimate ? (p.e1rm === null ? null : toUnit(p.e1rm, unit)) : p.topWeightKg ? toUnit(p.topWeightKg, unit) : p.bestReps,
  }))
  const measure = exerciseId ? exerciseById(exerciseId).measure : 'reps'
  const strengthName = hasEstimate ? `Estimated 1RM (${unit})` : history.some((p) => p.topWeightKg) ? `Top weight (${unit})` : measure === 'reps' ? 'Best reps' : `Longest (${measure})`
  const bestEstimate = Math.max(0, ...history.map((p) => p.e1rm ?? 0))
  const records = exerciseId ? personalRecords(selected).filter((r) => r.exerciseId === exerciseId) : []
  const plateaus = done.filter((id) => isPlateau(exerciseHistory(selected, id)))
  const distribution = muscleDistribution(workouts, today, from || '0000-00-00')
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
      <div className="rounded-full bg-ink" role="group" aria-label="Date range">
        <Segmented id="range" options={RANGE_OPTIONS} value={range} onChange={setRange} />
      </div>
      <Card>
        <SectionTitle title={range === 'all' ? 'All time' : `Last ${RANGE_NAMES[range]}`} />
        {sum.workouts ? (
          <dl className="grid grid-cols-2 gap-3 text-sm min-[420px]:grid-cols-4" data-testid="range-totals">
            {([['Workouts', sum.workouts, prev?.workouts], ['Training days', sum.days, prev?.days], ['Sets', sum.sets, prev?.sets], ['Minutes', sum.minutes, prev?.minutes]] as const).map(([label, value, before]) => {
              const pct = changePct(value, before)
              return (
                <div key={label}>
                  <dt className="text-xs text-fog">{label}</dt>
                  <dd className="display text-2xl">{value}</dd>
                  {pct !== null && <dd className="text-xs text-fog">{pct > 0 ? '+' : ''}{pct}% vs the {RANGE_NAMES[range as Exclude<Range, 'all'>]} before</dd>}
                </div>
              )
            })}
          </dl>
        ) : <p className="text-sm text-fog">No workouts logged in this range.</p>}
      </Card>
      {range === '7d' && sum.workouts > 0 && <Card>
        <SectionTitle title="Training days" />
        <ol className="grid grid-cols-7 gap-1.5" data-testid="activity-days">
          {days.map(d => <li key={d.date} className={'rounded-xl py-3 text-center ' + (d.workouts ? 'bg-lime text-ink' : 'bg-white/5 text-fog')}>
            <span className="block text-xs">{fmt(d.date,{weekday:'short'})}</span>
            <strong className="block text-lg">{fmt(d.date,{day:'numeric'})}</strong>
            <span className="block text-xs">{d.workouts ? d.sets+' set'+(d.sets===1?'':'s') : '—'}</span>
          </li>)}
        </ol>
        <p className="mt-3 text-xs text-fog">Highlighted days have logged workouts. A dash means no log.</p>
        {days.filter(d=>d.workouts).reverse().map(d=><div key={d.date} className="mt-3 flex flex-wrap justify-between gap-2 border-t border-line pt-3 text-sm">
          <strong>{fmt(d.date)}</strong><span>{d.workouts} workout{d.workouts===1?'':'s'} · {d.minutes} min{d.reps ? ' · '+d.reps+' reps' : ''}{d.volume > 0 ? ' · '+toUnit(d.volume,unit)+' '+unit+' volume' : ''}</span>
        </div>)}
      </Card>}
      {exerciseId && sum.workouts > 0 && <Card>
        <SectionTitle title="Exercise" />
        <select aria-label="Exercise" className={inputClass} value={exerciseId} onChange={(e) => setPicked(e.target.value)}>
          {done.map((id) => <option key={id} value={id}>{exerciseById(id).name}</option>)}
        </select>
        {strength.length > 1 && <>
          <h3 className="mb-2 mt-4 text-sm font-bold">{strengthName}</h3>
          <Chart data={strength} dataKey="value" name={strengthName} type="line" />
        </>}
        {strength.length === 1 && <p className="mt-3 text-sm text-fog">First log in this range · {strength[0].label}. Log this exercise on another day to compare.</p>}
        {!strength.length && <p className="mt-3 text-sm text-fog">No completed sets in this range.</p>}
        <dl className="mt-3 space-y-1 text-sm">
          {bestEstimate > 0 && <div className="flex justify-between"><dt>Best estimated 1RM <span className="text-fog">(estimate)</span></dt><dd className="font-bold">{toUnit(bestEstimate, unit)} {unit}</dd></div>}
          {records.map((r) => (
            <div key={r.type} className="flex justify-between">
              <dt>{{ max_weight: 'Heaviest set', max_reps: 'Most reps', max_volume: 'Most volume in a session', longest_duration: 'Longest set' }[r.type]} <span className="text-fog">(in range)</span></dt>
              <dd className="font-bold">{r.type === 'max_weight' || r.type === 'max_volume' ? `${toUnit(r.value, unit)} ${unit}` : r.type === 'max_reps' ? `${r.value} reps` : `${r.value} ${measure}`}</dd>
            </div>
          ))}
        </dl>
        {hasEstimate && <p className="mt-2 text-xs text-fog">{E1RM_SOURCE} An estimate, not a tested maximum.</p>}
      </Card>}

      {sum.workouts > 0 && range !== '7d' && <Card>
        <SectionTitle title={`By ${bucket}`} />
        {periods.filter(p=>p.volume>0).length > 1 && <>
          <h3 className="mb-2 mt-2 text-sm font-bold">Weighted volume ({unit})</h3>
          <Chart data={periods} dataKey="volume" name={`Volume (${unit})`} />
        </>}
        {periods.filter(p=>p.workouts).length > 1 && <>
          <h3 className="mb-2 mt-4 text-sm font-bold">Average session length (minutes)</h3>
          <Chart data={periods} dataKey="avgMinutes" name="Minutes" />
        </>}
        <table className="mt-4 w-full text-right text-sm">
          <thead className="text-xs text-fog"><tr><th className="text-left">{bucket === 'week' ? 'Week of' : bucket === 'month' ? 'Month' : 'Day'}</th><th>Workouts</th><th>Days</th><th>Sets</th><th>Minutes</th></tr></thead>
          <tbody>
            {[...periods].reverse().map((p) => <tr key={p.start}><td className="text-left">{p.label}</td><td>{p.workouts}</td><td>{p.days}</td><td>{p.sets}</td><td>{p.minutes}</td></tr>)}
          </tbody>
        </table>
      </Card>}

      <Card>
        <SectionTitle title="Weekly consistency" />
        {rate && <p className="mb-3 text-sm">This week · {rate.done} of {rate.due} planned sessions due so far completed</p>}
        <ul className="space-y-2 text-sm">
          {weeks.slice().reverse().map((w) => <li key={w.weekStart}><div className="mb-1 flex justify-between"><span>Week of {fmt(w.weekStart)}</span><span className="text-fog">{w.days} of {w.target} days</span></div><ProgressBar value={w.days} max={w.target} /></li>)}
        </ul>
      </Card>

      <Card>
        <SectionTitle title={range === 'all' ? 'Muscles, all time' : `Muscles, last ${RANGE_NAMES[range]}`} />
        {!distribution.length && <p className="text-sm text-fog">No muscle work logged in this period.</p>}
        <ul className="space-y-2 text-sm">
          {distribution.map((m) => <li key={m.muscle}><div className="mb-1 flex justify-between"><span>{MUSCLE_GROUPS[m.muscle]}</span><span className="text-fog">{m.sets} sets · {m.pct}%</span></div><ProgressBar value={m.pct} max={100} /></li>)}
        </ul>
      </Card>

      <Card>
        <SectionTitle title="Scale readings" />
        {latest && <p className="mb-2 text-sm"><strong className="text-lime">{toUnit(latest.kg,unit)} {unit}</strong> · {fmt(latest.date)}</p>}
        <p className="mb-3 text-sm text-fog">{trend ? `Eight-week trend · ${toUnit(trend.perWeekKg,unit)} ${unit} per week from ${trend.entries} readings` : 'For a trend, log at least three weights over two or more weeks within the last eight weeks.'}</p>
        <Link to="/body" className="font-bold text-lime">Import a scale report or record measurements →</Link>
      </Card>
      {plateaus.length > 0 && <Card>
        <SectionTitle title="Plateaus" />
        <ul className="list-disc pl-5 text-sm">{plateaus.map(id => <li key={id}>{exerciseById(id).name}</li>)}</ul>
        <p className="mt-2 text-sm text-fog">No new best in the last three sessions in this range.</p>
      </Card>}
    </div>
  )
}
