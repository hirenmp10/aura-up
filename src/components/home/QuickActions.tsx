import { Droplet, MessageCircle, Play, SmilePlus, Utensils } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { todayKey } from '../../lib/date'
import { useStore } from '../../store/useStore'
import type { Training } from '../training/useTraining'

/** One tap to the things people do most. Large targets, reachable with a thumb. */
export function QuickActions({ t }: { t: Training }) {
  const navigate = useNavigate()
  const active = useStore((s) => !!s.session)
  const item = 'flex min-h-12 shrink-0 items-center gap-2 rounded-full border border-line bg-panel px-4 text-sm font-bold'
  const canStart = active || (!!t.session?.exercises.length && !t.doneToday)
  return (
    <nav aria-label="Quick actions" className="no-scrollbar -mx-1 mb-4 flex gap-2 overflow-x-auto px-1 py-1">
      {canStart && (
        <button type="button" className={`${item} !border-lime !bg-lime !text-ink`} onClick={() => {
          if (!active) useStore.getState().startPlanned(t.session!)
          navigate('/session')
        }}><Play size={16} /> {active ? 'Resume workout' : 'Start today’s workout'}</button>
      )}
      {!t.checkIn && <a href="#check-in" className={item}><SmilePlus size={16} /> Check in</a>}
      <Link to="/nutrition" className={item}><Utensils size={16} /> Log a meal</Link>
      <button type="button" className={item} onClick={() => useStore.getState().addWater(todayKey(), 250)}><Droplet size={16} /> +250 ml water</button>
      <Link to="/coach" className={item}><MessageCircle size={16} /> Ask Coach</Link>
    </nav>
  )
}
