/** "Personalised for you": what the app changed in a ready-made workout, and why, with a switch back to standard. */
import { BookOpen, Ruler, Sliders, User } from 'lucide-react'
import { useMemo, useState } from 'react'
import { exerciseById } from '../../data/exercises'
import { applyFit, fitFor, type Change, type Fit, type PlanItem, type Reason } from '../../engine/personalise'
import { useStore } from '../../store/useStore'

const KEY = 'fitnessapp:personalise'
const ICON: Record<Reason['basis'], typeof BookOpen> = { research: BookOpen, standard: Ruler, rule: Sliders, you: User }
const LABEL: Record<Reason['basis'], string> = { research: 'Published data', standard: 'Health standard', rule: 'App rule', you: 'Your settings' }

/** The fit for workouts whose plan key starts with `prefix`, or null while the person has chosen the standard plan. */
export function usePersonalFit(prefix: string) {
  const profile = useStore((s) => s.profile)
  const workouts = useStore((s) => s.workouts)
  const [on, setOnState] = useState(() => { try { return localStorage.getItem(KEY) !== 'off' } catch { return true } })
  const setOn = (v: boolean) => { setOnState(v); try { localStorage.setItem(KEY, v ? 'on' : 'off') } catch { /* storage off */ } }
  const fit = useMemo(() => (profile && on ? fitFor(profile, workouts, prefix) : null), [profile, workouts, prefix, on])
  return { fit, on, setOn }
}

/** Applies the fit (if any) to a plan. */
export function fitted(items: PlanItem[], fit: Fit | null): { items: PlanItem[]; changes: Change[] } {
  return fit ? applyFit(items, fit) : { items, changes: [] }
}

export function FitCard({ fit, changes, on, setOn }: { fit: Fit | null; changes: Change[]; on: boolean; setOn: (v: boolean) => void }) {
  const reasons = fit?.reasons ?? []
  return (
    <section className="mt-4 rounded-2xl border border-lime/30 bg-lime/[0.06] p-4" data-testid="personal-fit" aria-label="Personalised for you">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xs font-extrabold uppercase tracking-widest text-lime">{on ? 'Personalised for you' : 'Standard plan'}</h3>
        <button type="button" className="text-xs font-bold text-fog underline" onClick={() => setOn(!on)}>{on ? 'Use the standard plan' : 'Personalise it'}</button>
      </div>
      {on && (reasons.length || changes.length
        ? <ul className="mt-2 space-y-2 text-sm">
            {reasons.map((r) => {
              const Icon = ICON[r.basis]
              return <li key={r.text} className="flex gap-2"><Icon size={15} className="mt-0.5 shrink-0 text-lime" aria-label={LABEL[r.basis]} /><span>{r.text} <span className="text-[11px] text-fog">· {LABEL[r.basis]}</span></span></li>
            })}
            {changes.map((c) => (
              <li key={c.from} className="flex gap-2"><Sliders size={15} className="mt-0.5 shrink-0 text-lime" />
                <span>{c.to ? `${exerciseById(c.from).name} → ${exerciseById(c.to).name}` : `${exerciseById(c.from).name} left out: no safe swap`}</span></li>
            ))}
          </ul>
        : <p className="mt-2 text-sm text-fog">Your age, body and settings need no change to this plan. Rate the workout when you finish and the next one adjusts.</p>)}
      {on && <p className="mt-3 text-[11px] text-fog">Based on group averages and your answers, not a fitness test of you. Stop if anything hurts.</p>}
    </section>
  )
}
