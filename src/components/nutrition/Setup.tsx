import {needsReview,reviewMessage} from "../../science/safety"
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { FOOD_DB, foodById } from '../../data/foodDb'
import { ACTIVITY_LABELS, estimateNutrition, SOURCES } from '../../nutrition/estimate'
import { ALLERGEN_LABELS, type Activity, type Allergen, type Condition, type Cooking, type NutritionPrefs } from '../../nutrition/types'
import { useStore } from '../../store/useStore'
import type { Diet } from '../../types'
import { Toggle } from '../ProfileFields'
import { Button, Card, Chip, Field, NumberInput, SectionTitle, inputClass } from '../ui'
import { CustomFoodForm } from './CustomFoodForm'

const DIETS: [Diet, string][] = [['any', 'Non-vegetarian'], ['vegetarian', 'Vegetarian'], ['eggetarian', 'Eggetarian'], ['vegan', 'Vegan'], ['jain', 'Jain']]
const COOKING: [Cooking, string][] = [['none', 'No cooking'], ['minimal', 'Quick cooking'], ['full', 'Full kitchen']]
const CONDITIONS: [Condition, string][] = [
  ['medical', 'I have a medical condition (e.g. diabetes, kidney disease)'],
  ['pregnancy', 'I am pregnant or breastfeeding'],
  ['eating_disorder', 'I have or have had an eating disorder, or tracking calories worries me'],
]

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-fog">{label}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}

