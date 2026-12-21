/**
 * Front and back muscle map: an anatomical body chart (see src/data/bodyMap.ts for where the outlines come
 * from) with every shape assigned to one of the app's 14 muscle groups. Parts that are not a trainable group
 * (head, hands, knees, adductors, shins) are drawn as the body and never light up.
 * A future 3D viewer only needs to accept the same `AnatomyViewProps`.
 */
import { BODY_BACK, BODY_FRONT, type BodyView } from '../data/bodyMap'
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
  /** size classes for the drawing */
  className?: string
  /** a picture only: no buttons, hidden from screen readers (for cards that are links themselves) */
  decorative?: boolean
}

type Shapes = [MuscleGroup, string[]][]

const shapesOf = (view: BodyView): Shapes =>
  view.parts.flatMap((p) => (p.group ? [[p.group, p.d] as [MuscleGroup, string[]]] : []))

/** The muscle shapes on each side, by group. */
export const FRONT: Shapes = shapesOf(BODY_FRONT)
export const BACK: Shapes = shapesOf(BODY_BACK)

const BODY_FILL = '#2c3236'
const HAIR_FILL = '#1a1e21'
const MUSCLE_FILL = '#454d52'
const SEAM = '#0f1214'

export function MuscleMap({ side, intensity, selected, onSelect, colors, className, decorative }: AnatomyViewProps) {
  const view = side === 'front' ? BODY_FRONT : BODY_BACK
  return (
    <svg viewBox={view.viewBox} {...(decorative ? { 'aria-hidden': true, pointerEvents: 'none' } : { role: 'group', 'aria-label': `${side} muscle map` })} className={className ?? 'mx-auto h-[30rem] max-w-full sm:h-[34rem]'}>
      {view.parts.map((part, i) => {
        if (!part.group) {
          return (
            <g key={i} pointerEvents="none">
              {part.d.map((d, j) => (
                <path key={j} d={d} fill={part.kind === 'hair' ? HAIR_FILL : BODY_FILL} stroke={SEAM} strokeWidth={2} strokeLinejoin="round" />
              ))}
            </g>
          )
        }
        const muscle = part.group
        const heat = intensity[muscle] ?? 0
        const picked = selected === muscle
        const custom = colors?.[muscle]
        return (
          <g
            key={i} {...(decorative ? {} : { role: 'button', tabIndex: 0, 'aria-pressed': picked, 'aria-label': MUSCLE_GROUPS[muscle], 'data-muscle': muscle })}
            className="cursor-pointer outline-none [&:focus-visible>path]:stroke-white"
            onClick={() => onSelect(muscle)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return
              e.preventDefault()
              onSelect(muscle)
            }}
          >
            {part.d.map((d, j) => (
              <g key={j}>
                <path d={d} fill={MUSCLE_FILL} stroke={SEAM} strokeWidth={2} strokeLinejoin="round" />
                {(custom || heat > 0) && (
                  <path d={d} fill={custom ?? 'var(--color-lime)'} fillOpacity={custom ? 0.85 : 0.25 + 0.75 * heat} pointerEvents="none" />
                )}
                {picked && <path d={d} fill="none" stroke="#fff" strokeWidth={4} strokeLinejoin="round" pointerEvents="none" />}
              </g>
            ))}
          </g>
        )
      })}
    </svg>
  )
}
