import { exerciseById } from '../data/exercises'
import { resolve, useSync } from '../services/sync/controller'
import type { Conflict } from '../services/sync/engine'
import type { Row } from '../services/sync/rows'
import type { ChallengePick, CustomExercise, MeasureGoal, Measurement, ScheduledWorkout, Soreness, WorkoutTemplate } from '../types'
import { Button } from './ui'

const LABELS: Partial<Record<Conflict['table'], string>> = {
  profiles: 'Personal details', fitness_goals: 'Goals and targets', training_preferences: 'Training preferences',
  nutrition_settings: 'Nutrition settings', coaching_preferences: 'Coaching memory', weight_history: 'Weigh-in',
  nutrition_logs: 'Food entry', hydration_logs: 'Water entry', workout_sessions: 'Workout', exercise_sets: 'Workout set',
  recovery_logs: 'Check-in', workout_plans: 'Weekly plan', meal_plans: 'Meal plan', custom_foods: 'Custom food',
  training_adjustments: 'Suggestion', coach_conversations: 'Conversation',
}
const SHOWN = ['display_name', 'name', 'title', 'weight_kg', 'current_weight_kg', 'amount_ml', 'quantity', 'kcal', 'daily_kcal', 'duration_min', 'logged_on', 'performed_on', 'recorded_on', 'week_start', 'client_id', 'session_minutes', 'primary_goal']

/** Records kept in `user_records`: what each is called, and the parts a person can compare. */
const RECORDS: Record<string, [string, (c: any) => string]> = {
  template: ['Saved workout', (c: WorkoutTemplate) => `${c.name}: ${c.items.map((x) => {
    const e = exerciseById(x.exerciseId)
    const unit = e?.measure === 'sec' ? ' sec' : e?.measure === 'min' ? ' min' : ' reps'
    return `${x.linked ? '+ ' : ''}${e?.name ?? x.exerciseId} ${x.sets}×${x.reps}${unit}${x.weightKg ? ` at ${x.weightKg} kg` : ''}, rest ${x.restSec} s`
  }).join('; ')}`],
  exercise: ['Custom exercise', (c: CustomExercise) => [c.name, c.muscle, c.equipment, !c.limits ? 'not checked against limits' : c.limits.stresses.length ? `loads ${c.limits.stresses.join(', ')}` : 'loads no listed area', c.archived && 'removed'].filter(Boolean).join(' · ')],
  scheduled: ['Scheduled workout', (c: ScheduledWorkout) => `${c.name} on ${c.date}`],
  measurement: ['Body measurement', (c: Measurement) => `${c.date}: ${Object.entries(c.values).map(([k, v]) => `${k} ${v} cm`).join(', ')}`],
  measure_goal: ['Measurement goal', (c: MeasureGoal) => `${c.part} target ${c.targetCm} cm`],
  soreness: ['Soreness report', (c: Soreness) => `${c.date}: ${c.muscle}, level ${c.level}`],
  challenge: ['Weekly challenge', (c: ChallengePick) => `Week of ${c.weekStart}: ${c.challengeId}`],
  preference: ['Preference', describePreference],
  workout_extra: ['Workout notes and feedback', (c: { notes?: Record<string, string>; skippedIds?: string[]; practice?: Record<string, unknown> }) => [
    c.notes && Object.entries(c.notes).map(([id, note]) => `${exerciseById(id)?.name ?? id}: “${note}”`).join('; '),
    c.skippedIds?.length && `${c.skippedIds.length} skipped`,
    c.practice && `feedback on ${Object.keys(c.practice).length} exercise${Object.keys(c.practice).length === 1 ? '' : 's'}`,
  ].filter(Boolean).join(' · ') || 'No notes'],
}

const PREFERENCES: Record<string, string> = { goals: 'Goals', training: 'Training modes and tubes', tone: 'Coaching style', celebrated: 'Celebrated milestones' }

function describePreference(c: Record<string, any>) {
  if (c.primary) return `Main goal ${c.primary}${c.secondary?.length ? `, also ${c.secondary.join(', ')}` : ''}`
  if (c.modes) return [`Modes: ${c.modes.join(', ') || 'none'}`, c.ratings?.length && `tubes ${c.ratings.map((lb: number) => `${lb} lb${c.colours?.[lb] ? ` ${c.colours[lb]}` : ''}`).join(', ')}`].filter(Boolean).join(' · ')
  if (c.tone) return `Coaching style: ${c.tone}`
  if (c.ids) return `${c.ids.length} milestones celebrated`
  return 'Edited'
}

export function conflictLabel(c: Conflict) {
  if (c.table !== 'user_records') return LABELS[c.table] ?? 'Record'
  const row = c.mine ?? c.theirs
  if (row?.kind === 'preference') return PREFERENCES[String(row.client_id).slice('preference:'.length)] ?? 'Preference'
  return RECORDS[String(row?.kind)]?.[0] ?? 'Record'
}

export function describeVersion(row: Row | null) {
  if (row === null) return 'Deleted'
  const record = RECORDS[String(row.kind)]
  if (record && row.content) return record[1](row.content)
  return SHOWN.filter((k) => row[k] != null).slice(0, 4).map((k) => `${k.replaceAll('_', ' ')}: ${row[k]}`).join(' · ') || 'Edited'
}

export function SyncConflicts() {
  const conflicts = useSync((s) => s.conflicts)
  if (!conflicts.length) return null
  return (
    <div className="mb-4 rounded-2xl border border-ember/50 p-3" data-testid="conflicts">
      <p className="mb-2 text-sm font-bold text-ember">
        {conflicts.length === 1 ? 'One record was' : `${conflicts.length} records were`} changed here and on another device. Choose which to keep.
      </p>
      <ul className="space-y-3">
        {conflicts.map((c) => (
          <li key={c.key} className="text-sm">
            <p className="font-bold">{conflictLabel(c)}</p>
            <p className="text-fog">This device — {describeVersion(c.mine)}</p>
            <p className="mb-2 text-fog">Other device — {describeVersion(c.theirs)}</p>
            <div className="flex gap-2">
              <Button variant="ghost" className="!min-h-9" onClick={() => void resolve(c, 'mine')}>Keep this device’s</Button>
              <Button variant="ghost" className="!min-h-9" onClick={() => void resolve(c, 'theirs')}>Keep the other</Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
