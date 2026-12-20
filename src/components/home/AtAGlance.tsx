import { Award, CalendarCheck, CalendarClock } from 'lucide-react'
import { Link } from 'react-router-dom'
import { achievements } from '../../data/achievements'
import { exerciseById } from '../../data/exercises'
import { nextWorkout, weekStreak } from '../../engine/motivation'
import { dayLabel } from '../../lib/date'
import { useStore } from '../../store/useStore'
import type { Training } from '../training/useTraining'
import { Card, ProgressBar } from '../ui'

/** Three numbers worth a glance, from the user's own records only. */
export function AtAGlance({ t }: { t: Training }) {
  const s = useStore()
  const real = s.workouts.filter((w) => !w.demo)
  const target = s.profile!.trainingDays.length
  const streak = weekStreak(real, target, t.today)
  const next = nextWorkout(t.plan, real, t.today)
  const badges = achievements({
    workouts: real, food: s.food.filter((f) => !f.demo), water: s.water.filter((w) => !w.demo),
    weights: s.weights.filter((w) => !w.demo), targets: s.targets, targetDays: target,
  })
  const earned = badges.filter((b) => b.unlocked)
  const closest = badges.filter((b) => !b.unlocked).sort((a, b) => b.value / b.goal - a.value / a.goal)[0]
  const tile = 'flex min-w-0 flex-col gap-1 rounded-2xl bg-raised/60 p-3'
  return (
    <Card className="!p-3">
      <div className="grid gap-2 sm:grid-cols-3" data-testid="at-a-glance">
        <Link to="/progress" className={tile}>
          <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-fog"><CalendarCheck size={14} /> This week</span>
          <span className="display text-2xl">{streak.thisWeek}<span className="text-base text-fog"> / {target} workouts</span></span>
          <ProgressBar value={streak.thisWeek} max={target} />
          <span className="text-xs text-fog">{!real.length ? 'Log your first workout to start a streak.' : streak.metThisWeek ? 'Weekly target met. Rest days count too.' : streak.weeks ? `${streak.weeks}-week streak so far` : 'Rest days never break a streak.'}</span>
        </Link>
        <Link to="/calendar" className={tile}>
          <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-fog"><CalendarClock size={14} /> Up next</span>
          {next ? <>
            <span className="truncate font-bold">{next.date === t.today ? 'Today' : dayLabel(next.date)} · {next.session!.title}</span>
            <span className="truncate text-xs text-fog">About {next.session!.minutes} min · {next.session!.exercises.slice(0, 3).map((p) => exerciseById(p.exerciseId).name).join(', ')}</span>
          </> : <span className="text-sm text-fog">Nothing else planned this week. Enjoy the rest.</span>}
        </Link>
        <Link to="/progress?tab=awards" className={tile}>
          <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-fog"><Award size={14} /> Achievements</span>
          {earned.length ? <span className="truncate font-bold">{earned.length} earned · latest “{earned.at(-1)!.title}”</span> : <span className="font-bold">None yet</span>}
          {closest && <span className="truncate text-xs text-fog">Next: {closest.title}, {closest.value} / {closest.goal}</span>}
        </Link>
      </div>
    </Card>
  )
}
