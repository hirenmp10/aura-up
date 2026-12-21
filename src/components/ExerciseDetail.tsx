import { Ban, Heart } from 'lucide-react'
import { progressionOf } from '../data/calisthenics'
import { beginnerAlternative, exerciseById } from '../data/exercises'
import { isAllowed } from '../engine/constraints'
import { useExerciseMedia } from '../services/exerciseMedia'
import { useStore } from '../store/useStore'
import type { Exercise } from '../types'
import { ExerciseVideoPlayer } from './ExerciseVideoPlayer'
import { LimitNote, useConstraints } from './LimitNote'
import { Chip } from './ui'

/** Video (when available) plus written guidance. Optional sections show only when filled. */
export function ExerciseDetail({ exercise: e }: { exercise: Exercise }) {
  const muscles = e.primaryMuscles ?? [e.muscle]
  const media = useExerciseMedia(e.id)
  const prefs = useStore((s) => s.exercisePrefs)
  const setPref = useStore((s) => s.setExercisePref)
  const favorite = prefs.favorites.includes(e.id)
  const avoided = prefs.avoided.includes(e.id)
  const constraints = useConstraints()
  // Only suggest other exercises that pass the same limit checks as the plan.
  const suggestable = (id: string) => isAllowed(exerciseById(id), constraints)
  const option = beginnerAlternative(e.id)
  const easier = option && suggestable(option) ? option : undefined
  const step = progressionOf(e.id)
  const ladder = step && [
    `${step.title} ladder, step ${step.index + 1} of ${step.total}.`,
    step.easier && `Easier: ${exerciseById(step.easier).name}.`,
    step.harder && `Next: ${exerciseById(step.harder).name}${suggestable(step.harder) ? '' : ' (not available with your current kit or limits)'}${step.goal ? `, once ${step.goal} feels controlled on two separate days` : ''}.`,
  ].filter(Boolean).join(' ')
  const extra: [string, string | undefined][] = [
    ['Skill ladder', ladder || undefined],
    ...(e.equipment === 'resistance tube' ? [
      ['Setup', 'Nominal rating only. Use compatible grips and fittings. Check the required setup below before starting.'],
      ['Progression', 'Reduce reps or use a lighter owned tube if control slips. Build smooth reps at the same setup before changing tension.'],
    ] as [string,string][] : []),
    ['Easier option', easier && exerciseById(easier).name],
    ['Secondary muscles', e.secondaryMuscles?.join(', ')],
    ['Common mistakes', e.commonMistakes?.join(' · ')],
    ['Breathing', e.breathing],
    ['Alternatives', e.alternativeIds?.filter(suggestable).map((id) => exerciseById(id).name).join(', ')],
  ]
  return (
    <>
      <p className="mb-4 text-sm capitalize text-fog">{muscles.join(', ')} · {e.equipment} · {e.level}</p>
      <div className="mb-3"><LimitNote id={e.id} /></div>
      <div className="mb-4 flex gap-2">
        <Chip active={favorite} onClick={() => setPref(e.id, favorite ? null : 'favorite')}><Heart size={14} className="mr-1 inline" />Favourite</Chip>
        <Chip active={avoided} onClick={() => setPref(e.id, avoided ? null : 'avoid')}><Ban size={14} className="mr-1 inline" />Don’t suggest</Chip>
      </div>
      <ExerciseVideoPlayer key={e.id} media={media} title={e.name} />
      <ol className="mt-4 space-y-3">
        {e.cues.map((c, i) => (
          <li key={c} className="flex gap-3"><span className="display grid size-7 shrink-0 place-items-center rounded-full bg-lime text-ink">{i + 1}</span><span className="pt-0.5">{c}</span></li>
        ))}
      </ol>
      {extra.map(([label, text]) => text && (
        <div key={label} className="mt-4"><h3 className="text-xs font-bold uppercase tracking-wider text-fog">{label}</h3><p className="text-sm">{text}</p></div>
      ))}
    </>
  )
}
