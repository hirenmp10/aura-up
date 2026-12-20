import { expect, it } from 'vitest'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import { exerciseById } from '../src/data/exercises'
import { tubes } from '../src/data/tubes'
import { constraintsFor, generateSession, generateWeek, planSignature, type TrainingInput } from '../src/engine/generator'
import { modes, ratings, readModes, type TrainingModes } from '../src/engine/modes'
import { isAllowed } from '../src/engine/constraints'
import { substitutes } from '../src/engine/modify'
import { practiceCue, practiceHistory } from '../src/engine/practice'
import { consistency, muscleFrequency, personalRecords, weeklyComparison } from '../src/engine/analytics'
import { buildContext } from '../src/services/coachContext'
import { propose } from '../src/services/coachActions'
import { initial, upgradeData } from '../src/store/useStore'
import { ensurePlan } from '../src/store/training'
import { fromRows, toRows } from '../src/services/sync/rows'
import type { WorkoutLog } from '../src/types'

const today = '2026-03-02'
const kit: TrainingModes = { modes:['tube'], ratings:[15], selected:15, gear:['handles'], gymDays:[0] }
const input = (training?: TrainingModes): TrainingInput => ({
  today, profile:{...DEFAULT_PROFILE, training, trainingDays:[0,2,4]}, adjustments:[], workouts:[], checkIns:[], prefs:{favorites:[],avoided:['lunge']},
})
const subset = <T,>(list:readonly T[],mask:number) => list.filter((_,i) => mask & (1<<i))

it('generates 1395 deterministic weeks across all 15 selections, 31 inventories and three experience levels', () => {
  const seen = new Set<number>()
  for(let mask=1;mask<=15;mask++) for(let bits=1;bits<=31;bits++) for(const [i,experience] of (['beginner','intermediate','advanced'] as const).entries()) {
    const owned = subset(ratings,bits)
    const selected = owned.at(-1)!
    const gear = [['grips'],['handles','door'],['fixed','handles','stackable','straps','parallel']][i]
    const t = input({modes:subset(modes,mask),gear,ratings:owned,selected,gymDays:[0]})
    Object.assign(t.profile,{experience,sessionMinutes:[10,25,45][i],goal:['strength','build','maintain'][i],avoidAreas:bits%3===0?['knee']:[]})
    if(bits%2) t.profile.availableEquipment = ['pullup_bar']
    const week = generateWeek(t)
    for(const {date,session:s} of week.days) {
      if(!s) continue
      const c = constraintsFor(t,date)
      const ids = s.exercises.map(p => p.exerciseId)
      expect(new Set(ids).size).toBe(ids.length)
      expect(s.minutes).toBeLessThanOrEqual(t.profile.sessionMinutes)
      expect(ids.length).toBeLessThanOrEqual(i===0?5:7)
      for(const p of s.exercises) {
        const e = exerciseById(p.exerciseId)
        expect(isAllowed(e,c)).toBe(true)
        expect(p.exerciseId).not.toBe('lunge')
        expect([p.sets,p.reps,p.restSec].every(n => Number.isFinite(n) && n>0)).toBe(true)
        if(c.venue==='home') expect(e.needs.some(k=>['machines','barbell','cardio','cables'].includes(k))).toBe(false)
        if(bits%3===0) expect(e.stresses).not.toContain('knee')
        if(i===0) expect(e.level).toBe('beginner')
        if(mask===8) expect(e.equipment).toBe('resistance tube')
        if(e.equipment==='resistance tube') {
          expect(mask & 8).toBe(8)
          expect(e.id.endsWith('-'+selected)).toBe(true)
          expect(p.weightKg).toBe(0)
          if(!i) expect(e.needs).not.toContain('anchor')
          seen.add(selected)
        }
      }
    }
  }
  expect([...seen].sort()).toEqual(ratings)
},30000)

