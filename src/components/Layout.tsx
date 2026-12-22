import { AnimatePresence, motion } from 'framer-motion'
import { Apple, ChartNoAxesCombined, Dumbbell, MessageCircle, Play, UserRound } from 'lucide-react'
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
import { AuraMark } from './AuraMark'
import { backdropFor, PHOTOS } from '../data/images'
import { Button, cx, Sheet } from './ui'

const NAV = [
  // Training is the home screen, like most home-workout apps; its sub-pages keep this tab lit.
  { to: '/', label: 'Training', icon: Dumbbell, also: ['/workouts', '/programs', '/focus', '/session', '/builder', '/calendar', '/muscles', '/calm'] },
  { to: '/nutrition', label: 'Food', icon: Apple, also: [] },
  { to: '/coach', label: 'Coach', icon: MessageCircle, also: [] },
  { to: '/progress', label: 'Report', icon: ChartNoAxesCombined, also: ['/analytics', '/body', '/rewards'] },
  { to: '/profile', label: 'Me', icon: UserRound, also: [] },
]
const isActiveTab = (pathname: string, to: string, also: string[]) =>
  (to === '/' ? pathname === '/' : pathname.startsWith(to)) || also.some((a) => pathname.startsWith(a))

export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <AuraMark size={36} className="rounded-xl ring-1 ring-lime/30" />
      <span className="display text-2xl italic">Aura<span className="text-lime">-Up</span></span>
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

/** The screen's photo behind everything, blurred and darkened; it changes with the tab and fades between them. */
function Backdrop({ pathname }: { pathname: string }) {
  const name = backdropFor(pathname)
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden lg:left-60" data-testid="backdrop" data-photo={name}>
      <AnimatePresence initial={false}>
        <motion.img
          key={name} src={PHOTOS[name]} alt="" decoding="async"
          initial={{ opacity: 0, scale: 1.12 }} animate={{ opacity: 0.55, scale: 1 }} exit={{ opacity: 0 }}
          transition={{ opacity: { duration: 0.8 }, scale: { duration: 14, ease: 'easeOut' } }}
          className="absolute inset-0 size-full object-cover blur-[2px]"
        />
      </AnimatePresence>
      <div className="absolute inset-0 bg-gradient-to-b from-ink/50 via-ink/90 via-40% to-ink" />
    </div>
  )
}

export function Layout() {
  const { pathname, search } = useLocation()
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
      <Backdrop pathname={pathname + search} />
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-line bg-panel p-4 lg:flex">
        <div className="px-2 py-3"><Logo /></div>
        <nav className="mt-6 space-y-1" aria-label="Main">
          {NAV.map(({ to, label, icon: Icon, also }) => (
            <NavLink key={to} to={to} aria-current={isActiveTab(pathname, to, also) ? 'page' : undefined} className={cx('flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-bold transition', isActiveTab(pathname, to, also) ? 'bg-lime text-ink' : 'text-fog hover:bg-raised hover:text-chalk')}>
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

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-panel/95 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
        {NAV.map(({ to, label, icon: Icon, also }) => {
          const active = isActiveTab(pathname, to, also)
          return (
            <NavLink key={to} to={to} aria-current={active ? 'page' : undefined} className={cx('flex flex-col items-center gap-1 pb-1 text-[11px] font-bold transition-colors', active ? 'text-chalk' : 'text-fog')}>
              <span className="relative grid h-8 w-14 place-items-center">
                {active && <motion.span layoutId="tab" className="absolute inset-0 rounded-full bg-lime" transition={{ type: 'spring', stiffness: 500, damping: 35 }} />}
                <Icon size={20} className={cx('relative', active && 'text-ink')} strokeWidth={active ? 2.4 : 2} />
              </span>
              {label}
            </NavLink>
          )
        })}
      </nav>
      <RestTimer />
    </div>
  )
}
