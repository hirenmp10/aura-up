import { Dumbbell, Flame, HeartPulse, PersonStanding, Repeat, Scale, StretchHorizontal, Weight } from 'lucide-react'
import type { ReactNode } from 'react'
import { choosePrimary, GOAL_CHOICES, GOAL_INFO, primaryGoal, secondaryGoals, toggleSecondary, type GoalChoice } from '../data/goals'
import { EQUIPMENT_OPTIONS, equipmentLevel } from '../data/profileDefaults'
import { fromUnit, toUnit } from '../lib/calc'
import type { Diet, Experience, Location, Profile, Sex } from '../types'
import { ModePicker } from './ModePicker'
import { LimitationFields } from './LimitationFields'
import { Chip, cx, Field, inputClass, NumberInput, Segmented, Stepper } from './ui'

/** Form sections shared by onboarding and the profile editor. */
interface Props { value: Profile; onChange: (patch: Partial<Profile>) => void }

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function ChipGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-fog">{label}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}

const GOAL_ICONS: Record<GoalChoice, typeof Flame> = {
  fat_loss: Flame, muscle: Dumbbell, recomp: Repeat, strength: Weight, endurance: HeartPulse, mobility: StretchHorizontal, general: Scale, skills: PersonStanding,
}

export function PersonalFields({ value: p, onChange }: Props) {
  return (
    <div className="grid grid-cols-2 gap-4">
      <div className="col-span-2">
        <Field label="Your name">
          <input className={inputClass} value={p.name} maxLength={30} placeholder="e.g. Priya" onChange={(e) => onChange({ name: e.target.value })} />
        </Field>
      </div>
      <Field label="Age"><NumberInput label="Age" value={p.age} min={13} max={100} onChange={(age) => onChange({ age })} /></Field>
      <Field label="Sex (for estimates)">
        <select className={inputClass} value={p.sex} onChange={(e) => onChange({ sex: e.target.value as Sex })}>
          <option value="unspecified">Prefer not to say</option>
          <option value="female">Female</option>
          <option value="male">Male</option>
        </select>
      </Field>
      <Field label="Height (cm)"><NumberInput label="Height in cm" value={p.heightCm} min={100} max={250} onChange={(heightCm) => onChange({ heightCm })} /></Field>
      <Field label={`Weight (${p.unit})`}>
        <NumberInput label={`Weight in ${p.unit}`} value={toUnit(p.weightKg, p.unit)} min={toUnit(30, p.unit)} max={toUnit(300, p.unit)} onChange={(v) => onChange({ weightKg: fromUnit(v, p.unit) })} />
      </Field>
      <div className="col-span-2">
        <Segmented id="unit" options={['kg', 'lb'] as const} value={p.unit} onChange={(unit) => onChange({ unit })} />
      </div>
      <div className="col-span-2">
        <Field label={`Target weight (${p.unit}, optional)`}>
          <input key={p.unit} type="number" inputMode="decimal" step="any" className={inputClass} placeholder="Leave blank if none"
            defaultValue={p.targetWeightKg ? toUnit(p.targetWeightKg, p.unit) : ''}
            onChange={(e) => {
              const kg = fromUnit(Number(e.target.value), p.unit)
              onChange({ targetWeightKg: kg >= 30 && kg <= 300 ? kg : undefined })
            }} />
        </Field>
      </div>
    </div>
  )
}

export function GoalFields({ value: p, onChange }: Props) {
  const primary = primaryGoal(p)
  const secondary = secondaryGoals(p)
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3" role="group" aria-label="Main goal">
        {GOAL_CHOICES.map((id) => {
          const Icon = GOAL_ICONS[id]
          const on = primary === id
          return (
            <button key={id} type="button" aria-pressed={on} onClick={() => onChange(choosePrimary(p, id))}
              className={cx('rounded-2xl border p-4 text-left transition active:scale-95', on ? 'border-lime bg-lime text-ink' : 'border-line bg-panel hover:border-fog')}>
              <Icon size={24} />
              <span className="display mt-4 block text-2xl">{GOAL_INFO[id].label}</span>
              <span className={cx('mt-1 block text-xs', on ? 'text-ink/70' : 'text-fog')}>{GOAL_INFO[id].hint}</span>
            </button>
          )
        })}
      </div>
      <ChipGroup label="Also working on (optional, up to 2)">
        {GOAL_CHOICES.filter((id) => id !== primary).map((id) => (
          <Chip key={id} active={secondary.includes(id)} onClick={() => onChange(toggleSecondary(p, id))}>{GOAL_INFO[id].label}</Chip>
        ))}
      </ChipGroup>
      <p className="text-xs text-fog">Your weekly plan is built from the main goal. Secondary goals guide Coach suggestions. Where you train and with what is chosen separately, under Preferences.</p>
    </div>
  )
}