it('requires explicit kit, including rated anchors, and never substitutes an unowned variant', () => {
  const allowed = (gear:string[]) => tubes.filter(e=>isAllowed(e,constraintsFor(input({...kit,gear})))).map(e=>e.id)
  expect(allowed([])).toEqual([])
  expect(allowed(['door'])).toEqual([])
  expect(allowed(['handles'])).not.toContain('tube-press-15')
  expect(allowed(['handles','door'])).toContain('tube-press-15')
  expect(allowed(['handles','fixed'])).toContain('tube-press-15')
  expect(allowed(['handles','stackable'])).toEqual(allowed(['handles']))
  expect(readModes({...kit,ratings:[-1,15,999],selected:999})).toMatchObject({ratings:[15],selected:15})
  expect(new Set(tubes.map(e=>e.id)).size).toBe(tubes.length)
  for(const e of tubes) expect(e.cues.length).toBeGreaterThanOrEqual(3)
  const swaps = substitutes('bw-squat',constraintsFor(input(kit)))
  expect(swaps.length).toBeGreaterThan(0)
  expect(swaps.every(e=>e.id.startsWith('tube-') && e.id.endsWith('-15'))).toBe(true)
})

it('alternates venues, keeps temporary choices isolated, and validates AI proposals', () => {
  const t = input({...kit,modes:[...modes]})
  const before = planSignature(t)
  const days = generateWeek(t).days
  expect(days[0].session?.title).toContain('Gym Beast')
  expect(days[2].session?.title).toContain('Home Beast')
  const temporary = generateSession(input(kit),{id:'x',focus:'full'})
  expect(temporary.exercises.length).toBeGreaterThan(1)
  expect(planSignature(t)).toBe(before)
  const d = {...initial,profile:input(kit).profile}
  const data = {...d,...ensurePlan(d,today)}
  expect(buildContext(data,today)).toMatchObject({schedule:{training:kit}})
  expect(propose({type:'replace_exercise',exerciseId:temporary.exercises[0].exerciseId,replacementId:'bench'},data,today)).toHaveProperty('rejected')
  expect(propose({type:'generate_workout',focus:'full',minutes:25},data,today)).toHaveProperty('apply')
})

const log = (id:string, exerciseId:string, reps:number):WorkoutLog => ({id,date:today,name:'Practice',durationMin:10,exercises:[{exerciseId,sets:[{reps,weight:0,done:true},{reps:99,weight:0,done:false}]}]})
it('tracks distinct same-day practices, excludes duplicates, future, demo, unfinished and invalid sets, and recomputes edits', () => {
  const a = log('a','tube-row-15',7)
  const b = log('b','tube-row-15',9)
  const samples = [a,b,a,{...b,id:'c',demo:true},{...b,id:'d',date:'2026-03-03'},log('e','pushup',NaN),log('f','pushup',0)]
  expect(practiceHistory(samples,today)).toMatchObject([{best:9,history:[{sets:1,total:7},{sets:1,total:9}]}])
  b.exercises[0].sets[0].reps=5
  expect(practiceHistory([a,b],today)[0].best).toBe(7)
  expect(practiceHistory([b],today)[0].best).toBe(5)
  expect(practiceHistory([log('hold','plank',32)],today)[0].best).toBe(32)
  expect(consistency([a,b,samples[4]],3,today).at(-1)?.days).toBe(1)
  expect(weeklyComparison([a,b],today).map(x=>x.current)).toEqual([2,20,2,0])
  expect(personalRecords([a,b])).toMatchObject([{type:'max_reps',value:7}])
  a.exercises[0].sets[0].done=false
  expect(muscleFrequency([a],today)).toEqual([])
})
it('round-trips exercise keys and owner-local settings without changing old histories', () => {
  const old = upgradeData({profile:DEFAULT_PROFILE,workouts:[log('old','bw-squat',8)]})
  expect(old.profile?.training).toBeUndefined()
  const d = {...old,profile:input(kit).profile,workouts:[...old.workouts,log('new','tube-row-15',11)]}
  const back = fromRows(toRows(d),d)
  expect(back.profile?.training).toEqual(kit)
  expect(back.workouts.map(w=>w.exercises[0].exerciseId).sort()).toEqual(['bw-squat','tube-row-15'])
  expect(old.workouts).toHaveLength(1)
})
it('only uses eligible movements for focused work, and never prescribes a resisted recovery session', () => {
  const full = input({...kit,gear:['handles','fixed']})
  for (const focus of ['arms','core','push','pull','upper','lower','legs','full'] as const) {
    const s = generateSession(full,{id:'focus',focus})
    expect(s.exercises.length,focus).toBeGreaterThan(0)
    expect(s.exercises.every(p=>p.exerciseId.endsWith('-15'))).toBe(true)
  }
  expect(generateSession(full,{id:'light',focus:'mobility'}).exercises).toEqual([])
  full.prefs.avoided = ['tube-curl-10']
  expect(isAllowed(exerciseById('tube-curl-15'),constraintsFor(full))).toBe(false)
  const missing = input({...kit,gear:[]})
  const s = generateSession(missing,{id:'missing',focus:'full'})
  expect(s.exercises).toEqual([])
  expect(s.notes.join(' ')).toContain('No tube movement fits')
})

