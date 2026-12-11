/**
 * Front and back muscle map drawn in SVG. It is a simplified diagram, not an anatomical model.
 * A future 3D viewer only needs to accept the same `AnatomyViewProps`.
 */
import { MUSCLE_GROUPS } from '../data/muscles'
import type { MuscleGroup } from '../types'

export interface AnatomyViewProps {
  side: 'front' | 'back'
  /** 0 (not trained) to 1 (most trained) */
  intensity: Partial<Record<MuscleGroup, number>>
  selected: MuscleGroup | null
  onSelect: (muscle: MuscleGroup) => void
}

/** Shapes for the left half; each is mirrored to make the right. The figure is 200 wide. */
const FRONT: [MuscleGroup, string][] = [
  ['shoulders', 'M72 72c-13 0-22 9-22 22 0 5 2 8 5 8 4-9 11-15 20-18z'],
  ['chest', 'M99 82c-12-4-24-2-27 7-3 12 2 24 13 26 7 1 12-2 14-5z'],
  ['biceps', 'M53 105c-6 2-9 14-10 28 0 8 3 12 7 12 6-1 11-14 12-27 0-9-3-15-9-13z'],
  ['forearms', 'M42 150c-6 6-11 28-13 45l9 3c6-12 13-29 13-42 0-6-4-9-9-6z'],
  ['abs', 'M99 119H87c-3 0-4 3-4 8v52c0 9 8 17 16 20z'],
  ['obliques', 'M80 117c-5 3-8 8-8 14l3 40c1 6 4 10 6 12-2-22-2-44-1-66z'],
  ['quads', 'M95 203l-22-14c-7 18-8 50-2 80 2 8 5 12 10 12 8-1 13-22 14-45z'],
]
const BACK: [MuscleGroup, string][] = [
  ['upper_back', 'M99 62c-3 9-12 13-24 15 8 6 14 16 16 28l8 12z'],
  ['shoulders', 'M72 76c-13 0-22 8-22 19 0 5 2 8 5 8 5-8 12-14 21-17z'],
  ['triceps', 'M54 105c-6 1-10 13-11 28 0 8 3 12 7 12 6-2 11-14 12-28 0-8-3-13-8-12z'],
  ['forearms', 'M42 150c-6 6-11 28-13 45l9 3c6-12 13-29 13-42 0-6-4-9-9-6z'],
  ['lats', 'M76 90c-3 14-3 33 7 54l9 9c3-16 3-31-2-43-3-9-8-16-14-20z'],
  ['lower_back', 'M99 122l-6 12c0 11-2 20-6 27l4 14h8z'],
  ['glutes', 'M99 180H84c-9 3-13 14-12 26 2 10 10 15 18 13l9-7z'],
  ['hamstrings', 'M73 218c-4 17-4 40 2 58 2 6 5 9 9 9 7-2 11-20 11-40l-1-24c-7 5-15 4-21-3z'],
  ['calves', 'M76 296c-6 11-7 29-2 45 2 7 4 10 6 10 6-1 11-18 11-33 0-14-6-25-15-22z'],
]

const SILHOUETTE = 'M100 12c11 0 18 9 18 21 0 9-4 16-8 20v8c8 6 20 8 28 12 11 5 17 15 18 30 7 17 6 33 8 47 6 14 10 32 11 47l3 14-8 3-6-14c-5-15-13-29-16-45-6-10-10-24-12-34-1 12-6 22-7 34-1 10 4 20 5 34 1 25-1 55-6 80 3 14 5 28 1 45l-5 38 8 14-18 1-3-20-5-40c-2-15-6-40-8-60h-16c-2 20-6 45-8 60l-5 40-3 20-18-1 8-14-5-38c-4-17-2-31 1-45-5-25-7-55-6-80 1-14 6-24 5-34-1-12-6-22-7-34-2 10-6 24-12 34-3 16-11 30-16 45l-6 14-8-3 3-14c1-15 5-33 11-47 2-14 1-30 8-47 1-15 7-25 18-30 8-4 20-6 28-12v-8c-4-4-8-11-8-20 0-12 7-21 18-21z'

export function MuscleMap({ side, intensity, selected, onSelect }: AnatomyViewProps) {
  const shapes = side === 'front' ? FRONT : BACK
  return (
    <svg viewBox="0 0 200 400" role="group" aria-label={`${side} muscle map`} className="mx-auto h-[26rem] max-w-full">
      <path d={SILHOUETTE} fill="var(--color-raised)" stroke="var(--color-line)" />
      {shapes.map(([muscle, d]) => {
        const heat = intensity[muscle] ?? 0
        const picked = selected === muscle
        return (
          <g
            key={muscle} role="button" tabIndex={0} aria-pressed={picked} aria-label={MUSCLE_GROUPS[muscle]} data-muscle={muscle}
            className="cursor-pointer outline-none [&:focus-visible>path]:stroke-white"
            onClick={() => onSelect(muscle)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return
              e.preventDefault()
              onSelect(muscle)
            }}
          >
            {[undefined, 'translate(200 0) scale(-1 1)'].map((transform, i) => (
              <path
                key={i} d={d} transform={transform}
                fill={heat ? 'var(--color-lime)' : 'var(--color-fog)'} fillOpacity={heat ? 0.25 + 0.75 * heat : 0.18}
                stroke={picked ? '#fff' : 'var(--color-ink)'} strokeWidth={picked ? 2 : 1}
              />
            ))}
          </g>
        )
      })}
    </svg>
  )
}
