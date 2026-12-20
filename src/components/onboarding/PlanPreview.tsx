import { exerciseById } from '../../data/exercises'
import { GOAL_INFO, primaryGoal, secondaryGoals } from '../../data/goals'
import { constraintsFor, generateWeek } from '../../engine/generator'
import { labels, readModes } from '../../engine/modes'
import { addDays, dayLabel, todayKey } from '../../lib/date'
import { mondayOf } from '../../engine/generator'
import type { ExercisePrefs } from '../../engine/types'
import type { Profile } from '../../types'
import { Button } from '../ui'

/** The first week the answers would produce, built by the same engine that saves it. Nothing is stored here. */
export function previewWeek(profile: Profile, prefs: ExercisePrefs, today = todayKey()) {
  const input = { profile, prefs, workouts: [], adjustments: [], checkIns: [], today }
  return { plan: generateWeek(input), constraints: constraintsFor(input) }
}

export function PlanPreview({ profile, prefs, edit }: { profile: Profile; prefs: ExercisePrefs; edit: (step: number) => void }) {
  const today = todayKey()
  const now = previewWeek(profile, prefs, today)
  const left = now.plan.days.filter((d) => d.type === 'training' && d.session && d.date >= today)
  // Late in the week there may be nothing left to show, so show next week instead.
  const nextWeek = left.length ? null : previewWeek(profile, prefs, addDays(mondayOf(today), 7))
  const { constraints } = nextWeek ?? now
  const training = nextWeek ? nextWeek.plan.days.filter((d) => d.type === 'training' && d.session) : left
  const modes = readModes(profile.training)?.modes
  const secondary = secondaryGoals(profile)
  const where = modes?.length ? modes.map((m) => labels[m]).join(' + ') : { home: 'Home', gym: 'Gym', both: 'Home and gym' }[profile.location]
  const row = 'flex items-start justify-between gap-3 border-b border-line py-2 text-sm last:border-0'
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-line bg-panel p-4">
        <div className={row}><span><b>Goal</b><br /><span className="text-fog">{GOAL_INFO[primaryGoal(profile)].label}{secondary.length ? ` · also ${secondary.map((g) => GOAL_INFO[g].label.toLowerCase()).join(', ')}` : ''}</span></span><Button type="button" variant="ghost" className="!min-h-9 !px-3 text-xs" onClick={() => edit(1)}>Edit</Button></div>
        <div className={row}><span><b>Schedule</b><br /><span className="text-fog">{profile.trainingDays.length} days a week · about {profile.sessionMinutes} min · {profile.intensity} · {profile.experience}</span></span><Button type="button" variant="ghost" className="!min-h-9 !px-3 text-xs" onClick={() => edit(2)}>Edit</Button></div>
        <div className={row}><span><b>Training</b><br /><span className="text-fog">{where}</span></span><Button type="button" variant="ghost" className="!min-h-9 !px-3 text-xs" onClick={() => edit(3)}>Edit</Button></div>
        {prefs.avoided.length > 0 && <div className={row}><span><b>Leaving out</b><br /><span className="text-fog">{prefs.avoided.map((id) => exerciseById(id).name).join(', ')}</span></span><Button type="button" variant="ghost" className="!min-h-9 !px-3 text-xs" onClick={() => edit(4)}>Edit</Button></div>}
      </div>
      <p className="text-xs font-bold uppercase tracking-wider text-fog">{nextWeek ? 'Your first week starts Monday' : 'Coming up this week'}</p>
      <ol className="space-y-2" aria-label="Your first week">
        {training.map((d) => (
          <li key={d.date} className="rounded-2xl bg-panel p-3">
            <p className="text-xs font-bold uppercase text-lime">{dayLabel(d.date)}</p>
            <p className="font-bold">{d.session!.title} · about {d.session!.minutes} min</p>
            <p className="text-xs text-fog">{d.session!.exercises.map((p) => exerciseById(p.exerciseId).name).join(' · ')}</p>
          </li>
        ))}
      </ol>
      {constraints.notes.length > 0 && <ul className="list-disc pl-4 text-xs text-fog">{constraints.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      <p className="text-xs text-fog">A preview from your answers. It’s saved when you start, and it adapts as you log workouts and check-ins.</p>
    </div>
  )
}
