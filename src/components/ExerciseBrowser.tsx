import { ChevronRight, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { TRAINING_LIBRARY, exerciseById, MUSCLES } from '../data/exercises'
import { useStore } from '../store/useStore'
import type { Exercise, Muscle } from '../types'
import { LimitNote } from './LimitNote'
import { Chip, Empty, inputClass } from './ui'

export function ExerciseBrowser({ onSelect, mode = 'view' }: { onSelect: (e: Exercise) => void; mode?: 'view' | 'add' }) {
  const [query, setQuery] = useState('')
  const [muscle, setMuscle] = useState<Muscle | 'All'>('All')
  const [discipline, setDiscipline] = useState('All types')
  const q = query.trim().toLowerCase()
  const custom = useStore((s) => s.customExercises)
  const all = [...custom.filter((c) => !c.archived).map((c) => exerciseById(c.id)), ...TRAINING_LIBRARY]
  const list = all.filter(
    (e) => (discipline === 'All types' || (discipline === 'Calisthenics' ? e.equipment === 'bodyweight' && !e.needs.includes('bands') : e.equipment === 'resistance tube')) &&
      (muscle === 'All' || e.muscle === muscle) && `${e.name} ${e.muscle} ${e.equipment} ${e.needs.join(" ")} ${e.level}`.toLowerCase().includes(q),
  )

  return (
    <div>
      <div className="relative">
        <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-fog" />
        <input type="search" aria-label="Search exercises" placeholder="Search exercises…" value={query} onChange={(e) => setQuery(e.target.value)} className={`${inputClass} !pl-11`} />
      </div>
      <div className="no-scrollbar my-3 flex gap-2 overflow-x-auto py-1">
        {(['All', ...MUSCLES] as const).map((m) => <Chip key={m} active={muscle === m} onClick={() => setMuscle(m)}>{m}</Chip>)}
      </div>
      <div className="mb-3 flex flex-wrap gap-2">{['All types','Calisthenics','Resistance Tube'].map(x => <Chip key={x} active={discipline === x} onClick={() => setDiscipline(x)}>{x}</Chip>)}</div>
      {!list.length && <Empty>No exercises match. Try another search or filter.</Empty>}
      <ul className={mode === 'view' ? 'grid gap-2 md:grid-cols-2 xl:grid-cols-3' : 'space-y-2'}>
        {list.map((e) => (
          <li key={e.id}>
            <button type="button" onClick={() => onSelect(e)} className="flex w-full items-center gap-3 rounded-2xl border border-line/70 bg-panel p-3 text-left transition hover:border-lime/60 active:scale-[0.98]">
              <span className="display grid size-12 shrink-0 place-items-center rounded-xl bg-raised text-xl text-lime">{e.muscle.slice(0, 2)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">{e.name}</span>
                <span className="text-xs capitalize text-fog">{e.custom ? `${e.muscle} · Your exercise` : `${e.muscle} · ${e.equipment} · ${e.level}`}</span>
                <LimitNote id={e.id} />
              </span>
              {mode === 'add' ? <Plus size={18} className="text-lime" /> : <ChevronRight size={18} className="text-fog" />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
