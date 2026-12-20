import { exerciseById } from '../data/exercises'
import { constraintsFor, generateSession } from '../engine/generator'
import { isAllowed } from '../engine/constraints'
import { readModes, type TrainingModes } from '../engine/modes'
import { addDays } from '../lib/date'
import { currentPlan, regenerate, setDaySession, trainingInput } from '../store/training'
import type { Data } from '../store/useStore'
import type { AiAction } from '../../supabase/functions/_shared/protocol'
import type { ProposalResult } from './coachActions'

type WeekAction = Extract<AiAction,{type:'plan_week'}>
export function coachWeek(action:WeekAction,d:Data,today:string):ProposalResult {
  const input = trainingInput(d,today)
  const plan = currentPlan(d,today)
  if (!input || !plan) return {rejected:'Open Home to generate your current week first.'}
  const { profile } = input
  const kit = readModes(profile.training)
  if (action.pattern==='saturday_home') {
    const date = addDays(plan.weekStart,5)
    const day = plan.days[5]
    if (!day?.session || day.date!==date || date<=today || day.edited || day.skipped || day.movedTo || day.type!=='training' ||
        constraintsFor(input,date).venue!=='gym') return {rejected:'I need an upcoming, unedited Saturday gym session.'}
    if (kit?.modes.length===1 && kit.modes[0]==='tube') return {rejected:'Your tube-only preference would conflict.'}
    const c = constraintsFor(input,date)
    const replacement = generateSession(input,{id:day.session.id,focus:day.session.focus,
      minutes:Math.min(day.session.minutes,action.minutes),constraints:{...c,venue:'home',equipment:new Set()}})
    if (!replacement.exercises.length || replacement.exercises.some(p=>!isAllowed(exerciseById(p.exerciseId),c)))
      return {rejected:'No compatible home session fits.'}
    return {title:'Home this Saturday only',lines:[date,...replacement.exercises.map(p=>exerciseById(p.exerciseId).name+' · '+p.sets+' × '+p.reps)],
      warnings:['Equipment preferences stay unchanged.'],confirmLabel:'Use Saturday alternative',apply:now=>setDaySession(now,date,replacement)}
  }
  if (!kit?.selected || !kit.modes.includes('tube') || !kit.gear.some(g=>g==='handles'||g==='grips'))
    return {rejected:'Confirm your tube, rating and compatible handles or grips in Profile first.'}
  const hybrid = action.pattern==='weekend_gym'
  if (hybrid && !(kit.modes.includes('gym') || profile.location!=='home')) return {rejected:'Confirm gym access in Profile first.'}
  if (profile.goal==='bodyweight') return {rejected:'Your bodyweight-only goal conflicts with resisted work.'}
  const days = hybrid ? [0,2,4,5] : [0,1,3,5]
  if (constraintsFor(input).maxDays<days.length) return {rejected:'Four days would exceed your current training limit.'}
  if (plan.days.some(x=>x.date>=today && (x.edited||x.skipped||x.movedTo)) || input.workouts.some(w=>w.date===today) || d.session)
    return {rejected:'Keep your manual changes or completed work. Review the schedule in Home before rebuilding.'}
  const training:TrainingModes = {...kit,modes:hybrid ? ['home','gym','calisthenics','tube'] : ['tube'],
    gymDays:hybrid ? [5,6] : [],weekendSplit:hybrid}
  const next = {...profile,training,location:hybrid?'both' as const:'home' as const,sessionMinutes:action.minutes,daysPerWeek:4,trainingDays:days}
  const draft = regenerate({...d,profile:next},today)!
  const upcoming = draft.days.filter(x=>x.date>=today && x.type==='training')
  if (!upcoming.length || upcoming.some(x=>!x.session?.exercises.length)) return {rejected:'There is no usable remaining schedule this week.'}
  for (const day of upcoming) {
    const c = constraintsFor({...input,profile:next},day.date)
    const moves = day.session!.exercises
    if (moves.some(p=>!isAllowed(exerciseById(p.exerciseId),c))) return {rejected:'An exercise conflicts with the equipment or restrictions for that day.'}
    if (hybrid && c.venue==='home' && (!moves.some(p=>p.exerciseId.startsWith('tube-')) || !moves.some(p=>exerciseById(p.exerciseId).equipment==='bodyweight')))
      return {rejected:'Both disciplines do not fit every home session. Review available time, restrictions and equipment.'}
  }
  const lines = upcoming.map(day=>`${day.date} · ${day.session!.title} · ${day.session!.minutes} min · ${day.session!.exercises.map(p=>exerciseById(p.exerciseId).name).join(', ')}`)
  return {title:hybrid?'Home practice and Saturday gym':'Home tubes · Wednesday free',
    lines:[hybrid?'Mon, Wed, Fri calisthenics + tubes · Sat gym':'Mon, Tue, Thu, Sat · tubes only',
      `Other days off · ${action.minutes} min target · ${kit.selected} lb selected`,...lines],
    warnings:['Updates your saved mode, venue, days and duration. Past days and your fitness goal stay unchanged.'],
    confirmLabel:'Save this schedule',apply:now=>({profile:next, weekPlans:now.weekPlans.map(p=>p.weekStart===draft.weekStart?draft:p)})}
}
