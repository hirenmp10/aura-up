import { motion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { clock } from '../lib/date'
import { useStore } from '../store/useStore'
import { Rings } from './Rings'

export function useNow(interval = 500) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), interval)
    return () => clearInterval(t)
  }, [interval])
  return now
}

function chime() {
  try {
    const ctx = new AudioContext()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = 880
    gain.gain.setValueAtTime(0.15, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6)
    osc.connect(gain).connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.6)
    osc.onended = () => void ctx.close()
  } catch {
    /* audio blocked */
  }
}

/** Floating rest countdown. Stored as an end timestamp so it survives navigation and reloads. */
export function RestTimer() {
  const rest = useStore((s) => s.rest)
  const sound = useStore((s) => s.profile?.sound)
  const stopRest = useStore((s) => s.stopRest)

  useEffect(() => {
    if (!rest) return
    const ms = rest.endsAt - Date.now()
    if (ms < 0) return stopRest()
    const t = setTimeout(() => {
      if (sound) chime()
      navigator.vibrate?.(200)
      stopRest()
    }, ms)
    return () => clearTimeout(t)
  }, [rest, sound, stopRest])

  // The ticking clock only exists while resting, so nothing re-renders otherwise.
  return rest && <Countdown rest={rest} />
}

function Countdown({ rest }: { rest: { endsAt: number; total: number } }) {
  const { adjustRest, stopRest } = useStore.getState()
  const now = useNow(250)
  const left = Math.max(0, Math.ceil((rest.endsAt - now) / 1000))
  const btn = 'min-h-10 rounded-full bg-ink/10 px-3 text-sm font-extrabold active:scale-95'
  return (
    // No exit animation: AnimatePresence could leave a dismissed timer on screen
    // because this component re-renders several times a second.
      <motion.div
        initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
        className="fixed inset-x-3 bottom-24 z-40 mx-auto flex max-w-md items-center gap-3 rounded-3xl bg-lime p-3 text-ink shadow-2xl lg:bottom-6 lg:left-64"
        role="timer"
      >
        <Rings size={52} stroke={6} rings={[{ value: left, max: rest.total, color: '#0f1112', label: 'Rest seconds' }]} />
        <div className="flex-1">
          <p className="text-[11px] font-extrabold uppercase tracking-widest">Rest</p>
          <p className="display text-3xl tabular-nums">{clock(left)}</p>
        </div>
        <button type="button" className={btn} onClick={() => adjustRest(-15)} disabled={left <= 15}>−15s</button>
        <button type="button" className={btn} onClick={() => adjustRest(15)}>+15s</button>
        <button type="button" className={`${btn} !bg-ink text-lime`} onClick={stopRest}>Skip</button>
      </motion.div>
  )
}
