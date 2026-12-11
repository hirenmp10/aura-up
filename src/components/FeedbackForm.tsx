import { Check } from 'lucide-react'
import { useState } from 'react'
import { useStore } from '../store/useStore'
import type { WorkoutFeedback } from '../types'
import { Toggle } from './ProfileFields'
import { Button, Card, cx, inputClass } from './ui'

const SCALES = [
  ['difficulty', 'Difficulty', 'Very easy', 'Very hard'],
  ['energy', 'Energy level', 'Drained', 'Energised'],
  ['fatigue', 'Fatigue', 'Fresh', 'Exhausted'],
  ['satisfaction', 'Satisfaction', 'Poor', 'Great'],
] as const

export function FeedbackForm({ workoutId }: { workoutId: string }) {
  const save = useStore((s) => s.saveFeedback)
  const [ratings, setRatings] = useState<Partial<WorkoutFeedback>>({})
  const [discomfort, setDiscomfort] = useState(false)
  const [notes, setNotes] = useState('')
  const [saved, setSaved] = useState(false)
  const complete = SCALES.every(([key]) => ratings[key])

  if (saved) return <p role="status" className="mt-6 flex items-center justify-center gap-2 font-bold text-lime"><Check size={18} /> Feedback saved</p>

  return (
    <Card className="mt-6 text-left">
      <h2 className="display mb-4 text-2xl">How did it go? <span className="text-sm text-fog">Optional</span></h2>
      <div className="space-y-4">
        {SCALES.map(([key, label, low, high]) => (
          <fieldset key={key}>
            <legend className="mb-1.5 text-sm font-bold">{label}</legend>
            <div className="grid grid-cols-5 gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" aria-pressed={ratings[key] === n} aria-label={`${label} ${n} of 5`} onClick={() => setRatings((r) => ({ ...r, [key]: n }))}
                  className={cx('display min-h-11 rounded-xl border text-xl transition active:scale-90', ratings[key] === n ? 'border-lime bg-lime text-ink' : 'border-line text-fog')}>{n}</button>
              ))}
            </div>
            <p className="mt-1 flex justify-between text-xs text-fog"><span>{low}</span><span>{high}</span></p>
          </fieldset>
        ))}
        <Toggle label="Any exercise discomfort or pain?" checked={discomfort} onChange={setDiscomfort} />
        {discomfort && (
          <>
            <textarea aria-label="Describe the discomfort" className={inputClass} rows={2} maxLength={1000} placeholder="Which exercise, and where?" value={notes} onChange={(e) => setNotes(e.target.value)} />
            <p className="text-xs text-ember">If pain is sharp or persists, stop and see a qualified professional.</p>
          </>
        )}
      </div>
      <Button className="mt-5 w-full" disabled={!complete} onClick={() => { save(workoutId, { ...(ratings as WorkoutFeedback), discomfort, discomfortNotes: discomfort ? notes.trim() : '' }); setSaved(true) }}>
        Save feedback
      </Button>
    </Card>
  )
}
