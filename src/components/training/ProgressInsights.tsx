import { exerciseById } from '../../data/exercises'
import {
  completionRate, consistency, exerciseTrends, goalProgress, monthlyComparison, muscleFrequency,
  personalRecords, recoveryTrends, weeklyComparison, weightTrend, type Comparison, type RecordType,
} from '../../engine/analytics'
import { plateaued } from '../../engine/adaptive'
import { toUnit } from '../../lib/calc'
import { fmt, todayKey } from '../../lib/date'
import { currentPlan } from '../../store/training'
import { useStore } from '../../store/useStore'
import { Card, Empty, ProgressBar, SectionTitle } from '../ui'

const RECORD_LABELS: Record<RecordType, string> = { max_weight: 'Heaviest', max_reps: 'Most reps', max_volume: 'Best volume', longest_duration: 'Longest' }
const RECOVERY_LABELS = { sleep: 'Sleep (h)', readiness: 'Readiness', fatigue: 'Fatigue (1–5)', difficulty: 'Difficulty (1–5)', satisfaction: 'Satisfaction (1–5)' }

function Comparisons({ title, rows }: { title: string; rows: Comparison[] }) {
  return (
    <Card>
      <SectionTitle title={title} />
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs uppercase text-fog"><th className="pb-2">Metric</th><th>Now</th><th>Before</th><th className="text-right">Change</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-line/60">
              <td className="py-2 font-bold">{r.label}</td><td>{r.current.toLocaleString()}</td><td className="text-fog">{r.previous.toLocaleString()}</td>
              <td className="text-right text-fog">{r.changePct === null ? '—' : `${r.changePct > 0 ? '+' : ''}${r.changePct}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.every((r) => r.changePct === null) && <p className="mt-2 text-xs text-fog">Not enough earlier data to show a percentage.</p>}
    </Card>
  )
}

/** Calculated from what is on screen elsewhere (demo records are labelled by the page banner). */
export function ProgressInsights() {
  const state = useStore()
  const { workouts, weights, checkIns } = state
  const profile = state.profile!
  const unit = profile.unit
  const today = todayKey()
  const weeks = consistency(workouts, profile.daysPerWeek, today)
  const completion = completionRate(currentPlan(state), workouts, today)
  const goal = goalProgress(profile, weights)
  const trend = weightTrend(weights, today)
  const records = personalRecords(workouts)
  const trends = exerciseTrends(workouts).slice(0, 8)
  const muscles = muscleFrequency(workouts, today)
  const recovery = recoveryTrends(checkIns, workouts, today).filter((r) => r.now !== null)

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card>
        <SectionTitle title="Consistency" action={completion && <span className="text-sm font-bold text-lime">Plan: {completion.done}/{completion.due} ({completion.pct}%)</span>} />
        {!workouts.length ? <Empty>No workouts yet.</Empty> : weeks.map((w) => (
          <div key={w.weekStart} className="mb-3">
            <p className="mb-1 flex justify-between text-sm"><span>Week of {fmt(w.weekStart)}</span><span className="text-fog">{w.days} / {w.target} days</span></p>
            <ProgressBar value={w.days} max={w.target} />
          </div>
        ))}
      </Card>

      <Card>
        <SectionTitle title="Goal and weight" />
        {goal.status === 'ok' ? (
          <>
            <p className="mb-2 text-sm">{toUnit(goal.current, unit)} {unit} now · target {toUnit(goal.target, unit)} {unit} · {toUnit(goal.remainingKg, unit)} {unit} to go</p>
            {goal.pct !== null && <><ProgressBar value={goal.pct} max={100} /><p className="mt-1 text-xs text-fog">{goal.pct}% of the way from your first weigh-in</p></>}
          </>
        ) : (
          <p className="text-sm text-fog">
            {goal.status === 'no-target' ? 'Add a target weight in Profile to track progress toward it.'
              : goal.status === 'unsafe' ? 'Your target weight is below a healthy range for your height, so progress toward it isn’t tracked. Please talk to a doctor or dietitian.'
              : 'Log at least two weigh-ins to see progress.'}
          </p>
        )}
        <p className="mt-3 text-sm">{trend ? `Recent trend: ${trend.perWeekKg > 0 ? '+' : ''}${toUnit(trend.perWeekKg, unit)} ${unit} per week (${trend.entries} weigh-ins, 8 weeks).` : 'Weight trend needs 3 weigh-ins over at least 2 weeks.'}</p>
      </Card>

      <Comparisons title="Week vs last week" rows={weeklyComparison(workouts, today)} />
      <Comparisons title="Last 4 weeks vs previous" rows={monthlyComparison(workouts, today)} />

      <Card>
        <SectionTitle title="Exercise trends" />
        {!trends.length ? <Empty>No exercises logged yet.</Empty> : (
          <ul className="divide-y divide-line/60 text-sm">
            {trends.map((x) => (
              <li key={x.exerciseId} className="flex justify-between gap-3 py-2">
                <span className="font-bold">{exerciseById(x.exerciseId).name}</span>
                <span className="shrink-0 text-fog">
                  {x.changePct === null ? `${x.sessions} session${x.sessions > 1 ? 's' : ''}, need 3` : `${x.changePct > 0 ? '+' : ''}${x.changePct}% ${x.weighted ? 'est. strength' : 'reps'}`}
                  {plateaued(workouts.map((w) => ({ ...w, demo: false })), x.exerciseId) && ' · plateau'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <SectionTitle title="Personal records" />
        {!records.length ? <Empty>Records come from your own logged workouts (demo data excluded).</Empty> : (
          <ul className="max-h-72 divide-y divide-line/60 overflow-y-auto text-sm">
            {records.map((r) => (
              <li key={r.exerciseId + r.type} className="flex justify-between gap-3 py-2">
                <span><b>{exerciseById(r.exerciseId).name}</b><span className="block text-xs text-fog">{RECORD_LABELS[r.type]} · {fmt(r.date)}</span></span>
                <span className="display shrink-0 text-xl text-lime">
                  {r.type === 'max_weight' || r.type === 'max_volume' ? `${toUnit(r.value, unit)} ${unit}` : r.type === 'max_reps' ? `${r.value} reps` : `${r.value} ${exerciseById(r.exerciseId).measure}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <SectionTitle title="Muscle frequency" action={<span className="text-xs text-fog">Last 4 weeks</span>} />
        {!muscles.length ? <Empty>Nothing in the last 4 weeks.</Empty> : muscles.map((m) => (
          <div key={m.muscle} className="mb-3">
            <p className="mb-1 flex justify-between text-sm"><span className="font-bold">{m.muscle}</span><span className="text-fog">{m.sets} sets · {m.sessions} sessions</span></p>
            <ProgressBar value={m.sets} max={muscles[0].sets} />
          </div>
        ))}
      </Card>

      <Card>
        <SectionTitle title="Recovery and feedback" action={<span className="text-xs text-fog">14-day average</span>} />
        {!recovery.length ? <Empty>Needs at least 3 check-ins or rated workouts in the last 2 weeks.</Empty> : (
          <ul className="divide-y divide-line/60 text-sm">
            {recovery.map((r) => (
              <li key={r.key} className="flex justify-between py-2"><span className="font-bold">{RECOVERY_LABELS[r.key]}</span><span>{r.now}<span className="text-fog">{r.before !== null ? ` (before: ${r.before})` : ''}</span></span></li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
