import { motion } from 'framer-motion'
import { Award, ChevronDown, Lock, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Practice } from '../components/Practice'
import { TubeJourney } from '../components/TubeJourney'
import { SkillJourney } from '../components/SkillJourney'
import { ProgressInsights } from '../components/training/ProgressInsights'
import { WeeklyReportCard } from '../components/training/WeeklyReportCard'
import { Button, Card, DemoBanner, DemoTag, Empty, NumberInput, PageHeader, ProgressBar, SectionTitle, Segmented, cx, inputClass } from '../components/ui'
import { achievements } from '../data/achievements'
import { exerciseById } from '../data/exercises'
import { groupLabels } from '../engine/workouts'
import { doneSets, fromUnit, toUnit, workoutVolume } from '../lib/calc'
import { bestWeekStreak } from '../engine/motivation'
import { streakTarget, weekStreak } from '../engine/gamify'
import { dayLabel, fmt, todayKey } from '../lib/date'
import { RANGE_OPTIONS, filterRange, type Range } from '../engine/ranges'
import { useStore } from '../store/useStore'
import { ToolLinks } from '../components/ToolLinks'
import Today from './Home'

const TABS = ['today', 'insights', 'weight', 'workouts', 'awards'] as const
const axis = { stroke: '#9aa3a8', fontSize: 11, tickLine: false, axisLine: false } as const
const tooltip = { contentStyle: { background: '#222628', border: '1px solid #2c3134', borderRadius: 12 }, labelStyle: { color: '#9aa3a8' }, itemStyle: { color: '#f2f4ef' } }

export default function Progress() {
  const [params] = useSearchParams()
  const asked = params.get('tab') as (typeof TABS)[number] | null
  const [tab, setTab] = useState<(typeof TABS)[number]>(asked && TABS.includes(asked) ? asked : 'today')
  const state = useStore()
  const real = state.workouts.filter((w) => !w.demo)
  // Weekly streaks: weeks that met the user's own target. Rest days never break one.
  const current = weekStreak(state, todayKey())
  const best = Math.max(current, bestWeekStreak(real, streakTarget(state)))
  return (
    <>
      <PageHeader eyebrow="Track" title="Report" />
      <ToolLinks tools={['analytics', 'body', 'rewards']} />
      <DemoBanner />
      <div className="mb-4 grid grid-cols-3 gap-3">
        {[[real.length, 'total workouts'], [current, 'week streak'], [best, 'best (weeks)']].map(([v, l]) => (
          <Card key={l} className="!p-4"><p className="display text-4xl text-lime">{v}</p><p className="text-xs font-bold text-fog">{l}</p></Card>
        ))}
      </div>
      <div className="mb-4 max-w-xl"><Segmented id="ptab" options={TABS} value={tab} onChange={setTab} labels={{ workouts: 'history' }} /></div>
      {tab === 'today' ? <Today embedded /> : tab === 'insights' ? <div className="space-y-4"><WeeklyReportCard /><SkillJourney /><Practice /><TubeJourney /><ProgressInsights /></div> : tab === 'weight' ? <Weight /> : tab === 'workouts' ? <History /> : <Awards />}
    </>
  )
}

