import { primaryGoal, secondaryGoals } from '../data/goals'
/**
 * What an external AI would be told, and nothing more. Deliberately left out: name, email,
 * height, body weight, sex, the free-text health note, discomfort notes, medical conditions,
 * custom food names, photos, camera data and all demo records. Dates are limited to this plan.
 */
import { completed, guidance } from '../engine/review'
import { activeMemory, preferenceKind } from '../store/coach'
import { reviewQuestion } from './coachInsights'
import { isAllowed } from '../engine/constraints'
import { exerciseById, TRAINING_LIBRARY } from '../data/exercises'
import { exerciseTrends, personalRecords, recoveryTrends, weightTrend } from '../engine/analytics'
import { constraintsFor } from '../engine/generator'
import { recentPainAreas } from '../engine/constraints'
import { practiceHistory } from '../engine/practice'
import { makeSafe } from '../engine/modify'
import { applyReadiness, readiness } from '../engine/readiness'
import { sumFood } from '../lib/calc'
import { redact, screenQuestion } from '../../supabase/functions/_shared/safety'
import { addDays, fromKey } from '../lib/date'
import { estimateNutrition } from '../nutrition/estimate'
import { weeklyNutrition } from '../nutrition/summary'
import { currentPlan, trainingInput } from '../store/training'
import type { Data } from '../store/useStore'
import { MAX_CONTEXT_CHARS } from '../../supabase/functions/_shared/protocol'

const daysAgo = (date: string, today: string) => Math.round((fromKey(today).getTime() - fromKey(date).getTime()) / 86400000)

