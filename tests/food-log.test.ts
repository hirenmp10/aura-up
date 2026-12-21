/** Sprint 05: natural-language meal logging with Indian names, measures and amounts. Nothing is guessed. */
import { describe, expect, it } from 'vitest'
import { foodById } from '../src/data/foodDb'
import { parseFoodLog } from '../src/nutrition/parseLog'
import { DEFAULT_PROFILE } from '../src/data/profileDefaults'
import type { CoachState } from '../src/engine/coach'
import { constraintsFor } from '../src/engine/generator'
import { askCoach } from '../src/services/ai'
import { currentPlan, ensurePlan, trainingInput } from '../src/store/training'
import { initial, type Data } from '../src/store/useStore'

const MONDAY = '2026-03-02'
function coachState(): CoachState {
  const base: Data = { ...initial, profile: { ...DEFAULT_PROFILE, trainingDays: [0, 2, 4], daysPerWeek: 3 } }
  const d = { ...base, ...ensurePlan(base, MONDAY) }
  const input = trainingInput(d, MONDAY)!
  const plan = currentPlan(d, MONDAY)
  return { input, constraints: constraintsFor(input), plan, session: plan!.days.find((x) => x.date === MONDAY)!.session!, readiness: null }
}

const ids = (text: string) => parseFoodLog(text).items.map((i) => i.foodId)

describe('Indian and Hinglish names', () => {
  it('map everyday names onto the same catalogue food', () => {
    expect(ids('I had 2 chapati and dahi for lunch')).toEqual(['roti', 'curd'])
    expect(ids('I had chawal, daal and chaas')).toEqual(['rice', 'dal', 'buttermilk'])
    expect(ids('I drank a glass of doodh')).toEqual(['milk'])
    expect(ids('I ate 1 katori rajmah with chawal')).toEqual(['rajma', 'rice'])
  })

  it('counts pieces for aliases too', () => {
    expect(parseFoodLog('I had 4 phulka').items).toEqual([{ foodId: 'roti', servings: 2 }])
  })

  it('prefers the plain dish over a restriction variant unless the user asks for one', () => {
    expect(ids('I had curd')).toEqual(['curd'])
    expect(ids('I had poha')).toEqual(['poha'])
    expect(ids('I had poha with no onion')).toEqual(['jain-poha'])
    expect(ids('I had dal and rice')).toEqual(['dal', 'rice'])
  })

  it('leaves dishes that are not in the catalogue unrecognised instead of picking a near miss', () => {
    const log = parseFoodLog('I had a masala omelette and pav bhaji')
    expect(log.items).toEqual([])
    expect(log.unknown).toEqual(['a masala omelette', 'pav bhaji'])
  })
})

describe('amounts', () => {
  it('turns grams into servings of the catalogue portion and says how', () => {
    const base = foodById('paneer-raw')!.portions[0]
    const log = parseFoodLog('I ate 150 g paneer')
    expect(log.items).toEqual([{ foodId: 'paneer-raw', servings: Math.round((150 / base.grams) * 100) / 100 }])
    expect(log.notes[0]).toMatch(/150 g of paneer/)
    expect(parseFoodLog('I ate 150g paneer').items).toEqual(log.items)
  })

  it('accepts millilitres only for drinks and milk, and says it counts them as grams', () => {
    const milk = parseFoodLog('I drank 500 ml milk')
    expect(milk.items).toEqual([{ foodId: 'milk', servings: 2 }])
    expect(milk.notes[0]).toMatch(/counted as about 500 g/)
    const rice = parseFoodLog('I had 200 ml rice')
    expect(rice.items).toEqual([])
    expect(rice.unknown).toEqual(['200 ml rice'])
  })

  it('reads fractions and half plates', () => {
    expect(parseFoodLog('I had half plate biryani').items).toEqual([{ foodId: 'biryani', servings: 0.5 }])
    expect(parseFoodLog('I had 1/2 plate poha').items).toEqual([{ foodId: 'poha', servings: 0.5 }])
  })

  it('refuses impossible amounts rather than clamping them silently', () => {
    expect(parseFoodLog('I ate 5000 g rice')).toMatchObject({ items: [], unknown: ['5000 g rice'] })
  })
})

describe('coach reply', () => {
  it('asks for confirmation, repeats the assumptions and says values are estimates', async () => {
    const reply = await askCoach('I had 150 g paneer and 2 chapati for dinner', coachState(), { consent: false })
    expect(reply.text).toMatch(/Check it before adding/)
    expect(reply.text).toMatch(/150 g of paneer/)
    expect(reply.text).toMatch(/estimates/)
    expect(reply.proposals[0]).toMatchObject({ type: 'log_food', meal: 'Dinner' })
  })
})
