import { protectedAreas } from '../engine/constraints'
import { readLimitations } from '../engine/limitations'
import { AREA_LABELS, type Area } from '../engine/types'
import type { Profile } from '../types'
import { Button, Chip, Field, inputClass } from './ui'

/** Structured limitations, with the optional note turned into questions rather than assumptions. */
export function LimitationFields({ value: p, onChange }: { value: Profile; onChange: (patch: Partial<Profile>) => void }) {
  const reading = readLimitations(p.limitations)
  const selected = protectedAreas(p)
  const decide = (area: Area, protect: boolean) => {
    const avoid = new Set(selected)
    const ok = new Set(p.okAreas ?? [])
    if (protect) { avoid.add(area); ok.delete(area) } else { avoid.delete(area); ok.add(area) }
    onChange({ avoidAreas: [...avoid], okAreas: [...ok] })
  }
  const unanswered = reading.ambiguous.filter((a) => !p.avoidAreas?.includes(a) && !p.okAreas?.includes(a))
  const question = (text: string, yes: () => void, no: () => void) => (
    <div role="group" aria-label={text} className="rounded-2xl border border-ember/40 bg-ember/10 p-3 text-sm">
      <p className="mb-2">{text}</p>
      <div className="flex gap-2">
        <Button className="!min-h-9" onClick={yes}>Yes</Button>
        <Button variant="ghost" className="!min-h-9" onClick={no}>No</Button>
      </div>
    </div>
  )

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Body areas to protect">
        <p className="mb-2 text-xs font-bold uppercase tracking-wider text-fog">Body areas to protect (none if you’re fine)</p>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(AREA_LABELS) as Area[]).map((a) => <Chip key={a} active={selected.includes(a)} onClick={() => decide(a, !selected.includes(a))}>{AREA_LABELS[a]}</Chip>)}
          <Chip active={p.noImpact ?? reading.noImpact} onClick={() => onChange({ noImpact: !(p.noImpact ?? reading.noImpact) })}>No jumping</Chip>
          <Chip active={p.medicalCondition ?? reading.medical} onClick={() => onChange({ medicalCondition: !(p.medicalCondition ?? reading.medical) })}>Health condition</Chip>
        </div>
      </div>
      <Field label="Notes (optional)">
        <textarea className={inputClass} rows={2} maxLength={1000} value={p.limitations} placeholder="e.g. sore left knee" onChange={(e) => onChange({ limitations: e.target.value })} />
      </Field>
      {unanswered.map((a) => (
        <div key={a}>{question(`Your note mentions your ${AREA_LABELS[a].toLowerCase()}. Should workouts protect it? It is protected until you answer.`, () => decide(a, true), () => decide(a, false))}</div>
      ))}
      {reading.medical && p.medicalCondition === undefined &&
        question('Your note may describe a health condition. Is that right? Training is kept light until you answer.', () => onChange({ medicalCondition: true }), () => onChange({ medicalCondition: false }))}
    </div>
  )
}