function Weight() {
  const { weights, profile, logWeight, removeWeight } = useStore()
  const unit = profile!.unit
  const [range, setRange] = useState<Range>('3m')
  const [date, setDate] = useState(todayKey())
  const [kg, setKg] = useState(profile!.weightKg)
  const [shownWeights, setShownWeights] = useState(PAGE)
  const data = filterRange(weights, range, todayKey()).map((w) => ({ date: fmt(w.date), weight: toUnit(w.kg, unit) }))
  const change = data.length > 1 ? +(data[data.length - 1].weight - data[0].weight).toFixed(1) : null

  return (
    <div className="grid items-start gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <SectionTitle title="Body weight" />
        <div className="mb-3" role="group" aria-label="Weight date range"><Segmented id="range" options={RANGE_OPTIONS} value={range} onChange={setRange} /></div>
        {change !== null && <p className="mb-3 text-sm text-fog">Change in range: <b className="text-chalk">{change > 0 ? '+' : ''}{change} {unit}</b></p>}
        {data.length ? (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ left: -18, right: 6, top: 6 }}>
                <CartesianGrid stroke="#2c3134" vertical={false} />
                <XAxis dataKey="date" {...axis} minTickGap={24} />
                <YAxis {...axis} domain={[(min: number) => Math.floor(min - 1), (max: number) => Math.ceil(max + 1)]} />
                <Tooltip {...tooltip} formatter={(v) => [`${v} ${unit}`, 'Weight']} />
                <Area type="monotone" dataKey="weight" stroke="#c8f542" strokeWidth={3} fill="#c8f542" fillOpacity={0.1} dot={data.length < 60 && { r: 3, fill: '#c8f542' }} isAnimationActive={data.length < 60} activeDot={{ r: 6 }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : <Empty>No weigh-ins in this range.</Empty>}
      </Card>

      <Card>
        <SectionTitle title="Log weight" />
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (date && date <= todayKey()) logWeight(date, kg) }}>
          <input type="date" aria-label="Weigh-in date" required max={todayKey()} value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
          <div className="flex items-center gap-2">
            <NumberInput label={`Weight in ${unit}`} value={toUnit(kg, unit)} min={toUnit(30, unit)} max={toUnit(300, unit)} onChange={(v) => setKg(fromUnit(v, unit))} />
            <span className="font-bold text-fog">{unit}</span>
          </div>
          <Button type="submit" className="w-full">Save weigh-in</Button>
        </form>
        <ul className="mt-4 max-h-56 divide-y divide-line/60 overflow-y-auto">
          {weights.slice(-shownWeights).reverse().map((w) => (
            <li key={w.date} className="flex items-center gap-2 py-2 text-sm">
              <span className="flex-1 text-fog">{dayLabel(w.date)}</span>
              {w.demo && <DemoTag />}
              <b>{toUnit(w.kg, unit)} {unit}</b>
              <button type="button" aria-label={`Delete weigh-in ${w.date}`} onClick={() => removeWeight(w.date)} className="grid size-8 place-items-center text-fog hover:text-ember"><Trash2 size={15} /></button>
            </li>
          ))}
          {weights.length > shownWeights && <li className="py-2"><Button variant="ghost" className="w-full !min-h-9" onClick={() => setShownWeights(shownWeights + PAGE)}>Show older</Button></li>}
        </ul>
      </Card>
    </div>
  )
}

const PAGE = 20

