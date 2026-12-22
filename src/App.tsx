import { AnimatePresence } from 'framer-motion'
import { AuraMark } from './components/AuraMark'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { initAuth, loadAccount, logout, useAuth } from './auth/useAuth'
import { ImportPrompt } from './components/Account'
import { AppStatus } from './components/AppStatus'
import { Layout } from './components/Layout'
import { Splash } from './components/Splash'
import { Button } from './components/ui'
import { isImportDismissed, pendingGuestData } from './services/guestImport'
import { useStore } from './store/useStore'

// Only the home screen loads up front; the rest arrive when first opened (offline too, once installed).
const AuthScreens = lazy(() => import('./auth/AuthScreens'))
const Analytics = lazy(() => import('./pages/Analytics'))
const Body = lazy(() => import('./pages/Body'))
const Builder = lazy(() => import('./pages/Builder'))
const Muscles = lazy(() => import('./pages/Muscles'))
const FocusWorkout = lazy(() => import('./pages/Training'))
const Rewards = lazy(() => import('./pages/Rewards'))
const CalendarPage = lazy(() => import('./pages/Calendar'))
const Coach = lazy(() => import('./pages/Coach'))
const Nutrition = lazy(() => import('./pages/Nutrition'))
const Onboarding = lazy(() => import('./pages/Onboarding'))
const PlanDetail = lazy(() => import('./pages/PlanDetail'))
const Program = lazy(() => import('./pages/Program'))
const CalmSession = lazy(() => import('./pages/Calm'))
const Profile = lazy(() => import('./pages/Profile'))
const Session = lazy(() => import('./pages/Session'))
const Workouts = lazy(() => import('./pages/Workouts'))
// Charts are the heaviest dependency.
const Progress = lazy(() => import('./pages/Progress'))
// Camera tracking is only downloaded when someone opens it.
const Live = lazy(() => import('./pages/Live'))

export default function App() {
  const [splash, setSplash] = useState(true)
  const hideSplash = useCallback(() => setSplash(false), [])
  useEffect(initAuth, [])

  return (
    <>
      <AppStatus />
      <AnimatePresence>{splash && <Splash onDone={hideSplash} />}</AnimatePresence>
      {!splash && (
        <Suspense fallback={<Waiting text="Loading…" />}>
          <Routes>
            <Route path="auth/*" element={<WhenAuthKnown><AuthScreens /></WhenAuthKnown>} />
            <Route path="*" element={<WhenAuthKnown><Protected /></WhenAuthKnown>} />
          </Routes>
        </Suspense>
      )}
    </>
  )
}

function Waiting({ text }: { text: string }) {
  return (
    <div role="status" className="grid min-h-dvh place-items-center">
      <div className="flex flex-col items-center gap-3">
        <AuraMark size={56} className="motion-safe:animate-pulse" />
        <p className="font-bold text-fog">{text}</p>
      </div>
    </div>
  )
}

function WhenAuthKnown({ children }: { children: React.ReactNode }) {
  const loading = useAuth((s) => s.status === 'loading')
  return loading ? <Waiting text="Checking your session…" /> : children
}

/** The app is reachable with a signed-in session, or after choosing guest mode. */
function Protected() {
  const { status, user, account, guest } = useAuth()
  const onboarded = useStore((s) => s.profile !== null)

  if (status === 'signedOut') {
    // Existing guest users go straight in, as before accounts existed.
    if (!guest && !onboarded) return <Navigate to="/auth/login" replace />
    return onboarded ? <AppRoutes /> : <Onboarding key="guest" />
  }
  if (account === 'loading') return <Waiting text="Loading your data…" />
  if (account === 'error') {
    return (
      <div className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="display text-4xl">Couldn’t load your account</h1>
        <p className="text-fog">Check your connection and try again. Nothing has been changed.</p>
        <Button className="w-full" onClick={() => void loadAccount()}>Retry</Button>
        <Button variant="ghost" className="w-full" onClick={() => void logout().catch(() => {})}>Log out</Button>
      </div>
    )
  }
  return onboarded ? <><AppRoutes /><ImportPrompt key={user!.id} /></> : <NewAccount key={user!.id} userId={user!.id} />
}

/** An empty account: offer to bring guest data across before asking onboarding questions. */
function NewAccount({ userId }: { userId: string }) {
  const [asking, setAsking] = useState(() => !isImportDismissed(userId) && !!pendingGuestData(userId))
  const done = useCallback(() => setAsking(false), [])
  return asking ? <ImportPrompt onDone={done} /> : <Onboarding />
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="live" element={<Suspense fallback={<Waiting text="Loading Live Trainer…" />}><Live /></Suspense>} />
      <Route element={<Layout />}>
        <Route index element={<Workouts />} />
        <Route path="today" element={<Navigate to="/progress?tab=today" replace />} />
        <Route path="workouts" element={<Workouts />} />
        <Route path="workouts/:planId" element={<PlanDetail />} />
        <Route path="programs/:id" element={<Program />} />
        <Route path="focus/:area/:level" element={<FocusWorkout />} />
        <Route path="calm/:kind/:id" element={<CalmSession />} />
        <Route path="session" element={<Session />} />
        <Route path="builder" element={<Builder />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="muscles" element={<Muscles />} />
        <Route path="analytics" element={<Analytics />} />
        <Route path="body" element={<Body />} />
        <Route path="rewards" element={<Rewards />} />
        <Route path="nutrition" element={<Nutrition />} />
        <Route path="progress" element={<Progress />} />
        <Route path="profile" element={<Profile />} />
        <Route path="coach" element={<Coach />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
