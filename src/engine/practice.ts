import { exerciseById } from '../data/exercises'
import type { WorkoutLog, PracticeNote } from '../types'

/** Group by variation (including tube rating), counting each session once per exercise. */
export function practiceHistory(logs: WorkoutLog[], today: string) {
  const rows = new Map<string, { date: string; sets: number; total: number; best: number; difficulty?: number; note?: PracticeNote }[]>()
  const ids = new Set<string>()
  for (const log of [...logs].sort((a,b) => b.date.localeCompare(a.date))) {
    if (log.demo || log.date > today || ids.has(log.id)) continue
    ids.add(log.id)
    for (const id of new Set(log.exercises.map(x => x.exerciseId))) {
      const e = exerciseById(id)
      if (!e || e.custom || !(e.equipment === 'resistance tube' || (e.equipment === 'bodyweight' && !e.needs.includes('bands') && !['conditioning','mobility'].includes(e.pattern)))) continue
      const reps = log.exercises.filter(x => x.exerciseId === id).flatMap(x => x.sets)
        .filter(s => s.done && Number.isFinite(s.reps) && s.reps > 0).map(s => s.reps)
      if (!reps.length) continue
      const key = id+'|'+(log.practice?.[id]?.assistance ?? '')
      const history = rows.get(key) ?? []
      history.push({ date: log.date, sets: reps.length, total: reps.reduce((a,b) => a+b,0), best: Math.max(...reps), difficulty: log.feedback?.difficulty, note:log.practice?.[id] })
      rows.set(key, history)
    }
  }
  return [...rows].map(([key, history]) => ({ id:key.split('|')[0], assistance:history[0].note?.assistance, history, best: Math.max(...history.map(h => h.best)) }))
}

/** A review cue, never an unlock. Require separate, explicitly rated days without discomfort. */
export function practiceCue(logs: WorkoutLog[], today:string, id:string) {
  const days = new Set<string>()
  for (const w of [...logs].sort((a,b)=>b.date.localeCompare(a.date))) {
    if(w.demo || w.date>today || !w.exercises.some(e=>e.exerciseId===id && e.sets.some(s=>s.done && s.reps>0))) continue
    const note = w.practice?.[id]
    if(!w.feedback || w.feedback.discomfort || w.feedback.difficulty>3 || w.feedback.fatigue>3 ||
      !note || note.assistance || note.control!=='Controlled' || !['Comfortable','Too easy'].includes(note.feeling ?? '')) break
    days.add(w.date)
    if(days.size===2) return true
  }
  return false
}