export function NutritionSetup() {
  const { profile, nutritionPrefs: p, targets, customFoods, setNutritionPrefs: set, updateProfile, setTargets, removeCustomFood } = useStore()
  const restricted=needsReview(profile!,p.conditions)
  const estimate = estimateNutrition(profile!, p)
  const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])
  const applied = targets.kcal === estimate.kcal && targets.protein === estimate.protein

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Card className="space-y-5">
        <Group label="Diet">{DIETS.map(([id, l]) => <Chip key={id} active={profile!.diet === id} onClick={() => updateProfile({ diet: id })}>{l}</Chip>)}</Group>
        {profile!.diet === 'jain' && <p className="text-xs text-fog">Excludes meat, eggs, onion, garlic and root vegetables. Practices vary, so check each dish.</p>}
        <Group label="Allergies (never included)">
          {(Object.keys(ALLERGEN_LABELS) as Allergen[]).map((a) => <Chip key={a} active={p.allergies.includes(a)} onClick={() => set({ allergies: flip(p.allergies, a) })}>{ALLERGEN_LABELS[a]}</Chip>)}
        </Group>
        <Field label="Other allergy (optional)"><input className={inputClass} maxLength={80} value={p.otherAllergy} placeholder="e.g. rajma" onChange={(e) => set({ otherAllergy: e.target.value })} /></Field>
        <p className="!mt-2 text-xs text-fog">Allergen data is general. For a serious allergy, always check ingredients and cross-contamination yourself.</p>
        <Field label="Foods you dislike">
          <select className={inputClass} value="" onChange={(e) => set({ dislikes: [...p.dislikes, e.target.value] })}>
            <option value="" disabled>Add a food to avoid…</option>
            {FOOD_DB.filter((f) => !p.dislikes.includes(f.id)).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </Field>
        {p.dislikes.length > 0 && <div className="flex flex-wrap gap-2">{p.dislikes.map((id) => <Chip key={id} active onClick={() => set({ dislikes: p.dislikes.filter((x) => x !== id) })}>{foodById(id)?.name} <X size={12} className="inline" /></Chip>)}</div>}
        <Group label="Where you eat">
          <Chip active={p.eating === 'home'} onClick={() => set({ eating: 'home' })}>Home cooked</Chip>
          <Chip active={p.eating === 'hostel'} onClick={() => set({ eating: 'hostel' })}>Hostel / mess</Chip>
        </Group>
        <Group label="Cooking you can do">{COOKING.map(([id, l]) => <Chip key={id} active={p.cooking === id} onClick={() => set({ cooking: id })}>{l}</Chip>)}</Group>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Daily budget ₹ (0 = none)"><NumberInput label="Daily budget" value={p.budgetDaily} max={100000} onChange={(budgetDaily) => set({ budgetDaily })} /></Field>
          <Field label="Weekly budget ₹ (0 = none)"><NumberInput label="Weekly budget" value={p.budgetWeekly} max={700000} onChange={(budgetWeekly) => set({ budgetWeekly })} /></Field>
        </div>
        <Button variant="ghost" className="!mt-2" onClick={() => set({ budgetDaily: 120, cooking: 'minimal', eating: 'hostel' })}>Use student budget preset (₹120, hostel)</Button>
        <Group label="Meals per day">{([3, 4, 5] as NutritionPrefs['mealsPerDay'][]).map((n) => <Chip key={n} active={p.mealsPerDay === n} onClick={() => set({ mealsPerDay: n })}>{n}</Chip>)}</Group>
        <Toggle label="Pre-workout snack on training days" checked={p.preWorkout} onChange={(preWorkout) => set({ preWorkout })} />
        <Toggle label="Post-workout meal on training days" checked={p.postWorkout} onChange={(postWorkout) => set({ postWorkout })} />
        <Group label="Daily activity outside workouts">{(Object.keys(ACTIVITY_LABELS) as Activity[]).map((a) => <Chip key={a} active={p.activity === a} onClick={() => set({ activity: a })}>{ACTIVITY_LABELS[a]}</Chip>)}</Group>
        {CONDITIONS.map(([id, l]) => <Toggle key={id} label={l} checked={p.conditions.includes(id)} onChange={() => set({ conditions: flip(p.conditions, id) })} />)}
      </Card>

      <Card>
        <SectionTitle title="Suggested daily targets" />
        {restricted ? <p>{reviewMessage}</p> : <><p className="mb-2 text-sm">
          {estimate.showCalories && <><b>{estimate.kcal} kcal</b> · </>}Protein {estimate.protein} g · Carbs {estimate.carbs} g · Fat {estimate.fat} g · Fibre {estimate.fibre} g
        </p>
        {estimate.warnings.map((w) => <p key={w} className="mb-2 rounded-xl border border-ember/40 bg-ember/10 p-3 text-sm">{w}</p>)}
        <ul className="list-disc pl-5 text-xs text-fog">{estimate.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
        <Button className="mt-3 w-full" disabled={applied}
          onClick={() => setTargets({ ...targets, kcal: estimate.kcal, protein: estimate.protein, carbs: estimate.carbs, fat: estimate.fat })}>
          {applied ? 'These are your targets' : 'Use these targets'}
        </Button></>}
        <details className="mt-3 text-xs text-fog">
          <summary className="cursor-pointer font-bold">Methods and sources</summary>
          <ul className="mt-2 space-y-1">{SOURCES.map((s) => <li key={s.id}>{s.text}</li>)}</ul>
        </details>
        <p className="mt-3 text-xs text-fog">General estimates, not a medical or dietary prescription.</p>
      </Card>

      <Card>
        <SectionTitle title="My foods" />
        <ul className="divide-y divide-line/60">
          {customFoods.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span><b>{f.name}</b><span className="block text-xs text-fog">{f.serving} · {f.kcal} kcal · {f.allergens === null ? 'allergens unknown' : f.allergens.map((a) => ALLERGEN_LABELS[a]).join(', ') || 'no allergens'}</span></span>
              <button type="button" aria-label={`Delete ${f.name}`} onClick={() => removeCustomFood(f.id)} className="text-fog"><X size={16} /></button>
            </li>
          ))}
        </ul>
        <details>
          <summary className="cursor-pointer text-sm font-bold text-lime">Add a custom food</summary>
          <CustomFoodForm submitLabel="Save food" />
        </details>
      </Card>
    </div>
  )
}
