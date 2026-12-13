import { exerciseById } from '../../data/exercises'
import { dayLabel } from '../../lib/date'
import { planConflicts, regenerate } from '../../store/training'
import { useStore } from '../../store/useStore'
import { Button } from '../ui'

const names = (ids: string[]) => ids.map((id) => exerciseById(id)?.name ?? id).join(', ') || 'nothing'

/** Shows what rebuilding the week would change before anything is overwritten. */
export function RebuildSheet({ today, onDone }: { today: string; onDone: () => void }) {
  const state = useStore()
  const next = regenerate(state, today)
  const current = state.weekPlans.find((p) => p.weekStart === next?.weekStart)
  if (!next) return null
  const upcoming = next.days.filter((d) => d.date >= today)
  const kept = upcoming.filter((d) => d.edited || d.movedTo || d.skipped)
  const conflicts = planConflicts(state, next, today)
  const changed = upcoming.filter((d) => {
    if (conflicts.some((c) => c.date === d.date)) return true
    const old = current?.days.find((x) => x.date === d.date)
    return JSON.stringify(old?.session?.exercises) !== JSON.stringify(d.session?.exercises)
  })
  const run = (discard: boolean) => { useStore.getState().rebuildPlan(discard); onDone() }

  return (
    <div className="space-y-4 text-sm">
      <section>
        <h3 className="mb-1 font-bold">Will be updated</h3>
        {changed.length ? <ul className="text-fog">{changed.map((d) => <li key={d.date}>{dayLabel(d.date)}: {d.session?.title ?? 'Rest'}</li>)}</ul> : <p className="text-fog">Nothing would change.</p>}
      </section>
      {kept.length > 0 && (
        <section>
          <h3 className="mb-1 font-bold">Your edits that are kept</h3>
          <ul className="text-fog">{kept.map((d) => <li key={d.date}>{dayLabel(d.date)}: {d.movedTo ? 'moved' : d.skipped ? 'skipped' : d.session?.title}</li>)}</ul>
        </section>
      )}
      {conflicts.length > 0 && (
        <section className="rounded-2xl border border-ember/40 bg-ember/10 p-3">
          <h3 className="mb-1 font-bold">Conflicts with your current limits or equipment</h3>
          <ul>{conflicts.map((c) => <li key={c.date}>{dayLabel(c.date)}: replace {names(c.removed)} with {names(c.added)}</li>)}</ul>
        </section>
      )}
      <Button className="w-full" onClick={() => run(false)}>{conflicts.length ? 'Fix conflicts, keep other edits' : 'Rebuild, keep my edits'}</Button>
      {kept.length > 0 && <Button variant="danger" className="w-full" onClick={() => run(true)}>Discard my edits and rebuild</Button>}
      <Button variant="ghost" className="w-full" onClick={onDone}>Cancel</Button>
    </div>
  )
}
