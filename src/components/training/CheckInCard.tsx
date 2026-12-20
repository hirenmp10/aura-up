import { HeartPulse } from 'lucide-react'
import { useCallback, useState } from 'react'
import { SUGGESTION_LABELS } from '../../engine/readiness'
import { AREA_LABELS, type Area, type CheckIn } from '../../engine/types'
import { useStore } from '../../store/useStore'
import { Toggle } from '../ProfileFields'
import { Rings } from '../Rings'
import { Button, Card, Chip, SectionTitle, Sheet, Stepper, cx } from '../ui'
import type { Training } from './useTraining'

const SCALES = [
  ['sleepQuality', 'Sleep quality', 'Poor', 'Great'],
  ['energy', 'Energy', 'Low', 'High'],
  ['soreness', 'Muscle soreness', 'None', 'Very sore'],
  ['stress', 'Stress', 'Calm', 'Very stressed'],
  ['motivation', 'Motivation', 'Low', 'High'],
] as const

export function CheckInCard({ t }: { t: Training }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const r = t.readiness
  return (
    <Card id="check-in">
      <SectionTitle title="Readiness" action={r && <button type="button" onClick={() => setOpen(true)} className="text-sm font-bold text-lime">Update</button>} />
      {r ? (
        <>
          <div className="flex items-center gap-4">
            <Rings size={84} stroke={9} rings={[{ label: 'Readiness', value: r.score, max: 100, color: r.care ? '#ff8a4c' : '#c8f542' }]}>
              <span className="display text-2xl">{r.score}</span>
            </Rings>
            <div>
              <p className="display text-2xl">{SUGGESTION_LABELS[r.suggestion]}</p>
              <ul className="text-sm text-fog">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          </div>
          {r.care && <p role="alert" className="mt-3 rounded-2xl border border-ember/40 bg-ember/10 p-3 text-sm">{r.care}</p>}
          <p className="mt-3 text-xs text-fog">A non-medical estimate from your own answers.</p>
        </>
      ) : (
        <>
          <p className="mb-4 text-sm text-fog">A 20-second check-in adjusts today’s session to how you feel.</p>
          <Button className="w-full" onClick={() => setOpen(true)}><HeartPulse size={16} /> Daily check-in</Button>
        </>
      )}
      <Sheet open={open} onClose={close} title="How are you today?">
        {open && <CheckInForm initial={t.checkIn} date={t.today} onDone={close} />}
      </Sheet>
    </Card>
  )
}

function CheckInForm({ initial, date, onDone }: { initial?: CheckIn; date: string; onDone: () => void }) {
  const [c, setC] = useState<Partial<CheckIn>>(initial ?? { sleepHours: 7, painAreas: [], redFlag: false })
  const set = (patch: Partial<CheckIn>) => setC((x) => ({ ...x, ...patch }))
  const pain = c.painAreas ?? []
  const complete = SCALES.every(([k]) => c[k])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-sm font-bold">Hours slept</span>
        <Stepper label="hours slept" value={c.sleepHours ?? 7} min={0} max={14} step={0.5} onChange={(sleepHours) => set({ sleepHours })} />
      </div>
      {SCALES.map(([key, label, low, high]) => (
        <fieldset key={key}>
          <legend className="mb-1.5 text-sm font-bold">{label}</legend>
          <div className="grid grid-cols-5 gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" aria-pressed={c[key] === n} aria-label={`${label} ${n} of 5`} onClick={() => set({ [key]: n })}
                className={cx('display min-h-10 rounded-xl border text-xl', c[key] === n ? 'border-lime bg-lime text-ink' : 'border-line text-fog')}>{n}</button>
            ))}
          </div>
          <p className="mt-1 flex justify-between text-xs text-fog"><span>{low}</span><span>{high}</span></p>
        </fieldset>
      ))}
      <fieldset>
        <legend className="mb-2 text-sm font-bold">Any pain? (leave empty if none)</legend>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(AREA_LABELS) as Area[]).map((a) => (
            <Chip key={a} active={pain.includes(a)} onClick={() => set({ painAreas: pain.includes(a) ? pain.filter((x) => x !== a) : [...pain, a] })}>{AREA_LABELS[a]}</Chip>
          ))}
        </div>
      </fieldset>
      <Toggle label="Chest pain, dizziness, fainting, unusual breathlessness, fever, or severe or sharp pain?" checked={!!c.redFlag} onChange={(redFlag) => set({ redFlag })} />
      <Button className="w-full" disabled={!complete} onClick={() => { useStore.getState().saveCheckIn({ ...(c as CheckIn), painAreas: pain, redFlag: !!c.redFlag, date }); onDone() }}>
        Save check-in
      </Button>
    </div>
  )
}
