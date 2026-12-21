import poses from '../data/exercisePoses.json'
import type { ExerciseMedia } from '../types'
import { ExerciseVideoPlayer } from './ExerciseVideoPlayer'

type Pose = [camera: 'front' | 'side', start: string, end: string, movement: string]
const POSES = poses as unknown as Record<string, Pose>

/** The written start, movement and finish for an exercise, or null when none has been written. */
export function writtenDemo(exerciseId: string) {
  const pose = POSES[exerciseId]
  return pose ? { camera: pose[0], start: pose[1], movement: pose[3], finish: pose[2] } : null
}

/**
 * One demonstration block for any screen. A video appears only once a qualified review has
 * approved that exact file (see scripts/media.mjs); until then the written guide is all there is,
 * and it says so. Nothing here is generated or fetched from third parties.
 */
export function ExerciseDemo({ exerciseId, title, media }: { exerciseId: string; title: string; media?: ExerciseMedia }) {
  const written = writtenDemo(exerciseId)
  return (
    <section aria-label={`How to do ${title}`} className="space-y-3">
      <ExerciseVideoPlayer key={exerciseId} media={media} title={title} />
      {written && (
        <dl className="grid gap-2 rounded-2xl border border-line p-3 text-sm sm:grid-cols-3">
          {([['Start', written.start], ['Move', written.movement], ['Finish', written.finish]] as const).map(([label, text]) => (
            <div key={label}>
              <dt className="text-xs font-bold uppercase tracking-wider text-fog">{label}</dt>
              <dd>{text}</dd>
            </div>
          ))}
          <p className="text-[11px] text-fog sm:col-span-3">Written guide. Watch yourself from the {written.camera} to check it.</p>
        </dl>
      )}
    </section>
  )
}
