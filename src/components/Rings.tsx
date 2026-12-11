import { motion } from 'framer-motion'
import type { ReactNode } from 'react'

export interface RingData { value: number; max: number; color: string; label: string }

/** Concentric animated progress rings, outermost first. */
export function Rings({ rings, size = 180, stroke = 15, children }: { rings: RingData[]; size?: number; stroke?: number; children?: ReactNode }) {
  const summary = rings.map((r) => `${r.label} ${Math.round(r.value)} of ${r.max}`).join(', ')
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" role="img" aria-label={summary}>
        {rings.map((r, i) => {
          const radius = size / 2 - stroke / 2 - i * (stroke + 4)
          const length = 2 * Math.PI * radius
          const pct = Math.min(1, r.max ? r.value / r.max : 0)
          return (
            <g key={r.label} fill="none" strokeWidth={stroke} strokeLinecap="round">
              <circle cx={size / 2} cy={size / 2} r={radius} stroke={r.color} opacity={0.15} />
              <motion.circle
                cx={size / 2} cy={size / 2} r={radius} stroke={r.color} strokeDasharray={length}
                initial={{ strokeDashoffset: length, opacity: 0 }}
                animate={{ strokeDashoffset: length * (1 - pct), opacity: pct > 0 ? 1 : 0 }}
                transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1], delay: i * 0.12 }}
              />
            </g>
          )
        })}
      </svg>
      {children && <div className="absolute inset-0 grid place-content-center text-center">{children}</div>}
    </div>
  )
}
