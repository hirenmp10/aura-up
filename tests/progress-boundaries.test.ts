import { it, expect } from 'vitest'
import { weeklyComparison, monthlyComparison, consistency, weightTrend } from '../src/engine/analytics'
import { streaks } from '../src/lib/calc'
import { mondayOf } from '../src/engine/generator'
import { addDays } from '../src/lib/date'
import type { WorkoutLog } from '../src/types'

const log = (date: string, id = date): WorkoutLog => ({
  id, date, name:'Synthetic', durationMin:15,
  exercises:[{exerciseId:'bench',sets:[{weight:20,reps:5,done:true},{weight:20,reps:10,done:false}]}],
})

it('counts separate sessions on a date, but one training day, across the March DST boundary', () => {
  const today = '2026-03-09'
  const history = [log('2026-03-01'),log('2026-03-02'),log('2026-03-08'),log(today),log(today,'second')]
  expect(addDays(today,-1)).toBe('2026-03-08')
  expect(mondayOf('2026-03-08')).toBe('2026-03-02')
  expect(weeklyComparison(history,today).map(({current,previous,changePct}) => [current,previous,changePct])).toEqual([
    [2,1,100],[30,15,100],[2,1,100],[200,100,100],
  ])
  expect(consistency(history,3,today).map(x=>x.days)).toEqual([1,2,1])
  expect(streaks(history).best).toBe(2)
  expect(weightTrend([{date:'2026-02-23',kg:71},{date:'2026-03-02',kg:70.5},{date:today,kg:70}],today)?.perWeekKg).toBe(-0.5)
})

it('compares adjacent 28-day windows across year end, excluding future and expired entries', () => {
  const today='2026-01-01'
  const logs = [-56,-55,-28,-27,0,1].map(day=>log(addDays(today,day)))
  expect(monthlyComparison(logs,today)[0]).toMatchObject({current:2,previous:2,changePct:0})
  expect(monthlyComparison(logs.filter(x=>x.date!==today),today)[3]).toMatchObject({current:100,previous:200,changePct:-50})
})
