import { Check, RefreshCw } from 'lucide-react'
import { useCallback, useState } from 'react'
import { isDone } from '../../engine/schedule'
import { dayLabel, fmt } from '../../lib/date'
import { planConflicts } from '../../store/training'
import { useStore } from '../../store/useStore'
import { RebuildSheet } from './RebuildSheet'
import { Card, SectionTitle, Sheet, cx } from '../ui'
import { SessionPreview } from './SessionPreview'
import type { Training } from './useTraining'

export function WeekStrip({ t }: { t: Training }) {
  const [date, setDate] = useState<string | null>(null)
  const close = useCallback(() => setDate(null), [])
  const day = t.plan?.days.find((d) => d.date === date)
  const [rebuild, setRebuild] = useState(false)
  const closeRebuild = useCallback(() => setRebuild(false), [])
  const state = useStore()
  if (!t.plan) return null
  const conflicts = planConflicts(state, t.plan, t.today)

  return (
    <Card>
      <SectionTitle title="Your week" action={
        <button type="button" onClick={() => setRebuild(true)}className="flex items-center gap-1 text-sm font-bold text-lime"><RefreshCw size={14} /> Rebuild</button>
      } />
      {conflicts.length > 0 && (
        <button type="button" onClick={() => setRebuild(true)} className="mb-3 w-full rounded-2xl border border-ember/40 bg-ember/10 p-3 text-left text-sm">
          {conflicts.length} edited day{conflicts.length > 1 ? 's' : ''} no longer fit your limits. <b className="underline">Review changes</b>
        </button>
      )}
      <Sheet open={rebuild} onClose={closeRebuild} title="Rebuild week">
        {rebuild && <RebuildSheet today={t.today} onDone={closeRebuild} />}
      </Sheet>
      <div className="grid grid-cols-7 gap-1.5">
        {t.plan.days.map((d) => {
          const done = isDone(d, t.input.workouts)
          const training = d.type === 'training' && !d.movedTo && !d.skipped
          const missed = training && !done && d.date < t.today
          const label = done ? 'Done' : missed ? 'Missed' : training ? d.session!.title.split(' ')[0] : d.movedTo ? 'Moved' : d.skipped ? 'Skip' : d.type === 'recovery' ? 'Easy' : 'Rest'
          return (
            <button key={d.date} type="button" onClick={() => setDate(d.date)} aria-label={`${dayLabel(d.date)}: ${label}`}
              className={cx('flex min-w-0 flex-col items-center gap-1 rounded-2xl border py-2.5', d.date === t.today ? 'border-lime' : 'border-line', done && 'bg-lime/15', training && !done && !missed && 'bg-raised')}>
              <span className="text-xs font-bold text-fog">{fmt(d.date, { weekday: 'narrow' })}</span>
              <span className="display grid h-6 place-items-center text-xl">{done ? <Check size={17} className="text-lime" /> : fmt(d.date, { day: 'numeric' })}</span>
              <span className={cx('w-full truncate px-0.5 text-center text-[10px] font-bold', missed ? 'text-ember' : training ? 'text-chalk' : 'text-fog')}>{label}</span>
            </button>
          )
        })}
      </div>
      <Sheet open={!!day} onClose={close} title={day ? dayLabel(day.date) : ''}>
        {day?.type === 'training' && day.session && !day.movedTo
          ? <><h3 className="display mb-2 text-2xl">{day.session.title}</h3><SessionPreview session={day.session} t={t} date={day.date >= t.today ? day.date : undefined} /></>
          : <p className="text-fog">{day?.movedTo ? `This session moved to ${dayLabel(day.movedTo)}.` : day?.type === 'recovery' ? 'Recovery day: an easy walk, gentle mobility and good sleep.' : 'Rest day.'}</p>}
      </Sheet>
    </Card>
  )
}
