import { gear, labels, modes, presets, ratings, readModes, type TrainingModes } from '../engine/modes'
import { TUBE_COLOURS } from '../engine/tubes'
import { Chip } from './ui'

function toggle<T>(list: T[], item: T) {
  return list.includes(item) ? list.filter(x => x !== item) : [...list, item]
}

export function ModePicker({ value, change }: { value?: TrainingModes; change: (value?: TrainingModes) => void }) {
  const m = readModes(value) ?? { modes: [], ratings: [], gear: [], gymDays: [0,4], selected: undefined }
  const patch = (p: Partial<TrainingModes>) => change(readModes({ ...m, ...p, ...(p.modes && {weekendSplit:false}) }))
  const both = m.modes.includes('gym') && m.modes.includes('home')
  const tube = m.modes.includes('tube')
  return <div className="space-y-3 text-sm">
    <p className="font-bold text-lime">{m.modes.length > 1 ? 'Beast Mode' : 'Training modes'} · choose one or combine</p>
    <div className="flex flex-wrap gap-2">
      {modes.map(x => <Chip key={x} active={m.modes.includes(x)} onClick={() => patch({ modes: toggle(m.modes,x) })}>{labels[x]}</Chip>)}
      <Chip active={m.modes.length === modes.length} onClick={() => patch({ modes: [...modes] })}>Select all</Chip>
      <Chip active={!m.modes.length} onClick={() => change()}>Standard plan</Chip>
    </div>
    <details>
      <summary className="cursor-pointer font-bold">Beast Mode presets</summary>
      <p className="my-2 text-fog">Custom Beast · choose a preset or combine modes above. One session budget applies across all disciplines.</p>
      <div className="flex flex-wrap gap-2">
        {Object.entries(presets).map(([name, selection]) => <Chip key={name} active={selection.join() === m.modes.join()} onClick={() => patch({ modes: selection })}>{name}</Chip>)}
      </div>
    </details>
    {m.modes.length > 1 && <p className="rounded-xl border border-lime/30 bg-lime/10 p-3 font-bold">{m.modes.map(x => labels[x]).join(' + ')}</p>}
    {m.weekendSplit && <p>Gym days are gym-only. Other days use calisthenics and tubes. Change the mode selection to reset this split.</p>}
    {both && <>
      <p>Gym days · remaining days at home</p>
      <div className="flex flex-wrap gap-2">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((day,i) => <Chip key={day} active={m.gymDays.includes(i)} onClick={() => patch({ gymDays: toggle(m.gymDays,i) })}>{day}</Chip>)}</div>
    </>}
    {tube && <>
      <p>Owned tubes · nominal pounds, variable tension</p>
      <div className="flex flex-wrap gap-2">{ratings.map(lb => <Chip key={lb} active={m.ratings.includes(lb)} onClick={() => patch({ ratings: toggle(m.ratings,lb) })}>{lb} lb{m.colours?.[lb] ? ` · ${m.colours[lb]}` : ''}</Chip>)}</div>
      {m.ratings.length > 0 && <details>
        <summary className="cursor-pointer font-bold">Tube colours (optional)</summary>
        <p className="my-2 text-fog">Colours differ between brands, so tell us which is which. Used only as labels.</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{m.ratings.map(lb => <label key={lb} className="flex items-center gap-2">{lb} lb
          <select aria-label={`${lb} lb tube colour`} className="min-h-10 flex-1 rounded-xl bg-raised p-2" value={m.colours?.[lb] ?? ''}
            onChange={e => { const { [lb]: _, ...rest } = m.colours ?? {}; patch({ colours: e.target.value ? { ...rest, [lb]: e.target.value } : rest }) }}>
            <option value="">Not set</option>{TUBE_COLOURS.map(c => <option key={c}>{c}</option>)}
          </select></label>)}</div>
      </details>}
      {m.selected ? <label>Use one tube <select className="rounded-xl bg-raised p-2" value={m.selected} onChange={e => patch({ selected: Number(e.target.value) })}>
        {m.ratings.map(lb => <option key={lb} value={lb}>{lb} lb</option>)}
      </select></label> : <p className="text-ember">Select a tube to include tube exercises.</p>}
      <p className="text-fog">Flat bands are separate. Confirm handles or factory grips. No stacking, even with a rated kit. Inspect before use and follow the manufacturer’s limits.</p>
    </>}
    {(tube || m.modes.includes('calisthenics')) && <div className="flex flex-wrap gap-2">
      {Object.entries(gear).filter(([key]) => tube || !['handles','grips','straps','door','fixed','stackable'].includes(key)).map(([key,name]) =>
        <Chip key={key} active={m.gear.includes(key)} onClick={() => patch({ gear: toggle(m.gear,key) })}>{name}</Chip>)}
    </div>}
    {m.modes.length > 0 && <p className="text-xs text-fog">Home and Gym modes set the venue for generated sessions. Select only equipment available where you train. When alternating, confirm portable equipment for both places. Some accessories have no exercises yet.</p>}
  </div>
}
