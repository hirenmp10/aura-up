import type { Plan, PlanItem } from '../types'
import { IMAGES } from './images'

const i = (exerciseId: string, sets: number, reps: number): PlanItem => ({ exerciseId, sets, reps })

export const PLANS: Plan[] = [
  {
    id: 'foundation', name: 'Foundation Strength', blurb: 'Full-body basics to build confidence and technique.',
    level: 'beginner', equipment: 'gym', perWeek: 3, minutes: 45, image: IMAGES.gym,
    days: [
      { name: 'Full Body A', items: [i('leg-press', 3, 12), i('lat-pull', 3, 10), i('pushup', 3, 10), i('db-press', 3, 10), i('plank', 3, 30)] },
      { name: 'Full Body B', items: [i('goblet', 3, 12), i('db-row', 3, 10), i('incline-db', 3, 10), i('curl', 3, 12), i('deadbug', 3, 10)] },
    ],
  },
  {
    id: 'ppl', name: 'Push Pull Legs', blurb: 'A classic split for building muscle with more volume.',
    level: 'intermediate', equipment: 'gym', perWeek: 5, minutes: 60, image: IMAGES.barbell,
    days: [
      { name: 'Push', items: [i('bench', 4, 8), i('ohp', 3, 8), i('incline-db', 3, 10), i('lateral', 3, 15), i('pushdown', 3, 12)] },
      { name: 'Pull', items: [i('deadlift', 3, 5), i('lat-pull', 4, 10), i('db-row', 3, 10), i('curl', 3, 12), i('leg-raise', 3, 10)] },
      { name: 'Legs', items: [i('squat', 4, 6), i('rdl', 3, 10), i('leg-press', 3, 12), i('lunge', 3, 12), i('plank', 3, 45)] },
    ],
  },
  {
    id: 'dumbbell', name: 'Dumbbell Builder', blurb: 'Everything you need with a pair of dumbbells.',
    level: 'beginner', equipment: 'dumbbells', perWeek: 4, minutes: 40, image: IMAGES.dumbbells,
    days: [
      { name: 'Upper', items: [i('incline-db', 3, 10), i('db-row', 3, 12), i('db-press', 3, 10), i('curl', 3, 12), i('db-fly', 3, 12)] },
      { name: 'Lower', items: [i('goblet', 4, 12), i('rdl', 4, 10), i('lunge', 3, 12), i('twist', 3, 20)] },
    ],
  },
  {
    id: 'home', name: 'No-Kit Athlete', blurb: 'Bodyweight training you can do in your living room.',
    level: 'beginner', equipment: 'bodyweight', perWeek: 4, minutes: 30, image: IMAGES.home,
    days: [
      { name: 'Strength', items: [i('bw-squat', 3, 15), i('pushup', 3, 10), i('lunge', 3, 12), i('dips', 3, 10), i('superman', 3, 30)] },
      { name: 'Conditioning', items: [i('burpee', 4, 10), i('climber', 4, 30), i('bw-squat', 3, 20), i('plank', 3, 30)] },
    ],
  },
  {
    id: 'engine', name: 'Engine Builder', blurb: 'Running and core work for stamina.',
    level: 'intermediate', equipment: 'bodyweight', perWeek: 4, minutes: 35, image: IMAGES.run,
    days: [
      { name: 'Steady Run', items: [i('run', 1, 25), i('plank', 3, 45), i('deadbug', 3, 12)] },
      { name: 'Intervals', items: [i('run', 4, 4), i('burpee', 3, 12), i('climber', 3, 40)] },
    ],
  },
]

export const planById = (id?: string) => PLANS.find((p) => p.id === id)
