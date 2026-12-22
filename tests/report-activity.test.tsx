import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { activityDays } from '../src/engine/reportActivity'
import { addDays, todayKey } from '../src/lib/date'
import type { WorkoutLog } from '../src/types'
import Analytics from '../src/pages/Analytics'

const today = todayKey()
const workout: WorkoutLog = {id:'w', name:'Bodyweight', date:today, durationMin:1, exercises:[
  {exerciseId:'squat', sets:[{done:true,weight:0,reps:13},{done:false,weight:0,reps:20}]},
]}
const logged = [workout]
vi.mock('../src/store/useStore',async importOriginal=>{
  const original = await importOriginal<typeof import('../src/store/useStore')>()
  return {...original,useStore:(select?: (v:unknown)=>unknown)=>{
    const data={...original.initial,profile:{daysPerWeek:4,unit:'kg'},workouts:logged}
    return select ? select(data) : data
  }}
})
it('renders a one-minute squat session as seven dates with one highlight and no misleading charts',()=>{
  const html=renderToStaticMarkup(<MemoryRouter><Analytics/></MemoryRouter>)
  expect(html).toContain('activity-days')
  expect(html).toContain('13 reps')
  expect(html).toContain('1 min')
  expect(html).not.toMatch(/No weighted sets|Minutes chart|Volume \(kg\)|Plateaus/)
})
it('combines sessions by local day, excludes demo and out-of-range logs and separates holds from reps',()=>{
  const days=activityDays([workout,{...workout,demo:true},{...workout,date:addDays(today,-7)},
    {...workout,id:'b',exercises:[{exerciseId:'plank',sets:[{done:true,weight:0,reps:45}]}]}],today)
  expect(days).toHaveLength(7)
  expect(days.filter(d=>d.workouts)).toEqual([{date:today,workouts:2,reps:13,minutes:2,sets:2,volume:0}])
})
