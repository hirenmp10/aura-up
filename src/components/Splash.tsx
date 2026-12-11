import { motion } from 'framer-motion'
import { Zap } from 'lucide-react'
import { useEffect } from 'react'

export function Splash({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 1800)
    return () => clearTimeout(t)
  }, [onDone])

  return (
    <motion.button
      type="button" aria-label="Skip intro" onClick={onDone}
      className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-6 bg-ink"
      exit={{ opacity: 0, scale: 1.05 }} transition={{ duration: 0.35 }}
    >
      <div className="relative grid size-32 place-items-center">
        <svg className="absolute inset-0 -rotate-90" viewBox="0 0 128 128">
          <motion.circle cx="64" cy="64" r="58" fill="none" stroke="var(--color-lime)" strokeWidth="6" strokeLinecap="round"
            initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.4, ease: 'easeInOut' }} />
        </svg>
        <motion.span initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', delay: 0.2 }} className="text-lime">
          <Zap size={56} fill="currentColor" />
        </motion.span>
      </div>
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.45 }} className="text-center">
        <p className="display text-6xl italic">Fitness<span className="text-lime">App</span></p>
        <p className="mt-2 text-xs font-bold uppercase tracking-[0.4em] text-fog">Train with intent</p>
      </motion.div>
    </motion.button>
  )
}
