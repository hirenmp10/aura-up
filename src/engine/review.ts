import { exerciseById } from '../data/exercises'
import { addDays } from '../lib/date'
import type { WorkoutLog } from '../types'
import { personalRecords } from './analytics'
import { isAllowed } from './constraints'
import { constraintsFor, estimateMinutes, sessionMuscles, type TrainingInput } from './generator'
import { editExercise, swapExercise } from './modify'
import type { WeekPlan } from './types'

export function completed(workouts: WorkoutLog[], today: string) {
  const seen = new Set<string>()
  return workouts.filter(w => {
    if (w.demo || w.date > today || seen.has(w.id) || !w.exercises.some(e => e.sets.some(s => s.done))) return false
    seen.add(w.id)
    return true
  }).sort((a,b) => a.date.localeCompare(b.date))
}

export function workoutEvidence(log: WorkoutLog, workouts: WorkoutLog[]) {
  const older = completed(workouts,log.date).filter(w => w.date < log.date)
  const records = personalRecords(older)
  return log.exercises.filter(e => e.sets.some(s => s.done)).map(e => {
    const info = exerciseById(e.exerciseId)
    const unit = info?.measure ?? 'unknown'
    const sets = e.sets.filter(s => s.done)
    const note = log.practice?.[e.exerciseId]
    // Compare only the same variation, assistance and external load. No inferred tube force.
    const load = sets[0].weight
    const comparable = sets.every(s => s.weight === load) && !info?.custom && !!info
    const previous = comparable && [...older].reverse().find(w =>
      w.practice?.[e.exerciseId]?.assistance === note?.assistance &&
      w.exercises.some(x => x.exerciseId === e.exerciseId && x.sets.some(s => s.done && s.weight === load)))
    const previousBest = previous ? Math.max(...previous.exercises.filter(x => x.exerciseId === e.exerciseId)
      .flatMap(x => x.sets.filter(s => s.done && s.weight === load).map(s => s.reps))) : null
    const best = Math.max(...sets.map(s => s.reps))
    const metric = unit === 'reps' ? 'max_reps' : 'longest_duration'
    const record = records.find(r => r.exerciseId === e.exerciseId && r.type === metric)
    return {
      id: e.exerciseId, sets: sets.length, unit, total: sets.reduce((n,s) => n+s.reps,0), best, previousBest,
      newBest: !!record && !load && comparable && !note?.assistance && best > record.value && previousBest !== null,
      ...(note && { feeling:note.feeling, control:note.control, assistance:note.assistance }),
    }
  })
}

export function guidance(log: WorkoutLog | undefined, input: TrainingInput) {
  const constraints = constraintsFor(input)
  const facts = log ? workoutEvidence(log,input.workouts) : []
  const difficult = facts.filter(x => x.feeling === 'Too difficult' || x.feeling === 'Could not finish' || x.control === 'Unsteady')
  const missing = !log ? ['completed workout'] : [
    ...(!log.feedback ? ['session rating'] : []),
    ...(!facts.some(x => x.feeling) ? ['exercise feedback'] : []),
    ...(!facts.some(x => x.previousBest !== null) ? ['comparable prior set'] : []),
  ]
  const suggestion = !log ? 'Log a session first. There is no completed workout to review.'
    : log.feedback?.discomfort ? 'Stop any painful movement and review your check-in before training.'
    : difficult.length ? 'Review an easier variation or fewer sets for the exercises you flagged.'
    : (log.feedback?.difficulty ?? 0) >= 4 ? 'Which exercises felt too difficult?'
    : 'Keep the current difficulty until there is consistent evidence for a change.'
  return { suggestion, facts, missing, flagged: difficult.map(x => x.id), difficulty:log?.feedback?.difficulty,
    constraints:{level:constraints.level, areas:[...constraints.areas], equipment:[...constraints.equipment]},
    requiresConfirmation: !!difficult.length }
}

// Deliberately short, directional regressions. Same-pattern alternatives are not necessarily easier.
const easier: Record<string,string[]> = {
  pushup:['incline-pushup','wall-pushup'], 'diamond-pushup':['pushup','wall-pushup'],
  'knee-pushup':['wall-pushup'], 'incline-pushup':['wall-pushup'], 'single-bridge':['glute-bridge'],
  'split-squat':['bw-squat'], 'reverse-lunge':['bw-squat'],
}
export function easePreview(input:TrainingInput, plan:WeekPlan|undefined, when:'last'|'yesterday', scope:'final_two'|'flagged') {
  const logs = completed(input.workouts,input.today)
  const matches = when === 'yesterday' ? logs.filter(w => w.date === addDays(input.today,-1)) : logs
  const log = matches.at(-1)
  if (!log) return { error:'No matching completed workout. Which session did you mean?' }
  if (matches.filter(w => w.date === log.date).length > 1) return { error:'There are multiple workouts on that date. Which one did you mean?' }
  if (log.feedback?.discomfort) return {error:'Review your discomfort in the check-in before changing the plan.'}
  const review = guidance(log,input)
  const ids = scope === 'flagged' ? review.flagged : review.facts.slice(-2).map(x=>x.id)
  if (!ids.length || (scope === 'final_two' && new Set(ids).size !== 2)) return {error:'Which completed exercises should I adjust?'}
  const day = plan?.days.find(d => d.date > input.today && !d.edited && !d.skipped && !d.movedTo && d.type === 'training' &&
    ids.every(id => d.session?.exercises.some(p => p.exerciseId === id)))
  if (!day?.session) return {error:'No unedited upcoming session this week contains those exercises together. Review your next plan first.'}
  const c = constraintsFor(input,day.date)
  let session = day.session
  const lines = [`Recorded ${log.date} · ${review.difficulty ? 'workout difficulty '+review.difficulty+'/5' : 'no workout rating'}`]
  for (const id of ids) {
    const original = session.exercises.find(p => p.exerciseId === id)!
    const replacement = easier[id]?.find(x => !session.exercises.some(p => p.exerciseId === x) && isAllowed(exerciseById(x),c))
    const fact = review.facts.find(x => x.id === id)!
    const name = exerciseById(id)?.name ?? 'Unknown exercise'
    lines.push(`${name} · ${fact.sets} sets logged · ${fact.feeling ?? 'no individual rating'}`)
    if (replacement) {
      session = swapExercise(session,id,replacement,input,c)
      session = editExercise(session,replacement,{sets:original.sets,reps:original.reps})
      session = {...session,exercises:session.exercises.map(p=>p.exerciseId === replacement ? {...p,restSec:original.restSec} : p)}
      lines.push(`${day.date} · ${name} → ${exerciseById(replacement).name} · ${original.sets} × ${original.reps}`)
    } else if (original.sets > 1) {
      session = editExercise(session,id,{sets:original.sets-1})
      lines.push(`${day.date} · ${name} · no verified easier swap, reduce ${original.sets} sets to ${original.sets-1}.`)
    } else return {error:`No suitable easier option for ${name}. Leave this plan unchanged.`}
  }
  if (!session.exercises.every(p=>isAllowed(exerciseById(p.exerciseId),c))) return {error:'The session conflicts with your current limits. Rebuild it first.'}
  return { session:{...session,minutes:estimateMinutes(session),muscles:sessionMuscles(session.exercises)}, date:day.date, lines }
}
