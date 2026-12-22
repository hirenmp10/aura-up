import {needsReview,reviewMessage} from '../science/safety'
import { forgetReports } from "../science/vault"
import { Check, RotateCcw, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { AccountCard } from '../components/Account'
import { DataPrivacy } from '../components/DataPrivacy'
import { FriendsAccount } from '../components/FriendsAccount'
import { CLOUDFLARE } from '../services/cloudflareGateway'
import { GuestData } from '../components/GuestData'
import { ReminderSettings } from '../components/Reminders'
import { ExperienceFields, GoalFields, PersonalFields, PreferenceFields } from '../components/ProfileFields'
import { Button, Card, DemoBanner, Field, NumberInput, PageHeader, SectionTitle, Sheet } from '../components/ui'
import { estimateTargets } from '../lib/calc'
import { todayKey } from '../lib/date'
import { useHasDemo, useStore } from '../store/useStore'
import type { Profile as ProfileType, Targets } from '../types'
import { forgetPhotos } from '../services/photos'

const TARGET_FIELDS: [keyof Targets, string, number, number][] = [
  ['kcal', 'Calories (kcal)', 800, 6000],
  ['protein', 'Protein (g)', 20, 400],
  ['carbs', 'Carbs (g)', 20, 900],
  ['fat', 'Fat (g)', 10, 300],
  ['waterMl', 'Water (ml)', 500, 8000],
  ['activeMin', 'Active minutes', 5, 300],
]

export default function Profile() {
  const { profile, targets, updateProfile, setTargets, logWeight, loadDemo, reset } = useStore()
  const hasDemo = useHasDemo()
  const [draft, setDraft] = useState<ProfileType>(profile!)
  const [goals, setGoals] = useState(targets)
  const [saved, setSaved] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const closeReset = useCallback(() => setConfirmReset(false), [])
  const navigate = useNavigate()
  const user = useAuth((s) => s.user)
  // Pick up changes arriving from sync or guest import.
  useEffect(() => setDraft(profile!), [profile])
  useEffect(() => setGoals(targets), [targets])

  const change = (patch: Partial<ProfileType>) => { setSaved(false); setDraft((d) => ({ ...d, ...patch })) }
  const restricted=needsReview(draft,useStore(s=>s.nutritionPrefs.conditions))
  const dirty = JSON.stringify(draft) !== JSON.stringify(profile) || JSON.stringify(goals) !== JSON.stringify(targets)
  const save = () => {
    const name = draft.name.trim() || profile!.name
    if (draft.weightKg !== profile!.weightKg) logWeight(todayKey(), draft.weightKg)
    updateProfile({ ...draft, name })
    setDraft({ ...draft, name })
    if(!restricted)setTargets(goals)
    setSaved(true)
  }

  return (
    <>
      <PageHeader eyebrow="You" title="Profile" />
      <DemoBanner />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card><SectionTitle title="Personal details" /><PersonalFields key={profile!.targetWeightKg ?? 'none'} value={draft} onChange={change} /></Card>
        <Card><SectionTitle title="Goal" /><GoalFields value={draft} onChange={change} /></Card>
        <Card><SectionTitle title="Experience" /><ExperienceFields value={draft} onChange={change} /></Card>
        <Card><SectionTitle title="Preferences" /><PreferenceFields value={draft} onChange={change} /></Card>
        <Card className="lg:col-span-2">
          {restricted?<p>{reviewMessage}</p>:<><SectionTitle title="Daily targets" action={<Button variant="ghost" className="!min-h-9" onClick={() => { setSaved(false); setGoals(estimateTargets(draft)) }}><Sparkles size={14} /> Recalculate</Button>} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {TARGET_FIELDS.map(([key, label, min, max]) => (
              <Field key={key} label={label}>
                <NumberInput label={label} value={goals[key]} min={min} max={max} onChange={(v) => { setSaved(false); setGoals((g) => ({ ...g, [key]: v })) }} />
              </Field>
            ))}
          </div>
          <p className="mt-3 text-xs text-fog">Recalculate gives a formula-based estimate, not medical advice.</p></>}
        </Card>
      </div>

      <div className="sticky bottom-20 z-20 mt-4 lg:bottom-4">
        <Button className="w-full !min-h-13 shadow-xl disabled:!opacity-100 disabled:!bg-raised disabled:!text-fog" disabled={!dirty} onClick={save}>
          {saved && !dirty ? <><Check size={17} /> Saved</> : dirty ? 'Save changes' : 'No unsaved changes'}
        </Button>
      </div>

      <ReminderSettings />

      {CLOUDFLARE ? <FriendsAccount /> : <AccountCard />}
      {!user && <GuestData />}

      <Card className="mt-4">
        <SectionTitle title="Your data" />
        <p className="mb-4 text-sm text-fog">{user ? 'Synced to your account and cached in this browser. Demo data is never uploaded.' : 'Stored only in this browser. No account, no uploads.'}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={loadDemo}><Sparkles size={15} /> {hasDemo ? 'Refresh' : 'Load'} demo data</Button>
          {!user && <Button variant="danger" onClick={() => setConfirmReset(true)}><RotateCcw size={15} /> Reset app</Button>}
        </div>
      </Card>

      <DataPrivacy />

      <Sheet open={confirmReset} onClose={closeReset} title="Reset everything?">
        <p className="mb-5 text-fog">This permanently deletes your profile, workouts, meals, weigh-ins progress photos and encrypted reports from this browser.</p>
        <div className="flex gap-2">
          <Button variant="ghost" className="flex-1" onClick={closeReset}>Cancel</Button>
          <Button variant="danger" className="flex-1" onClick={() => { setConfirmReset(false); navigate('/'); forgetReports(useStore.persist.getOptions().name!); void forgetPhotos(useStore.persist.getOptions().name!); reset() }}>Delete all data</Button>
        </div>
      </Sheet>
    </>
  )
}
