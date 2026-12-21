/**
 * Front and back muscle map drawn in SVG: an anatomical diagram with each group split into its visible heads
 * (three quadriceps heads, two calf heads, a six-part rectus abdominis and so on). It is a guide for finding a
 * muscle, not an anatomical model. Every group that can be seen from a side is drawn on that side, so the
 * trapezius shows on the front as well as the back, and the calves on both.
 * A future 3D viewer only needs to accept the same `AnatomyViewProps`.
 */
import { MUSCLE_GROUPS } from '../data/muscles'
import type { MuscleGroup } from '../types'

export interface AnatomyViewProps {
  side: 'front' | 'back'
  /** 0 (not trained) to 1 (most trained), or, with `colors`, the value the colours stand for */
  intensity: Partial<Record<MuscleGroup, number>>
  selected: MuscleGroup | null
  onSelect: (muscle: MuscleGroup) => void
  /** Fill per group; when absent, brighter lime means more training. */
  colors?: Partial<Record<MuscleGroup, string>>
}

type Shapes = [MuscleGroup, string[]][]

/** Six rounded blocks of the rectus abdominis, left half. */
const ABS = [120, 142, 164].map((y) => `M98 ${y}h-9c-3 0-4 2-4 4v13c0 2 1 3 3 3h10z`).concat('M98 186h-10c-2 0-3 2-3 4 0 9 4 17 13 22z')

/** Shapes for the left half of the figure; each is mirrored to make the right. The figure is 200 wide. */
export const FRONT: Shapes = [
  ['upper_back', ['M93 57c-3 6-12 11-25 14 7 2 13 3 18 2 4-3 7-8 9-14z']],
  ['shoulders', ['M67 71c-13 0-22 9-23 24-1 8 1 15 5 20 3-10 9-18 17-23l5-3c1-7 0-13-4-18z']],
  ['chest', ['M99 77c-9-3-20-3-27 2-4 4-5 10-4 17 1 9 5 16 12 19 7 3 14 1 19-3z']],
  ['biceps', ['M51 117c-5 6-7 18-6 31 1 7 3 11 6 12 5-1 9-9 10-21 1-9 0-17-3-22-2-2-5-2-7 0z']],
  ['forearms', ['M45 163c-5 9-9 25-11 45-1 6 0 11 2 13l6 1c4-12 9-27 11-42 1-8 0-14-3-17-2-2-4-2-5 0z', 'M58 160c-2 10-6 22-10 34l2 2c5-9 9-20 11-32 0-3-1-4-3-4z']],
  ['abs', ABS],
  ['obliques', ['M83 121c-6 2-9 6-10 12-1 17 0 34 4 49 2 8 6 15 11 20-1-10-3-21-3-33 0-16 0-32-2-48z', 'M72 118c-2 3-3 7-2 11l9-3-1-9z', 'M71 133l-1 10 9-2v-9z']],
  ['quads', [
    'M64 222c-5 22-6 46-2 70 1 7 4 11 8 13 1-27 1-55-2-83z',
    'M84 224c-8 10-11 28-11 48 0 13 2 24 6 32 5-4 8-17 8-34 0-17-1-34-3-46z',
    'M88 268c-3 8-5 18-5 28 0 5 2 7 4 7 3-1 4-5 4-11 0-9-1-17-3-24z',
  ]],
  ['calves', ['M68 324c-4 14-5 33-1 51 1 7 3 11 6 12 2-20 2-41-1-61z', 'M85 324c3 12 4 27 2 41-1 6-3 9-5 9-1-15-1-32 1-48z']],
]

export const BACK: Shapes = [
  ['lats', ['M71 92c-2 15-1 32 4 48 4 14 11 27 20 37l1-22c-1-15-3-30-6-44-5-9-11-15-19-19z']],
  ['upper_back', [
    'M100 53c-4 7-14 13-31 18 9 4 16 11 21 21 4 11 7 24 10 38z',
    'M72 86c3 7 8 12 14 15l1-6c-4-4-9-7-15-9z',
  ]],
  ['shoulders', ['M67 71c-13 0-22 9-23 24-1 8 1 15 5 20 3-10 10-18 19-23 3-2 5-3 7-3-1-7-3-13-8-18z']],
  ['triceps', ['M50 116c-4 7-6 19-5 32 1 6 3 10 6 11 5-1 9-9 10-22 0-9-1-17-4-21-2-3-5-3-7 0z', 'M60 119c2 9 2 20 0 31l3-2c1-9 1-19-1-27z']],
  ['forearms', ['M45 163c-5 9-9 25-11 45-1 6 0 11 2 13l6 1c4-12 9-27 11-42 1-8 0-14-3-17-2-2-4-2-5 0z', 'M58 160c-2 10-6 22-10 34l2 2c5-9 9-20 11-32 0-3-1-4-3-4z']],
  ['lower_back', ['M99 132v62c-4 2-8 0-9-5-2-16-2-34 1-48 2-6 5-9 8-9z']],
  ['glutes', ['M99 198c-10-3-21 0-27 9-6 11-5 26 3 36 7 8 17 9 24 3z']],
  ['hamstrings', [
    'M65 252c-4 18-4 37 0 52 2 6 5 9 8 8 1-20 1-41-1-61z',
    'M78 254c0 18 1 35 4 50 4 3 8 0 8-7 1-15 0-30-3-44z',
  ]],
  ['calves', ['M70 320c-6 13-7 30-2 45 2 6 5 8 8 6 2-17 2-34-1-51z', 'M81 320c-2 14-2 30 1 45 4 4 8 0 8-8 1-14-1-27-5-37z']],
]

