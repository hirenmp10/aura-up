import { useState } from 'react'
import { servingView, type ServingView } from '../../nutrition/foods'
import { ALLERGEN_LABELS, type Allergen, type DietClass } from '../../nutrition/types'
import { useStore } from '../../store/useStore'
import { Button, Chip, Field, NumberInput, inputClass } from '../ui'

const BLANK = { name: '', serving: '1 serving', kcal: 0, protein: 0, carbs: 0, fat: 0, price: 0 }

export function CustomFoodForm({ submitLabel, onSaved }: { submitLabel: string; onSaved?: (v: ServingView) => void }) {
  const [food, setFood] = useState(BLANK)
  const [diet, setDiet] = useState<DietClass>('vegetarian')
  const [allergens, setAllergens] = useState<Allergen[] | null>(null)

  const save = () => {
    const { price, name, serving, ...nutrients } = food
    const id = useStore.getState().addCustomFood({ ...nutrients, name: name.trim(), serving: serving.trim() || '1 serving', diet, allergens, ...(price > 0 && { price }) })
    onSaved?.(servingView(id, useStore.getState().customFoods)!)
    setFood(BLANK)
    setAllergens(null)
  }

  return (
    <form className="mt-4 grid grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); if (food.name.trim()) save() }}>
      <div className="col-span-2">
        <Field label="Food name"><input className={inputClass} value={food.name} maxLength={60} onChange={(e) => setFood({ ...food, name: e.target.value })} /></Field>
      </div>
      <Field label="Serving"><input className={inputClass} value={food.serving} maxLength={40} onChange={(e) => setFood({ ...food, serving: e.target.value })} /></Field>
      {([['kcal', 'Calories'], ['protein', 'Protein (g)'], ['carbs', 'Carbs (g)'], ['fat', 'Fat (g)'], ['price', 'Price ₹ (optional)']] as const).map(([key, label]) => (
        <Field key={key} label={label}><NumberInput label={label} value={food[key]} max={5000} onChange={(v) => setFood((c) => ({ ...c, [key]: v }))} /></Field>
      ))}
      <div className="col-span-2">
        <Field label="Diet type">
          <select className={inputClass} value={diet} onChange={(e) => setDiet(e.target.value as DietClass)}>
            <option value="vegan">Vegan</option><option value="vegetarian">Vegetarian</option><option value="egg">Contains egg</option><option value="nonveg">Non-vegetarian</option>
          </select>
        </Field>
      </div>
      <div className="col-span-2">
        <p className="mb-2 text-xs font-bold uppercase tracking-wider text-fog">Allergens</p>
        <div className="flex flex-wrap gap-2">
          <Chip active={allergens === null} onClick={() => setAllergens(null)}>Not sure</Chip>
          <Chip active={allergens?.length === 0} onClick={() => setAllergens([])}>None</Chip>
          {(Object.keys(ALLERGEN_LABELS) as Allergen[]).map((a) => (
            <Chip key={a} active={!!allergens?.includes(a)} onClick={() => setAllergens(allergens?.includes(a) ? allergens.filter((x) => x !== a) : [...(allergens ?? []), a])}>{ALLERGEN_LABELS[a]}</Chip>
          ))}
        </div>
      </div>
      <Button type="submit" className="col-span-2 mt-2" disabled={!food.name.trim()}>{submitLabel}</Button>
    </form>
  )
}
