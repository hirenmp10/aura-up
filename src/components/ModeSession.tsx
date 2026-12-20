import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { EQUIPMENT_OPTIONS } from '../data/profileDefaults'
import { exerciseById } from '../data/exercises'
import { constraintsFor, FOCUS_TITLES, generateSession } from '../engine/generator'
import { applyReadiness } from '../engine/readiness'
import type { Focus } from '../engine/types'
import { useStore, uid } from '../store/useStore'
import { ModePicker } from './ModePicker'
import { useTraining } from './training/useTraining'
import { Button, Chip } from './ui'

export function ModeSession() {
  const t = useTraining()
  const navigate = useNavigate()
  const active = useStore(s => s.session)
  const [training, setTraining] = useState(t.input.profile.training)
  const [availableEquipment, setAvailable] = useState(t.input.profile.availableEquipment)
  const [minutes, setMinutes] = useState(t.input.profile.sessionMinutes)
  const [focus, setFocus] = useState<Focus>('full')
  const input = { ...t.input, profile: { ...t.input.profile, training, availableEquipment } }
  const constraints = constraintsFor(input)
  const draft = generateSession(input, { id: 'preview', minutes, focus, constraints })
  const session = t.readiness ? applyReadiness(draft,t.readiness,input,constraints) : draft
  return <div className="mt-4 space-y-4 text-sm">
    <p className="text-fog">For today only. Change your weekly defaults and equipment in Profile.</p>
    <p className="text-xs capitalize text-fog">Goal · {input.profile.goal} / {constraints.level} / {constraints.intensity} effort / {constraints.venue} / {input.profile.trainingDays.map(d => ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][d]).join(', ')}</p>
    <ModePicker value={training} change={setTraining} />
    <details>
      <summary className="cursor-pointer font-bold">Available equipment today</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        {EQUIPMENT_OPTIONS.map(([id,name]) => <Chip key={id} active={availableEquipment.includes(id)}
          onClick={() => setAvailable(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev,id])}>{name}</Chip>)}
        <Chip active={!availableEquipment.length} onClick={() => setAvailable([])}>No standard equipment</Chip>
      </div>
    </details>
    <div className="flex flex-wrap gap-2">
      <label>Focus <select className="rounded-xl bg-raised p-2" value={focus} onChange={e => setFocus(e.target.value as Focus)}>
        {Object.entries(FOCUS_TITLES).map(([key,name]) => <option key={key} value={key}>{name}</option>)}
      </select></label>
      {[10,15,25,30,45,60].map(n => <Chip key={n} active={n===minutes} onClick={() => setMinutes(n)}>{n} min</Chip>)}
    </div>
    {t.doneToday && <p className="text-ember">You’ve already logged training today. Check recovery before adding another session.</p>}
    {!session ? <p>Rest today. {t.readiness?.care}</p> : <>
      <h3 className="display text-2xl">{session.title} · about {session.minutes} min</h3>
      {session.notes.map(note => <p className="text-fog" key={note}>{note}</p>)}
      <p>Warm up · {session.warmup.map(d => d.name).join(', ')}</p>
      {session.exercises.map(p => {
        const e = exerciseById(p.exerciseId)
        return <details key={e.id}><summary className="cursor-pointer font-bold">{e.name} · {p.sets} × {p.reps} {e.measure}</summary>
          <p className="mt-1 text-fog">{e.cues.join(' · ')} · Rest {p.restSec}s</p>
        </details>
      })}
      <p>Cool down · {session.cooldown.map(d => d.name).join(', ')}</p>
      <Button disabled={!!active || !session.exercises.length} onClick={() => {
        const store = useStore.getState()
        if (store.session) return
        store.startPlanned({ ...session, id: uid() })
        navigate('/session')
      }}>{active ? 'Finish your current session first' : 'Start this session'}</Button>
    </>}
  </div>
}