/** Left half of the body outline, closed along the centre line; drawn twice, mirrored, without a seam. */
const BODY = 'M100 9C90 9 83 17 83 29C83 39 87 47 92 51L92 59C86 64 76 67 66 70C52 73 44 83 43 98C42 111 43 124 43 134C41 146 38 159 36 171C33 187 31 204 31 221L29 235C28 245 30 255 34 262C37 264 40 262 40 257L42 240C46 226 51 212 54 197C58 182 60 168 61 156L63 147C65 162 67 178 67 194C65 203 62 212 60 220C58 246 58 276 62 305L64 323C62 341 62 361 66 381L68 399C65 404 63 410 66 414L88 414C90 408 88 401 86 395L88 375C90 355 90 335 88 319L89 305C91 285 94 261 96 241L100 230Z'

/** Lines inside the outline that make it read as a body: collarbones, the line down the sternum, kneecaps, spine. */
const DETAIL_FRONT = ['M92 66c-6 4-14 6-22 6', 'M76 306c-3 4-3 9 1 12 4 2 8 0 8-5 0-4-4-8-9-7z', 'M90 214c2 10 3 18 4 26']
const DETAIL_BACK = ['M100 56v150', 'M68 311c5 2 12 2 17 0', 'M72 382c3 6 7 9 12 9']

export function MuscleMap({ side, intensity, selected, onSelect, colors }: AnatomyViewProps) {
  const shapes = side === 'front' ? FRONT : BACK
  const details = side === 'front' ? DETAIL_FRONT : DETAIL_BACK
  const mirror = 'translate(200 0) scale(-1 1)'
  return (
    <svg viewBox="0 0 200 420" role="group" aria-label={`${side} muscle map`} className="mx-auto h-[30rem] max-w-full sm:h-[34rem]">
      <defs>
        <linearGradient id={`skin-${side}`} x1="0" x2="1">
          <stop offset="0" stopColor="var(--color-raised)" />
          <stop offset="0.5" stopColor="var(--color-panel)" />
          <stop offset="1" stopColor="var(--color-raised)" />
        </linearGradient>
      </defs>
      {[undefined, mirror].map((t, i) => <path key={i} d={BODY} transform={t} fill={`url(#skin-${side})`} />)}
      {[undefined, mirror].map((t, i) => <path key={i} d={BODY} transform={t} fill="none" stroke="var(--color-line)" strokeWidth={1.2} />)}
      {/* Covers the outline's stroke along the centre line, where the two halves meet. */}
      <path d="M100 11V230" stroke={`url(#skin-${side})`} strokeWidth={2.2} />
      {shapes.map(([muscle, parts]) => {
        const heat = intensity[muscle] ?? 0
        const picked = selected === muscle
        const fill = colors?.[muscle] ?? (heat ? 'var(--color-lime)' : 'var(--color-fog)')
        const opacity = colors?.[muscle] ? 0.85 : heat ? 0.3 + 0.7 * heat : 0.2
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
            {[undefined, mirror].flatMap((transform, i) => parts.map((d, j) => (
              <path
                key={`${i}-${j}`} d={d} transform={transform}
                fill={fill} fillOpacity={opacity}
                stroke={picked ? '#fff' : 'var(--color-ink)'} strokeWidth={picked ? 1.8 : 0.8} strokeLinejoin="round"
              />
            )))}
          </g>
        )
      })}
      {[undefined, mirror].flatMap((t, i) => details.map((d, j) => (
        <path key={`${i}-${j}`} d={d} transform={t} fill="none" stroke="var(--color-line)" strokeWidth={0.8} strokeLinecap="round" pointerEvents="none" />
      )))}
    </svg>
  )
}