function History() {
  const { workouts, profile, removeWorkout } = useStore()
  const unit = profile!.unit
  const [open, setOpen] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [metric, setMetric] = useState<'volume' | 'minutes'>('minutes')
  const [shown, setShown] = useState(PAGE)
  const [range, setRange] = useState<Range>('28d')
  const sessions = filterRange(workouts.filter(w=>!w.demo), range, todayKey())
  const weighted = sessions.some(w=>workoutVolume(w)>0)
  const data = sessions.map((w) => ({
    date: fmt(w.date),
    value: weighted && metric === 'volume' ? Math.round(toUnit(workoutVolume(w), unit)) : w.durationMin,
  }))

  if (!workouts.length) return <Empty>No workouts yet. Finish one and it will appear here.</Empty>
  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle title={`Sessions${range === 'all' ? ', all time' : ` in the last ${range}`}`} action={weighted && <div className="w-44"><Segmented id="hmetric" options={['volume', 'minutes'] as const} value={metric} onChange={setMetric} /></div>} />
        <div className="mb-3" role="group" aria-label="Session date range"><Segmented id="hrange" options={RANGE_OPTIONS} value={range} onChange={setRange} /></div>
        {data.length === 1 ? <p className="text-sm">{data[0].date} · {data[0].value} {weighted && metric === 'volume' ? unit : 'min'} · {doneSets(sessions[0])} completed sets</p> : data.length ? <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ left: -8, right: 6 }}>
              <CartesianGrid stroke="#2c3134" vertical={false} />
              <XAxis dataKey="date" {...axis} minTickGap={16} />
              <YAxis {...axis} />
              <Tooltip {...tooltip} cursor={{ fill: '#ffffff0d' }} formatter={(v) => [`${v} ${weighted && metric === 'volume' ? unit : 'min'}`, weighted && metric === 'volume' ? 'Volume' : 'Duration']} />
              <Bar maxBarSize={36} dataKey="value" fill="#c8f542" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div> : <Empty>No sessions in this range.</Empty>}
      </Card>
      <ul className="space-y-2">
        {workouts.slice(-shown).reverse().map((w) => (
          <li key={w.id} className="rounded-2xl border border-line/70 bg-panel">
            <button type="button" aria-expanded={open === w.id} onClick={() => { setOpen(open === w.id ? null : w.id); setConfirm(null) }} className="flex w-full items-center gap-3 p-4 text-left">
              <span className="flex-1">
                <span className="flex items-center gap-2 font-bold">{w.name} {w.demo && <DemoTag />}</span>
                <span className="text-xs text-fog">{dayLabel(w.date)} · {w.durationMin} min · {doneSets(w)} sets</span>
              </span>
              <ChevronDown size={18} className={cx('text-fog transition', open === w.id && 'rotate-180')} />
            </button>
            {open === w.id && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="border-t border-line px-4 py-3">
                {w.exercises.map((e, i) => {
                  const info = exerciseById(e.exerciseId)
                  const groups = groupLabels(w.exercises)
                  return (
                    <div key={`${e.exerciseId}-${i}`} className={cx('mb-2 text-sm', groups[i] && 'border-l-2 border-lime pl-3')}>
                      {groups[i] && groups[i] !== groups[i - 1] && <p className="text-xs font-extrabold uppercase text-lime">{groups[i]}</p>}
                      <p className="font-bold">{info.name}</p>
                      <p className="text-fog">{e.sets.map((s) => (s.weight ? `${toUnit(s.weight, unit)} ${unit} × ${s.reps}` : `${s.reps} ${info.measure}`)).join(', ')}</p>
                    </div>
                  )
                })}
                {w.feedback && (
                  <p className="mb-2 text-sm text-fog">
                    Difficulty {w.feedback.difficulty}/5 · Energy {w.feedback.energy}/5 · Fatigue {w.feedback.fatigue}/5 · Satisfaction {w.feedback.satisfaction}/5
                    {w.feedback.discomfort && ' · Discomfort reported'}
                  </p>
                )}
                <Button variant="danger" className="mt-2 !min-h-9" onClick={() => (confirm === w.id ? removeWorkout(w.id) : setConfirm(w.id))}>
                  <Trash2 size={14} /> {confirm === w.id ? 'Tap again to delete' : 'Delete'}
                </Button>
              </motion.div>
            )}
          </li>
        ))}
      </ul>
      {workouts.length > shown && <Button variant="ghost" className="w-full" onClick={() => setShown(shown + PAGE)}>Show older workouts ({workouts.length - shown} more)</Button>}
    </div>
  )
}

function Awards() {
  const state = useStore()
  // Badges are earned from the user's own records only, never from sample data.
  const list = achievements({
    workouts: state.workouts.filter((w) => !w.demo), food: state.food.filter((f) => !f.demo), water: state.water.filter((w) => !w.demo),
    weights: state.weights.filter((w) => !w.demo), targets: state.targets, targetDays: streakTarget(state),
  })
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {list.map((a, i) => (
        <motion.div key={a.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
          className={cx('rounded-3xl border p-5', a.unlocked ? 'border-lime/60 bg-lime/10' : 'border-line bg-panel')}>
          <span className={cx('grid size-12 place-items-center rounded-2xl', a.unlocked ? 'bg-lime text-ink' : 'bg-raised text-fog')}>
            {a.unlocked ? <Award size={24} /> : <Lock size={20} />}
          </span>
          <h3 className="display mt-4 text-2xl">{a.title}</h3>
          <p className="mb-3 text-sm text-fog">{a.desc}</p>
          <ProgressBar value={a.value} max={a.goal} />
          <p className="mt-1.5 text-xs font-bold text-fog">{a.value.toLocaleString()} / {a.goal.toLocaleString()}</p>
        </motion.div>
      ))}
    </div>
  )
}