it('covers cold starts across 504 standard profiles, including small time budgets and empty equipment lists', () => {
  let count = 0
  for (const goal of ['build','strength','lose','maintain','endurance','bodyweight','mobility'] as const)
    for (const experience of ['beginner','intermediate','advanced'] as const)
      for (const sessionMinutes of [10,20,30,60])
        for (const availableEquipment of [[],['dumbbells'],['pullup_bar','bench']])
          for (const location of ['home','gym'] as const) {
            const t = input()
            t.profile = {...t.profile,goal,experience,sessionMinutes,availableEquipment,location}
            const c = constraintsFor(t)
            const plan = generateWeek(t)
            const first = plan.days[0].session!
            expect(first.exercises.length).toBeGreaterThan(0)
            expect(first.minutes).toBeLessThanOrEqual(sessionMinutes)
            for (const p of first.exercises) {
              const e = exerciseById(p.exerciseId)
              expect(e.cues.length).toBeGreaterThan(0)
              expect(isAllowed(e,c)).toBe(true)
              expect(e.needs.every(k => availableEquipment.includes(k))).toBe(true)
              expect([p.sets,p.reps,p.restSec,p.weightKg].every(Number.isFinite)).toBe(true)
            }
            count++
          }
  expect(count).toBe(504)
})

it('keeps assisted work out of unassisted records and requires explicit control on separate days',()=>{
  const a=log('a','pullup',10)
  a.practice={pullup:{assistance:'Band'}}
  const b=log('b','pullup',3)
  expect(practiceHistory([a,b],today).map(x=>x.best)).toEqual([10,3])
  expect(personalRecords([a,b]).find(r=>r.type==='max_reps')?.value).toBe(3)
  b.practice={pullup:{control:'Controlled',feeling:'Comfortable'}}
  b.feedback={difficulty:2,fatigue:2,satisfaction:3,energy:3,discomfort:false,discomfortNotes:''}
  expect(practiceCue([a,b],today,'pullup')).toBe(false)
  expect(practiceCue([b,b],today,'pullup')).toBe(false)
  expect(practiceCue([b,{...b,id:'c',date:'2026-03-01'}],today,'pullup')).toBe(true)
})
it('keeps selected home tube gear but never grants a handle or anchor from the generic equipment list',()=>{
  const i=input(kit)
  i.profile.location='home'
  i.profile.availableEquipment=['anchor','fixed','handles']
  const allowed=(id:string)=>isAllowed(exerciseById(id),constraintsFor(i))
  expect(allowed('tube-hammer-15')).toBe(true)
  expect(allowed('tube-press-15')).toBe(false)
  i.profile.training={...kit,gear:['grips']}
  expect(allowed('tube-hammer-15')).toBe(false)
  expect(allowed('tube-curl-15')).toBe(true)
})
