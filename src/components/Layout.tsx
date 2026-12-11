import { motion } from 'framer-motion'
import { Apple, ChartNoAxesCombined, Dumbbell, House, MessageCircle, Play, UserRound, Zap } from 'lucide-react'
import { Suspense, useCallback, useEffect, useState } from 'react'
import { Link, NavLink, useLocation, useOutlet } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { syncNow, useSync } from '../services/sync/controller'
import { dayLabel, toKey } from '../lib/date'
import { lastActive } from '../store/recovery'
import { useStore } from '../store/useStore'
import { syncLabel } from './Account'
import { ReminderBanner } from './Reminders'
import { RestTimer } from './RestTimer'
import { Button, cx, Sheet } from './ui'

const NAV = [
  { to: '/', label: 'Home', icon: House },
  { to: '/workouts', label: 'Workouts', icon: Dumbbell },
  { to: '/nutrition', label: 'Nutrition', icon: Apple },
  { to: '/progress', label: 'Progress', icon: ChartNoAxesCombined },
  { to: '/coach', label: 'Coach', icon: MessageCircle },
  { to: '/profile', label: 'Profile', icon: UserRound },
]

export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <span className="grid size-9 place-items-center rounded-xl bg-lime text-ink"><Zap size={20} fill="currentColor" /></span>
      <span className="display text-2xl italic">Fitness<span className="text-lime">App</span></span>
    </span>
  )
}

/** Shown after navigating away, reloading or reopening the app mid-workout. */
function UnfinishedWorkout() {
  const session = useStore((s) => s.session)!
  const discard = useStore((s) => s.discardWorkout)
  const [confirm, setConfirm] = useState(false)
  const close = useCallback(() => setConfirm(false), [])
  const idle = Date.now() - lastActive(session) > 30 * 60000
  return (
    <div className="mb-5 flex items-center justify-between gap-3 rounded-2xl bg-lime px-4 py-3 font-bold text-ink" data-testid="unfinished">
      <span className="flex min-w-0 items-center gap-2">
        <Play size={16} fill="currentColor" className="shrink-0" />
        <span className="min-w-0 leading-tight">
          <span className="block truncate">{session.name}</span>
          <span className="block text-xs">{idle ? `Unfinished · ${dayLabel(toKey(new Date(session.startedAt)))}` : 'In progress'}</span>
        </span>
      </span>
      <span className="flex shrink-0 gap-3 text-sm">
        <button type="button" className="underline" onClick={() => setConfirm(true)}>Discard</button>
        <Link to="/session" className="underline">Resume</Link>
      </span>
      <Sheet open={confirm} onClose={close} title="Discard workout?">
        <p className="mb-5 font-normal text-chalk">Nothing from this session will be saved.</p>
        <div className="flex gap-2">
          <Button variant="ghost" className="flex-1 text-chalk" onClick={close}>Keep it</Button>
          <Button variant="danger" className="flex-1" onClick={() => { close(); discard() }}>Discard</Button>
        </div>
      </Sheet>
    </div>
  )
}

export function Layout() {
  const { pathname } = useLocation()
  const outlet = useOutlet()
  const session = useStore((s) => s.session)
  const name = useStore((s) => s.profile?.name)
  const user = useAuth((s) => s.user)
  const sync = useSync()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <div className="min-h-dvh lg:pl-60">
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-line bg-panel p-4 lg:flex">
        <div className="px-2 py-3"><Logo /></div>
        <nav className="mt-6 space-y-1" aria-label="Main">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => cx('flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-bold transition', isActive ? 'bg-lime text-ink' : 'text-fog hover:bg-raised hover:text-chalk')}>
              <Icon size={19} /> {label}
            </NavLink>
          ))}
        </nav>
        <p className="mt-auto px-2 text-xs text-fog">{user ? 'Signed in as' : 'Guest'} <b className="text-chalk">{name}</b><br />{user ? syncLabel(sync.state, sync.pending) : 'Data stays on this device.'}</p>
      </aside>

      <main className="mx-auto max-w-6xl px-4 pb-32 pt-[max(1.5rem,env(safe-area-inset-top))] sm:px-6 lg:px-10 lg:pb-12 lg:pt-10">
        {session && pathname !== '/session' && <UnfinishedWorkout />}
        {!session && <ReminderBanner />}
        {user && sync.state === 'error' && (
          <div role="status" className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-ember/40 bg-ember/10 px-4 py-3 text-sm">
            <span>{syncLabel(sync.state, sync.pending)}</span>
            <button type="button" onClick={() => void syncNow()} className="font-bold text-ember underline underline-offset-4">Retry</button>
          </div>
        )}
        <motion.div key={pathname} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
          <Suspense fallback={<p role="status" className="animate-pulse text-fog">Loading…</p>}>{outlet}</Suspense>
        </motion.div>
      </main>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-line bg-panel/95 px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => cx('relative flex flex-col items-center gap-1 py-2 text-[11px] font-bold', isActive ? 'text-lime' : 'text-fog')}>
            {({ isActive }) => (
              <>
                {isActive && <motion.span layoutId="tab" className="absolute -top-1.5 h-0.5 w-8 rounded-full bg-lime" />}
                <Icon size={21} />
                {label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <RestTimer />
    </div>
  )
}
