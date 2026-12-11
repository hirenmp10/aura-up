import { X } from 'lucide-react'
import { useState } from 'react'
import { INGREDIENTS } from '../../data/ingredients'
import { priceOf, shoppingList } from '../../nutrition/planner'
import { weekAhead } from '../../store/nutrition'
import { useStore } from '../../store/useStore'
import { Button, Card, Empty, NumberInput, SectionTitle, cx, inputClass } from '../ui'

export function Shopping() {
  const { menus, customFoods, prices, shopping, setShopping, setPrice, generateMenus } = useStore()
  const [item, setItem] = useState('')
  const days = weekAhead(menus)
  const list = shoppingList(days, { custom: customFoods, prices })
  const toggle = (id: string) => setShopping({ checked: shopping.checked.includes(id) ? shopping.checked.filter((x) => x !== id) : [...shopping.checked, id] })

  const row = (id: string, name: string, detail: string, extra?: React.ReactNode) => (
    <li key={id} className="flex items-center gap-3 py-2">
      <label className="flex min-w-0 flex-1 items-center gap-3">
        <input type="checkbox" className="size-5 accent-[#c8f542]" checked={shopping.checked.includes(id)} onChange={() => toggle(id)} />
        <span className={cx('truncate text-sm font-bold', shopping.checked.includes(id) && 'text-fog line-through')}>{name}</span>
      </label>
      <span className="shrink-0 text-sm text-fog">{detail}</span>
      {extra}
    </li>
  )

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Card>
        <SectionTitle title="Shopping list" action={<span className="text-sm font-bold text-lime">About ₹{list.total}</span>} />
        <p className="mb-2 text-xs text-fog">
          From {days.length} planned day{days.length === 1 ? '' : 's'} in the next 7. Quantities are approximate raw amounts. Prices are illustrative, not live market rates.
        </p>
        {!days.length && (
          <>
            <Empty>Plan some meals to build a list.</Empty>
            <Button className="w-full" onClick={() => generateMenus(new Date().toLocaleDateString('en-CA'), 7)}>Plan 7 days</Button>
          </>
        )}
        <ul className="divide-y divide-line/60">
          {list.lines.map((l) => row(l.id, l.name, `${l.grams >= 1000 ? `${(l.grams / 1000).toFixed(1)} kg` : `${l.grams} g`} · ₹${l.inr}`))}
          {list.other.map((name) => row(`custom:${name}`, name, 'your food'))}
          {shopping.extra.map((name) => row(`extra:${name}`, name, '', (
            <button type="button" aria-label={`Remove ${name}`} onClick={() => setShopping({ extra: shopping.extra.filter((x) => x !== name) })} className="text-fog"><X size={15} /></button>
          )))}
        </ul>
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const name = item.trim(); if (name && !shopping.extra.includes(name)) setShopping({ extra: [...shopping.extra, name] }); setItem('') }}>
          <input aria-label="Add shopping item" placeholder="Add an item…" maxLength={60} value={item} onChange={(e) => setItem(e.target.value)} className={inputClass} />
          <Button type="submit" disabled={!item.trim()}>Add</Button>
        </form>
      </Card>

      <Card>
        <details>
          <summary className="cursor-pointer font-bold">Edit ingredient prices (₹ per kg or litre)</summary>
          <p className="my-2 text-xs text-fog">Starting values are rough placeholders. Enter what you actually pay.</p>
          <ul className="space-y-2">
            {INGREDIENTS.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 text-sm">
                <span>{i.name}{prices[i.id] === undefined && <span className="text-xs text-fog"> · illustrative</span>}</span>
                <span className="flex items-center gap-2">
                  <NumberInput label={`${i.name} price`} value={priceOf(i.id, prices)} max={100000} className="!w-28 text-right" onChange={(v) => setPrice(i.id, v)} />
                  <button type="button" aria-label={`Reset ${i.name} price`} disabled={prices[i.id] === undefined} onClick={() => setPrice(i.id, null)} className="text-fog disabled:opacity-20"><X size={15} /></button>
                </span>
              </li>
            ))}
          </ul>
        </details>
      </Card>
    </div>
  )
}
