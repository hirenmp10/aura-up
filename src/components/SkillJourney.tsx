import { CheckCircle2, Circle, Lock, Target } from 'lucide-react'
import { skillJourney, type StepView } from '../engine/skills'
import { dayLabel, todayKey } from '../lib/date'
import { useStore } from '../store/useStore'
import { useConstraints } from './LimitNote'
import { Card, SectionTitle, cx } from './ui'

const ICON = { goal: CheckCircle2, practising: Target, 'not started': Circle, restricted: Lock }

/** Each calisthenics path step by step, from the user's own logged sets. */
export function SkillJourney() {
  const c = useConstraints()
  const workouts = useStore((s) => s.workouts)
  const ladders = skillJourney(workouts, todayKey(), c)
  return (
    <Card>
      <SectionTitle title="Skill journey" />
      <p className="mb-3 text-xs text-fog">Reaching a step’s goal once isn’t mastery. Move on after two separate days you rate comfortable and controlled, without pain. Assisted sets are shown but don’t count towards a goal.</p>
      <div className="space-y-2">
        {ladders.map((l) => (
          <details key={l.id} className="rounded-2xl bg-raised/60 p-3" data-testid="skill-ladder">
            <summary className="cursor-pointer list-none">
              <span className="flex items-center justify-between gap-2">
                <b>{l.title}</b>
                <span className="text-xs text-fog">Step {l.current + 1} of {l.steps.length}</span>
              </span>
              <span className="mt-1 flex gap-1" aria-hidden>
                {l.steps.map((s, i) => <span key={s.id} className={cx('h-1.5 flex-1 rounded-full', s.state === 'goal' ? 'bg-lime' : s.state === 'practising' ? 'bg-lime/40' : i === l.current ? 'bg-fog/50' : 'bg-line')} />)}
              </span>
              <span className="mt-1 block text-xs text-fog">Now: {l.steps[l.current].name}{l.next ? ` · next: ${l.next.name}` : ' · final step here'}</span>
              {l.review && <span className="mt-1 block text-xs font-bold text-lime">Two comfortable, controlled days logged. Review {l.next!.name}, with a trainer if it’s new to you.</span>}
            </summary>
            <ol className="mt-3 space-y-1.5">
              {l.steps.map((s, i) => <Step key={s.id} s={s} prerequisite={i ? l.steps[i - 1].name : undefined} />)}
            </ol>
            {l.note && <p className="mt-2 text-xs text-fog">{l.note}</p>}
          </details>
        ))}
      </div>
    </Card>
  )
}

function Step({ s, prerequisite }: { s: StepView; prerequisite?: string }) {
  const Icon = ICON[s.state]
  return (
    <li className="flex gap-2 text-sm">
      <Icon size={16} className={cx('mt-0.5 shrink-0', s.state === 'goal' ? 'text-lime' : 'text-fog')} aria-label={s.state} />
      <span className="min-w-0">
        <span className="font-bold">{s.name}</span>{s.goal && <span className="text-xs text-fog"> · goal {s.goal}</span>}
        <span className="block text-xs text-fog">
          {s.sessions ? `${s.sessions} session${s.sessions > 1 ? 's' : ''} · best ${s.best} ${s.unit} · last ${dayLabel(s.last!)}` : s.state === 'restricted' ? s.reason : prerequisite ? `Builds on ${prerequisite}` : 'Starting point'}
          {s.goalOn && ` · goal reached ${dayLabel(s.goalOn)}`}
          {s.assistedSessions > 0 && ` · ${s.assistedSessions} assisted`}
        </span>
      </span>
    </li>
  )
}
