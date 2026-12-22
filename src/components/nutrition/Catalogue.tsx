import { useState } from 'react'
import { amount, lookup, records, importIndian, type Row } from '../../nutrition/catalogue'
import { Button, inputClass } from '../ui'
import { useStore } from '../../store/useStore'
import type { Meal } from '../../types'
const cache = 'aura:indb:2024.11'
export function Catalogue({ meal, date, close }: { meal: Meal; date: string; close: () => void }) {
  const [india, setIndia] = useState<Row[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(cache) ?? '[]')
    } catch {
      return []
    }
  })
  const [source, choose] = useState('USDA')
  const [q, search] = useState('')
  const [picked, pick] = useState<Row>()
  const [weight, weigh] = useState('')
  const [note, tell] = useState('')
  const [checked, check] = useState(false)
  const rows = source === 'USDA' ? records : india
  const totals = picked && +weight > 0 && +weight <= 3000 ? amount(picked, +weight) : null
  return (
    <div className="space-y-3 py-3 text-sm">
      <select
        className={inputClass}
        aria-label="Food database"
        value={source}
        onChange={(e) => {
          choose(e.target.value)
          pick(undefined)
          search('')
          tell('')
        }}
      >
        <option value="USDA">USDA SR Legacy · 7,793 foods</option>
        <option value="INDB">Indian Nutrient Databank · 1,014 recipes</option>
      </select>
      {source === 'INDB' &&
        (!india.length ? (
          <div>
            <p>
              Download the{' '}
              <a
                className="underline text-lime"
                href="https://www.anuvaad.org.in/wp-content/uploads/2020/07/Anuvaad_INDB_2024.11.xlsx"
                target="_blank"
                rel="noreferrer"
              >
                original Anuvaad workbook
              </a>{' '}
              and select it here for offline use on this browser. Only the unmodified November 2024 edition is accepted.
            </p>
            <input
              type="file"
              accept=".xlsx"
              aria-label="Import INDB"
              className={inputClass}
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file) return
                tell('Checking workbook…')
                try {
                  const next = await importIndian(file)
                  localStorage.setItem(cache, JSON.stringify(next))
                  setIndia(next)
                  tell('1,014 recipes imported.')
                } catch {
                  tell('Could not import. Check the workbook edition and local storage.')
                }
              }}
            />
          </div>
        ) : (
          <Button
            variant="ghost"
            onClick={() => {
              localStorage.removeItem(cache)
              setIndia([])
              pick(undefined)
              tell('')
            }}
          >
            Remove local INDB table
          </Button>
        ))}
      <p role="status">{note}</p>
      {!!rows.length && (
        <>
          <input
            className={inputClass}
            type="search"
            aria-label="Search database"
            value={q}
            placeholder="Search by name or food code"
            onChange={(e) => {
              search(e.target.value)
              pick(undefined)
            }}
          />
          <p>
            Manual log only. These records have no verified allergy or diet filters. Check ingredients and preparation.
            Portions are edible grams.
          </p>
          {picked ? (
            <div className="space-y-2">
              <p className="font-bold">
                {picked[1]} · {source} {picked[0]}
              </p>
              <input
                aria-label="Edible grams"
                type="number"
                className={inputClass}
                placeholder="Grams"
                value={weight}
                onChange={(e) => {
                  weigh(e.target.value)
                  check(false)
                }}
              />
              {totals && (
                <p>
                  ≈ {totals.kcal} kcal · P {totals.protein} g · C {totals.carbs} g · F {totals.fat} g
                </p>
              )}
              <label className="block">
                <input type="checkbox" checked={checked} onChange={(e) => check(e.target.checked)} /> I checked the food and
                portion.
              </label>
              <Button
                disabled={!checked || !totals}
                onClick={() => {
                  if (!totals) return
                  useStore
                    .getState()
                    .addFood({
                      name: picked[1].slice(0, 90),
                      date,
                      meal,
                      qty: 1,
                      serving: weight + ' g · ' + source + ' ' + picked[0],
                      ...totals,
                    })
                  close()
                }}
              >
                Log to {meal}
              </Button>
              <Button variant="ghost" onClick={() => pick(undefined)}>
                Back
              </Button>
            </div>
          ) : (
            lookup(rows, q).map((row) => (
              <button
                type="button"
                key={row[0]}
                className="block w-full border-b border-line py-3 text-left"
                onClick={() => {
                  pick(row)
                  weigh('')
                  check(false)
                }}
              >
                {row[1]}
                <span className="block text-fog">
                  {row[0]} · ≈ {Math.round(row[2])} kcal per 100 g
                </span>
              </button>
            ))
          )}
        </>
      )}
    </div>
  )
}
