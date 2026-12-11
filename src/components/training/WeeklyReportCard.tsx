import { useState } from 'react'
import { exerciseById } from '../../data/exercises'
import { mondayOf } from '../../engine/generator'
import { weeklyReport, type WeeklyReport } from '../../engine/report'
import { addDays, dayLabel, todayKey } from '../../lib/date'
import { saveReport } from '../../store/coach'
import { useStore } from '../../store/useStore'
import { Button, Card, SectionTitle } from '../ui'

const or = (v: number | null, suffix = '') => (v === null ? '—' : `${v}${suffix}`)

export function WeeklyReportCard() {
  const state = useStore()
  const [lastWeek, setLastWeek] = useState(false)
  const today = todayKey()
  // Last week is reported as it stood on its Sunday.
  const r: WeeklyReport = weeklyReport(state, lastWeek ? addDays(mondayOf(today), -1) : today)
  const saved = state.coach.reports.some((x) => x.weekStart === r.weekStart && JSON.stringify(x) === JSON.stringify(r))

  const rows: [string, string][] = [
    ['Training days', `${r.consistency.days} of ${r.consistency.target}`],
    ...(r.consistency.plannedDue ? [['Planned sessions done', `${r.consistency.plannedDone} of ${r.consistency.plannedDue}`] as [string, string]] : []),
    ['Workouts', `${r.training.workouts} · ${r.training.minutes} min · ${r.training.sets} sets`],
    ['Volume', `${r.training.volumeKg} kg (week before ${r.training.previousVolumeKg} kg)`],
    ['Muscles', r.muscles.map((m) => `${m.muscle} ${m.sets}`).join(', ') || '—'],
    ['Food logged', `${r.nutrition.loggedDays} days`],
    ['Average protein', r.nutrition.avgProtein === null ? '—' : `${r.nutrition.avgProtein} g (target ${r.nutrition.proteinTarget} g, met ${r.nutrition.proteinDaysMet} days)`],
    ['Average sleep', or(r.recovery.avgSleep, ' h')],
    ['Average readiness', or(r.recovery.avgReadiness, ' / 100')],
  ]

  return (
    <Card>
      <SectionTitle title="Weekly report" />
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-sm text-fog">{dayLabel(r.weekStart)} – {dayLabel(r.weekEnd)}</p>
        <Button variant="ghost" className="!min-h-9 !px-4" onClick={() => setLastWeek(!lastWeek)}>{lastWeek ? 'This week' : 'Last week'}</Button>
      </div>
      <dl className="space-y-1.5 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-fog">{label}</dt>
            <dd className="text-right font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      {!!r.strength.length && (
        <>
          <h3 className="mt-4 text-sm font-bold">Strength (best set vs. before)</h3>
          <ul className="mt-1 text-sm text-fog">
            {r.strength.slice(0, 5).map((s) => <li key={s.exerciseId}>{exerciseById(s.exerciseId).name}: {s.before} → {s.after} {s.unit}</li>)}
          </ul>
        </>
      )}
      {!!r.records.length && (
        <p className="mt-3 text-sm">New records: {[...new Set(r.records.map((x) => exerciseById(x.exerciseId)?.name))].join(', ')}</p>
      )}
      <h3 className="mt-4 text-sm font-bold">Priorities for next week</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
        {r.priorities.map((p) => <li key={p}>{p}</li>)}
      </ul>
      <Button variant="ghost" className="mt-4" disabled={saved} onClick={() => state.update((d) => saveReport(d, r))}>{saved ? 'Saved' : 'Save report'}</Button>
      <p className="mt-2 text-xs text-fog">Calculated from what you recorded. Demo data isn’t counted.</p>
    </Card>
  )
}
