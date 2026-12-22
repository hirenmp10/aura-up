import { BodyReport } from "../components/BodyReport"
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ProgressPhotos } from '../components/ProgressPhotos'
import { Button, Card, Empty, Field, PageHeader, ProgressBar, SectionTitle, inputClass } from '../components/ui'
import { BODY_PARTS, PART_IDS, change, fromLength, goalStatus, lengthUnit, saveMeasurement, series, toLength, validCm, type Metric } from '../engine/measurements'
import { fromUnit, toUnit } from '../lib/calc'
import { fmt, todayKey } from '../lib/date'
import { useStore } from '../store/useStore'
import type { BodyPart } from '../types'

export default function Body() {
  const { measurements, weights, measureGoals, profile, update, logWeight } = useStore()
  const unit = profile!.unit
  const cm = lengthUnit(unit)
  const [date, setDate] = useState(todayKey())
  const [draft, setDraft] = useState<Partial<Record<Metric, string>>>({})
  const [message, setMessage] = useState('')
  const [metric, setMetric] = useState<Metric>('waist')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [goalPart, setGoalPart] = useState<BodyPart>('waist')
  const [goalValue, setGoalValue] = useState('')

  const label = (m: Metric) => (m === 'weight' ? 'Weight' : BODY_PARTS[m])
  const unitOf = (m: Metric) => (m === 'weight' ? unit : cm)
  const show = (m: Metric, v: number) => (m === 'weight' ? toUnit(v, unit) : toLength(v, unit))
  const points = series(measurements, weights, metric, from || undefined, to || undefined).map((p) => ({ date: p.date, label: fmt(p.date), value: show(metric, p.value) }))
  const diff = change(points)

  const save = () => {
    if (!date || date > todayKey()) return setMessage('Pick today or an earlier date.')
    const entered = Object.entries(draft).filter(([, v]) => v !== '') as [Metric, string][]
    if (!entered.length) return setMessage('Enter at least one value.')
    const values: Partial<Record<BodyPart, number>> = {}
    let weight: number | null = null
    for (const [m, text] of entered) {
      const n = Number(text)
      if (m === 'weight') {
        const kg = fromUnit(n, unit)
        if (!(kg >= 20 && kg <= 400)) return setMessage('Check the weight you entered.')
        weight = kg
      } else {
        const length = fromLength(n, unit)
        if (!validCm(length)) return setMessage(`Check the ${label(m).toLowerCase()} value.`)
        values[m] = length
      }
    }
    update((d) => ({ measurements: saveMeasurement(d.measurements, date, values) }))
    if (weight !== null) logWeight(date, weight)
    setDraft({})
    setMessage('Saved.')
  }

  const addGoal = () => {
    const target = fromLength(Number(goalValue), unit)
    const latest = series(measurements, [], goalPart).at(-1)
    if (!validCm(target)) return setMessage('Check the target value.')
    if (!latest) return setMessage(`Record your ${BODY_PARTS[goalPart].toLowerCase()} once before setting a goal.`)
    update((d) => ({ measureGoals: [...d.measureGoals.filter((g) => g.part !== goalPart), { part: goalPart, targetCm: target, startCm: latest.value, setOn: todayKey() }] }))
    setGoalValue('')
    setMessage('Goal saved.')
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader eyebrow="Progress" title="Measurements" />
      <BodyReport key={useStore.persist.getOptions().name} owner={useStore.persist.getOptions().name!} />
      {message && <p role="status" className="rounded-2xl border border-line p-3 text-sm">{message}</p>}
      <Card>
        <SectionTitle title="Record" />
        <Field label="Date"><input type="date" className={inputClass} max={todayKey()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(['weight', ...PART_IDS] as Metric[]).map((m) => (
            <Field key={m} label={`${label(m)} (${unitOf(m)})`}>
              <input type="number" inputMode="decimal" step="any" min={0} className={inputClass} value={draft[m] ?? ''} onChange={(e) => setDraft({ ...draft, [m]: e.target.value })} />
            </Field>
          ))}
        </div>
        <p className="mt-2 text-xs text-fog">All optional. Measure at the same time of day and in the same spot to compare fairly.</p>
        <Button className="mt-3 w-full" onClick={save}>Save measurements</Button>
      </Card>

      <Card>
        <SectionTitle title="Compare" />
        <div className="grid grid-cols-3 gap-2">
          <Field label="Measure">
            <select className={inputClass} value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
              {(['weight', ...PART_IDS] as Metric[]).map((m) => <option key={m} value={m}>{label(m)}</option>)}
            </select>
          </Field>
          <Field label="From"><input type="date" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><input type="date" className={inputClass} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        {points.length > 1 ? (
          <div className="mt-4 h-48" role="img" aria-label={`${label(metric)} chart`}>
            <ResponsiveContainer>
              <LineChart data={points}>
                <CartesianGrid stroke="var(--color-line)" vertical={false} />
                <XAxis dataKey="label" stroke="var(--color-fog)" fontSize={11} />
                <YAxis stroke="var(--color-fog)" fontSize={11} width={44} domain={['auto', 'auto']} />
                <Tooltip contentStyle={{ background: 'var(--color-panel)', border: '1px solid var(--color-line)', borderRadius: 12 }} />
                <Line dataKey="value" name={unitOf(metric)} stroke="var(--color-lime)" strokeWidth={3} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : <div className="mt-4"><Empty>Two entries in this range are needed to compare.</Empty></div>}
        {diff && <p className="mt-3 text-sm"><b>{diff.delta > 0 ? '+' : ''}{diff.delta} {unitOf(metric)}</b> from {fmt(diff.first.date)} ({diff.first.value}) to {fmt(diff.last.date)} ({diff.last.value}).</p>}
      </Card>

      <Card>
        <SectionTitle title="Goals" />
        {profile!.age < 18 ? <p className="text-sm text-fog">Body-size goals aren’t offered under 18. Growth changes measurements on its own.</p> : (
          <>
            <ul className="space-y-3">
              {measureGoals.map((g) => {
                const s = goalStatus(g, measurements)
                return (
                  <li key={g.part} className="text-sm">
                    <div className="mb-1 flex justify-between gap-2">
                      <span><b>{BODY_PARTS[g.part]}</b> to {toLength(g.targetCm, unit)} {cm} · now {toLength(s.latest, unit)}</span>
                      <button type="button" className="text-fog underline" onClick={() => update((d) => ({ measureGoals: d.measureGoals.filter((x) => x.part !== g.part) }))}>Remove</button>
                    </div>
                    <ProgressBar value={s.pct} max={100} />
                    {s.reached && <p className="mt-1 font-bold text-lime">Goal reached.</p>}
                  </li>
                )
              })}
            </ul>
            <div className="mt-3 flex items-end gap-2">
              <Field label="Part"><select className={inputClass} value={goalPart} onChange={(e) => setGoalPart(e.target.value as BodyPart)}>{PART_IDS.map((p) => <option key={p} value={p}>{BODY_PARTS[p]}</option>)}</select></Field>
              <Field label={`Target (${cm})`}><input type="number" step="any" className={inputClass} value={goalValue} onChange={(e) => setGoalValue(e.target.value)} /></Field>
              <Button variant="ghost" onClick={addGoal}>Set goal</Button>
            </div>
          </>
        )}
      </Card>

      <Card>
        <SectionTitle title="History" />
        {!measurements.length && <Empty>No measurements yet.</Empty>}
        <ul className="space-y-2 text-sm">
          {[...measurements].reverse().slice(0, 30).map((m) => (
            <li key={m.date} className="flex items-start justify-between gap-2">
              <span><b>{fmt(m.date, { day: 'numeric', month: 'short', year: 'numeric' })}</b><span className="block text-fog">{PART_IDS.filter((p) => m.values[p] !== undefined).map((p) => `${BODY_PARTS[p]} ${toLength(m.values[p]!, unit)} ${cm}`).join(' · ')}</span></span>
              <button type="button" aria-label={`Delete measurements from ${fmt(m.date)}`} className="grid size-9 shrink-0 place-items-center text-fog hover:text-ember" onClick={() => update((d) => ({ measurements: d.measurements.filter((x) => x.date !== m.date) }))}><Trash2 size={15} /></button>
            </li>
          ))}
        </ul>
      </Card>

      <ProgressPhotos />
    </div>
  )
}
