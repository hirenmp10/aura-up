import { motion } from 'framer-motion'
import { ArrowRight, Flame, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Rings } from '../components/Rings'
import { BackupReminder } from '../components/GuestData'
import { AtAGlance } from '../components/home/AtAGlance'
import { QuickActions } from '../components/home/QuickActions'
import { weekStreak } from '../engine/gamify'
import { Adjustments } from '../components/training/Adjustments'
import { CheckInCard } from '../components/training/CheckInCard'
import { InsightsCard } from '../components/training/InsightsCard'
import { TodayCard } from '../components/training/TodayCard'
import { useTraining } from '../components/training/useTraining'
import { WeekStrip } from '../components/training/WeekStrip'
import { Card, DemoBanner, ProgressBar, SectionTitle, Segmented, cx } from '../components/ui'
import { WaterTracker } from '../components/WaterTracker'
import { sumFood } from '../lib/calc'
import { dayLabel, fmt, lastDays, todayKey } from '../lib/date'
import { useStore } from '../store/useStore'

/** Today at a glance: activity rings, check-in, today's plan, food and water. Shown as the Report page's Today tab. */
export default function Home({ embedded = false }: { embedded?: boolean }) {
  const state = useStore()
  const { profile, targets, food, water, workouts } = state
  const t = useTraining()
  const today = todayKey()
  const todays = workouts.filter((w) => w.date === today)
  const activeMin = todays.reduce((a, w) => a + w.durationMin, 0)
  const eaten = sumFood(food.filter((f) => f.date === today))
  const waterMl = water.filter((w) => w.date === today).reduce((a, w) => a + w.ml, 0)

  const streak = weekStreak(state, today)
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const rings = [
    { label: 'Active minutes', value: activeMin, max: targets.activeMin, color: '#c8f542', unit: 'min' },
    { label: 'Calories eaten', value: eaten.kcal, max: targets.kcal, color: '#ff8a4c', unit: 'kcal' },
    { label: 'Water', value: waterMl, max: targets.waterMl, color: '#52d6f4', unit: 'ml' },
  ]

  return (
    <>
      {!embedded && (
      <header className="mb-6 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-fog">{fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 className="display mt-1 text-4xl sm:text-5xl">{greeting}, <span className="text-lime">{profile!.name}</span></h1>
        </div>
        <Link to="/progress" className="flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-2 text-sm font-extrabold" aria-label={`${streak} week streak of meeting your training target`}>
          <Flame size={17} className="text-ember" /> {streak} wk
        </Link>
      </header>
      )}
      <DemoBanner />
      <BackupReminder />
      {!embedded && <QuickActions t={t} />}

      <div className="grid gap-4 lg:grid-cols-12">
        {!embedded && <div className="min-w-0 lg:col-span-7"><TodayCard t={t} />
          <Link to="/workouts" className="mt-2 inline-block text-sm font-bold text-lime">Change training mode for today →</Link></div>}
        <div className={embedded ? 'min-w-0 lg:col-span-12' : 'min-w-0 lg:col-span-5'}><CheckInCard t={t} /></div>
        <div className="min-w-0 lg:col-span-12"><AtAGlance t={t} /></div>

        <Card className="lg:col-span-5">
          <SectionTitle title="Today's activity" />
          <div className="flex items-center justify-between gap-4">
            <Rings rings={rings} size={160} stroke={14} />
            <dl className="flex-1 space-y-3">
              {rings.map((r) => (
                <div key={r.label}>
                  <dt className="text-xs font-bold text-fog">{r.label}</dt>
                  <dd className="display text-2xl" style={{ color: r.color }}>
                    {Math.round(r.value)}<span className="text-base text-fog"> / {r.max} {r.unit}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </Card>

        <div className="min-w-0 lg:col-span-7"><WeekStrip t={t} /></div>
        <div className="min-w-0 lg:col-span-6"><Adjustments /></div>
        <div className="min-w-0 lg:col-span-6"><InsightsCard t={t} /></div>

        <Card className="lg:col-span-6">
          <SectionTitle title="Nutrition" action={<Link to="/nutrition" className="flex items-center gap-1 text-sm font-bold text-lime"><Plus size={15} /> Log meal</Link>} />
          <p className="display text-5xl">{Math.abs(Math.round(targets.kcal - eaten.kcal))}<span className="ml-2 text-xl text-fog">kcal {eaten.kcal > targets.kcal ? 'over' : 'left'}</span></p>
          <div className="mt-5 space-y-3">
            {([['Protein', eaten.protein, targets.protein, '#c8f542'], ['Carbs', eaten.carbs, targets.carbs, '#a99bff'], ['Fat', eaten.fat, targets.fat, '#ff8a4c']] as const).map(([l, v, max, c]) => (
              <div key={l}>
                <div className="mb-1 flex justify-between text-sm font-bold"><span>{l}</span><span className="text-fog">{Math.round(v)} / {max} g</span></div>
                <ProgressBar value={v} max={max} color={c} />
              </div>
            ))}
          </div>
        </Card>

        <div className="lg:col-span-6"><WaterTracker date={today} /></div>

        <div className="lg:col-span-12"><WeeklyStats /></div>
      </div>
    </>
  )
}

const METRICS = ['minutes', 'calories', 'water'] as const

function WeeklyStats() {
  const { workouts, food, water } = useStore()
  const [metric, setMetric] = useState<(typeof METRICS)[number]>('minutes')
  const days = lastDays(7)
  const [selected, setSelected] = useState(days[6])
  const unit = { minutes: 'min', calories: 'kcal', water: 'ml' }[metric]
  const values = days.map((d) =>
    metric === 'minutes' ? workouts.filter((w) => w.date === d).reduce((a, w) => a + w.durationMin, 0)
    : metric === 'calories' ? sumFood(food.filter((f) => f.date === d)).kcal
    : water.filter((w) => w.date === d).reduce((a, w) => a + w.ml, 0),
  )
  const max = Math.max(...values, 1)
  const week = workouts.filter((w) => days.includes(w.date))
  const sel = Math.max(0, days.indexOf(selected))

  return (
    <Card>
      <SectionTitle title="This week" action={<Link to="/progress" className="flex items-center gap-1 text-sm font-bold text-lime">All progress <ArrowRight size={15} /></Link>} />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex gap-8">
          <div><p className="display text-4xl">{week.length}</p><p className="text-xs font-bold text-fog">workouts</p></div>
          <div><p className="display text-4xl">{week.reduce((a, w) => a + w.durationMin, 0)}</p><p className="text-xs font-bold text-fog">active minutes</p></div>
        </div>
        <div className="w-full sm:w-80"><Segmented id="metric" options={METRICS} value={metric} onChange={setMetric} /></div>
      </div>
      <p className="mb-2 text-sm text-fog">{dayLabel(days[sel])}: <b className="text-chalk">{Math.round(values[sel])} {unit}</b></p>
      <div className="flex h-36 items-stretch gap-2">
        {days.map((d, i) => (
          <button key={d} type="button" onClick={() => setSelected(d)} aria-label={`${dayLabel(d)}: ${Math.round(values[i])} ${unit}`} aria-pressed={i === sel} className="flex flex-1 flex-col items-center gap-2">
            <span className="flex w-full flex-1 items-end rounded-xl bg-raised/50">
              <motion.span className={cx('block w-full rounded-xl', i === sel ? 'bg-lime' : 'bg-lime/30')} initial={{ height: 0 }} animate={{ height: `${(values[i] / max) * 100}%` }} />
            </span>
            <span className={cx('text-xs font-bold', i === sel ? 'text-chalk' : 'text-fog')}>{fmt(d, { weekday: 'narrow' })}</span>
          </button>
        ))}
      </div>
    </Card>
  )
}
