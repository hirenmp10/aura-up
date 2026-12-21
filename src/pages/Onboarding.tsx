import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Logo } from '../components/Layout'
import { RestoreBackup } from '../components/GuestData'
import { ExperienceFields, GoalFields, PersonalFields, PreferenceFields, Toggle } from '../components/ProfileFields'
import { CoachingFields } from '../components/onboarding/CoachingFields'
import { PlanPreview } from '../components/onboarding/PlanPreview'
import type { ExercisePrefs } from '../engine/types'
import type { CoachTone } from '../store/coach'
import { Button, DemoTag, Photo } from '../components/ui'
import { IMAGES } from '../data/images'
import { useAuth } from '../auth/useAuth'
import { DEFAULT_PROFILE } from '../data/profileDefaults'
import { supabase } from '../services/supabase'
import { useStore } from '../store/useStore'

const STEPS = [
  { title: 'About you', sub: 'Used to personalise your targets.', Fields: PersonalFields },
  { title: 'Your goals', sub: 'What are you training for?', Fields: GoalFields },
  { title: 'Experience', sub: 'So we start at the right level.', Fields: ExperienceFields },
  { title: 'Preferences', sub: 'You can change these any time.', Fields: PreferenceFields },
  { title: 'Coaching', sub: 'Optional. Skip ahead if you like.', Fields: null },
  { title: 'Your plan', sub: 'Check it, edit anything, then start.', Fields: null },
]

export default function Onboarding() {
  const [step, setStep] = useState(-1)
  const [profile, setProfile] = useState(DEFAULT_PROFILE)
  const signedIn = useAuth((s) => !!s.user)
  // Sample data is always opt-in, so nobody mistakes it for their own history.
  const [demo, setDemo] = useState(false)
  const [prefs, setPrefs] = useState<ExercisePrefs>({ favorites: [], avoided: [] })
  const [tone, setTone] = useState<CoachTone>('friendly')
  const complete = useStore((s) => s.completeOnboarding)
  const navigate = useNavigate()

  if (step === -1) {
    return (
      <div className="relative flex min-h-dvh flex-col justify-end p-6">
        <Photo src={IMAGES.hero} alt="Athlete training in a gym" className="absolute inset-0 -z-10" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-ink via-ink/70 to-ink/10" />
        <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} className="mx-auto w-full max-w-lg pb-4">
          <Logo />
          <h1 className="display mt-6 text-7xl italic sm:text-8xl">Show up.<br /><span className="text-lime">Level up.</span></h1>
          <p className="mt-4 max-w-sm text-chalk/80">Training, nutrition and progress in one place. {signedIn ? 'Your data syncs privately to your account.' : 'Everything is stored privately on this device.'}</p>
          <Button className="mt-8 w-full !min-h-14 text-base" onClick={() => setStep(0)}>Get started <ArrowRight size={18} /></Button>
          {!signedIn && supabase && <Link to="/auth/login" className="mt-4 block text-center text-sm font-bold text-lime underline underline-offset-4">I have an account</Link>}
          {!signedIn && <div className="mt-4"><RestoreBackup link /></div>}
        </motion.div>
      </div>
    )
  }

  const { title, sub, Fields } = STEPS[step]
  const last = step === STEPS.length - 1
  const valid = step !== 0 || profile.name.trim().length > 0

  return (
    <form
      className="mx-auto flex min-h-dvh max-w-lg flex-col p-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid) return
        if (!last) return setStep(step + 1)
        navigate('/', { replace: true })
        complete({ ...profile, name: profile.name.trim() }, demo)
        // Only answers the user actually gave are saved; the defaults match a fresh profile.
        useStore.getState().update((d) => ({ exercisePrefs: prefs, coach: { ...d.coach, ...(tone !== 'friendly' && { tone }) } }))
      }}
    >
      <div className="flex items-center gap-4">
        <button type="button" aria-label="Back" onClick={() => setStep(step - 1)} className="grid size-10 place-items-center rounded-full bg-raised"><ArrowLeft size={18} /></button>
        <div className="flex flex-1 gap-1.5" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
          {STEPS.map((s, i) => (
            <div key={s.title} className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
              <motion.div className="h-full bg-lime" initial={false} animate={{ width: i <= step ? '100%' : '0%' }} />
            </div>
          ))}
        </div>
      </div>

      <AnimatePresence mode="wait">
        <motion.div key={step} className="flex-1 pt-8" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.2 }}>
          <h1 className="display text-5xl">{title}</h1>
          <p className="mb-6 mt-2 text-fog">{sub}</p>
          {Fields ? <Fields value={profile} onChange={(patch) => setProfile((p) => ({ ...p, ...patch }))} />
            : step === 4 ? <CoachingFields prefs={prefs} onPrefs={setPrefs} tone={tone} onTone={setTone} />
            : <PlanPreview profile={profile} prefs={prefs} edit={setStep} />}
          {last && (
            <div className="mt-6 rounded-2xl border border-iris/40 bg-iris/10 p-4">
              <Toggle label="Explore with sample history" checked={demo} onChange={setDemo} />
              <p className="mt-2 flex items-start gap-2 text-xs text-fog"><DemoTag /> Optional and off unless you turn it on. Adds clearly labelled example workouts, meals and weigh-ins so you can see how charts look. Never synced; remove it in one tap or add it later in Profile.</p>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      <Button type="submit" className="mt-6 w-full !min-h-14 text-base" disabled={!valid}>
        {last ? 'Start training' : 'Continue'} <ArrowRight size={18} />
      </Button>
    </form>
  )
}