export function buildContext(d: Data, today: string, question = ''): Record<string, unknown> {
  const input = trainingInput(d, today)
  if (!input) return {}
  input.workouts = completed(input.workouts,today)
  const p = input.profile
  const c = constraintsFor({ ...input, checkIns: d.checkIns })
  const estimate = estimateNutrition(p, d.nutritionPrefs)
  const age = Number(p.age)
  const sensitiveNutrition = d.nutritionPrefs.conditions.includes('eating_disorder')

  // Needed to answer safely, so shared even with personalisation off.
  const base = {
    personalised: d.coach.personalise,
    today,
    profile: { ageBand: !(age >= 18) ? 'under18' : age >= 65 ? '65plus' : 'adult', experience: c.level, tone: d.coach.tone ?? 'friendly' },
    limits: {
      avoidAreas: [...new Set([...c.areas, ...recentPainAreas(d.checkIns, input.workouts, today)])],
      noImpact: c.noImpact,
      intensity: c.intensity,
      equipment: [...c.equipment],
    },
    nutrition: { diet: p.diet, allergies: [...d.nutritionPrefs.allergies, ...(d.nutritionPrefs.otherAllergy ? [redact(d.nutritionPrefs.otherAllergy).slice(0, 40)] : [])] },
  }
  if (!d.coach.personalise) return base

  const memory = activeMemory(d.coach.memory,today).filter(m=>!screenQuestion(m.text,age<18)).filter(m=>{
    if (!question || ['Temporary','Coach style'].includes(preferenceKind(m.text))) return true
    return m.text.toLowerCase().split(/[^a-z]+/).some(word=>word.length>3 && question.toLowerCase().includes(word)) ||
      (/plan|routine|workout/i.test(question) && ['Goal','Schedule','Time of day'].includes(preferenceKind(m.text)))
  }).slice(-6).map(m=>redact(m.text))
  const trainingOnly = !!question && !/meal|food|nutrition|calorie|protein|diet|body weight|weight loss|eat|hydration/i.test(question)
  const targeted = /curl|pull[- ]?up|push[- ]?up|squat|plank/i.exec(question)?.[0].replace(/[- ]/g,'').toLowerCase()
  if (trainingOnly && targeted && !reviewQuestion.test(question) && !/replace|swap/i.test(question)) {
    const matches = TRAINING_LIBRARY.filter(e=>e.name.toLowerCase().replace(/[- ]/g,'').includes(targeted) &&
      (!/tube/i.test(question) || e.id.startsWith('tube-')))
    const ids = new Set(matches.map(e=>e.id))
    const recent = input.workouts.filter(w=>w.exercises.some(e=>ids.has(e.exerciseId)&&e.sets.some(s=>s.done))).slice(-4)
    const focused = {
      ...base, profile:{...base.profile,goal:p.goal},
      schedule:{location:c.venue,training:c.training,minutes:p.sessionMinutes,
        available:matches.filter(e=>isAllowed(e,c)).slice(0,3).map(e=>({id:e.id,needs:e.needs,cues:e.cues.slice(0,3),favorite:c.favorites.has(e.id)}))},
      recentWorkouts:recent.map(w=>({daysAgo:daysAgo(w.date,today),difficulty:w.feedback?.difficulty,
        exercises:w.exercises.filter(e=>ids.has(e.exerciseId)&&e.sets.some(s=>s.done)).slice(0,2).map(e=>({
          id:e.exerciseId,sets:e.sets.filter(s=>s.done).slice(0,5).map(s=>[s.weight,s.reps]),feedback:w.practice?.[e.exerciseId] && {feeling:w.practice[e.exerciseId].feeling,control:w.practice[e.exerciseId].control,assistance:w.practice[e.exerciseId].assistance},
        }))})),memory,
    }
    return JSON.stringify(focused).length <= MAX_CONTEXT_CHARS ? focused : base
  }
  const plan = currentPlan(d, today)
  const planned = plan?.days.find((x) => x.date === today && !x.movedTo && !x.skipped)?.session
  const checkIn = d.checkIns.find((x) => x.date === today)
  const ready = checkIn && readiness(checkIn)
  const session = planned && (ready ? applyReadiness(planned, ready, input, c) : makeSafe(planned, input, c))
  const real = d.food.filter((f) => !f.demo)
  const week = weeklyNutrition(real, d.water.filter((w) => !w.demo), today)
  const eaten = sumFood(real.filter((f) => f.date === today))
  const trend = sensitiveNutrition ? null : weightTrend(d.weights.filter((w) => !w.demo), today)

  const context: Record<string, unknown> = {
    ...base,
    profile: { ...base.profile, goal: p.goal, goals: { primary: primaryGoal(p), secondary: secondaryGoals(p) } },
    schedule: {
      location: c.venue, training: c.training,
      practice: practiceHistory(input.workouts, today).slice(0, 5).map(({ id, assistance, best, history }) => ({ id, assistance, best, sessions: history.length })),
      avoided: [...c.avoided].filter(id => exerciseById(id) && !id.startsWith('custom-')).slice(0, 30),
      favorites: [...c.favorites].filter(id => exerciseById(id) && !id.startsWith('custom-')).slice(0, 15),
      daysPerWeek: p.daysPerWeek, trainingDays: p.trainingDays, sessionMinutes: p.sessionMinutes,
    },
    todaySession: session ? session.exercises.map((x) => ({ id: x.exerciseId, sets: x.sets, reps: x.reps, kg: x.weightKg })) : null,
    upcoming: plan?.days.filter((x) => x.date > today && x.type === 'training' && !x.movedTo && !x.skipped).map((x) => ({ date: x.date, title: x.session?.title })),
    recentWorkouts: input.workouts.slice(-5).map((w) => ({
      daysAgo: daysAgo(w.date, today),
      minutes: w.durationMin,
      exercises: w.exercises.filter(e => e.sets.some(s => s.done)).slice(0, 8).map((e) => ({ id: e.exerciseId, sets: e.sets.filter((s) => s.done).map((s) => [s.weight, s.reps]).slice(0, 6) })),
      ...(w.feedback && { difficulty: w.feedback.difficulty, fatigue: w.feedback.fatigue, discomfort: w.feedback.discomfort }),
    })),
    performance: exerciseTrends(input.workouts).slice(0, 6).map((t) => ({ id: t.exerciseId, sessions: t.sessions, changePct: t.changePct })),
    records: personalRecords(input.workouts).filter((r) => r.type !== 'max_volume').slice(-8).map((r) => ({ id: r.exerciseId, type: r.type, value: r.value })),
    readiness: ready ? { score: ready.score, suggestion: ready.suggestion } : null,
    recovery: recoveryTrends(d.checkIns, input.workouts, today).filter((r) => r.now !== null),
    nutrition: {
      ...base.nutrition,
      ...(!sensitiveNutrition && {
        loggedDays: week.loggedDays,
        avgProtein: week.avgProtein,
        proteinTarget: d.targets.protein,
        proteinToday: real.some(f => f.date === today) ? Math.round(eaten.protein) : null,
        ...(estimate.showCalories && { avgKcal: week.avgKcal }),
      }),
    },
    weightTrend: trend ? { kgPerWeek: trend.perWeekKg } : null,
    adjustments: d.adjustments
      .filter((a) => a.status === 'accepted' || a.status === 'modified')
      .slice(-5)
      .map((a) => ({ kind: a.kind, id: a.exerciseId && exerciseById(a.exerciseId) ? a.exerciseId : undefined, kg: a.weightKg, reps: a.reps })),
    memory,
  }

  if (trainingOnly) {
    delete context.weightTrend
    context.nutrition = base.nutrition
    if (reviewQuestion.test(question) || /replace them/i.test(question)) {
      const log = /yesterday/i.test(question) ? input.workouts.filter(w=>w.date===addDays(today,-1)).at(-1) : input.workouts.at(-1)
      const review = guidance(log,input)
      context.performance = { ...review, facts:review.facts.slice(-6), flagged:review.flagged.slice(-6) }
    }
  }
  // Stay within the gateway's size limit by dropping the bulkiest history first.
  for (const key of ['recentWorkouts', 'records', 'performance', 'memory', 'upcoming']) {
    if (JSON.stringify(context).length <= MAX_CONTEXT_CHARS) break
    const list = context[key]
    if (Array.isArray(list)) {
      while (list.length && JSON.stringify(context).length > MAX_CONTEXT_CHARS) list.shift()
      if (!list.length) delete context[key]
    }
  }
  return JSON.stringify(context).length <= MAX_CONTEXT_CHARS ? context : base
}