export function ExperienceFields({ value: p, onChange }: Props) {
  const levels: [Experience, string][] = [
    ['beginner', 'New to training or returning after a break'],
    ['intermediate', 'Training consistently for 6+ months'],
    ['advanced', 'Several years, comfortable with heavy lifts'],
  ]
  return (
    <div className="space-y-3">
      {levels.map(([id, hint], i) => (
        <button key={id} type="button" aria-pressed={p.experience === id} onClick={() => onChange({ experience: id })}
          className={cx('flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition active:scale-[0.98]', p.experience === id ? 'border-lime bg-lime/10' : 'border-line bg-panel')}>
          <span className="flex h-8 items-end gap-1" aria-hidden>
            {[0, 1, 2].map((b) => <span key={b} className={cx('w-1.5 rounded-full', b <= i ? 'bg-lime' : 'bg-line')} style={{ height: 12 + b * 10 }} />)}
          </span>
          <span><span className="display block text-2xl">{id}</span><span className="text-sm text-fog">{hint}</span></span>
        </button>
      ))}
      <ChipGroup label={`Training days (${p.trainingDays.length} per week)`}>
        {WEEKDAYS.map((d, i) => (
          <Chip key={d} active={p.trainingDays.includes(i)} onClick={() => {
            const days = p.trainingDays.includes(i) ? p.trainingDays.filter((x) => x !== i) : [...p.trainingDays, i].sort()
            if (days.length) onChange({ trainingDays: days, daysPerWeek: days.length })
          }}>{d}</Chip>
        ))}
      </ChipGroup>
      <ChipGroup label="Time per workout">
        {[20, 30, 45, 60, 90].map((m) => <Chip key={m} active={p.sessionMinutes === m} onClick={() => onChange({ sessionMinutes: m })}>{m} min</Chip>)}
      </ChipGroup>
      <ChipGroup label="Preferred intensity">
        {(['light', 'moderate', 'hard'] as const).map((v) => <Chip key={v} active={p.intensity === v} onClick={() => onChange({ intensity: v })}><span className="capitalize">{v}</span></Chip>)}
      </ChipGroup>
    </div>
  )
}

export function PreferenceFields({ value: p, onChange }: Props) {
  const locations: [Location, string][] = [['gym', 'Gym'], ['home', 'Home'], ['both', 'Both']]
  const diets: [Diet, string][] = [['any', 'Non-vegetarian'], ['vegetarian', 'Vegetarian'], ['eggetarian', 'Eggetarian'], ['vegan', 'Vegan'], ['jain', 'Jain']]
  return (
    <div className="space-y-5">
      <ChipGroup label="Where you train">
        {locations.map(([id, l]) => <Chip key={id} active={p.location === id} onClick={() => onChange({ location: id })}>{l}</Chip>)}
      </ChipGroup>
      <ChipGroup label="Equipment you have (none = bodyweight)">
        {EQUIPMENT_OPTIONS.map(([id, l]) => (
          <Chip key={id} active={p.availableEquipment.includes(id)} onClick={() => {
            const list = p.availableEquipment.includes(id) ? p.availableEquipment.filter((x) => x !== id) : [...p.availableEquipment, id]
            onChange({ availableEquipment: list, equipment: equipmentLevel(list) })
          }}>{l}</Chip>
        ))}
      </ChipGroup>
      <ModePicker value={p.training} change={training => onChange({ training })} />
      <p className="text-xs text-fog">Mode defaults are saved on this device.</p>
      <ChipGroup label="Food preference">
        {diets.map(([id, l]) => <Chip key={id} active={p.diet === id} onClick={() => onChange({ diet: id })}>{l}</Chip>)}
      </ChipGroup>
      <LimitationFields value={p} onChange={onChange} />
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-bold">Default rest (seconds)</span>
        <Stepper label="rest seconds" value={p.restSeconds} min={15} max={300} step={15} onChange={(restSeconds) => onChange({ restSeconds })} />
      </div>
      <Toggle label="Sound when rest ends" checked={p.sound} onChange={(sound) => onChange({ sound })} />
    </div>
  )
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-3 text-left text-sm font-bold">
      {label}
      <span className={cx('flex h-7 w-12 shrink-0 rounded-full p-1 transition-colors', checked ? 'justify-end bg-lime' : 'justify-start bg-line')}>
        <span className={cx('size-5 rounded-full', checked ? 'bg-ink' : 'bg-fog')} />
      </span>
    </button>
  )
}
