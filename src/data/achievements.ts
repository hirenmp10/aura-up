import { doneSets, streaks, workoutVolume } from '../lib/calc'
import type { FoodEntry, Targets, WaterEntry, WeightEntry, WorkoutLog } from '../types'

interface Input { workouts: WorkoutLog[]; food: FoodEntry[]; water: WaterEntry[]; weights: WeightEntry[]; targets: Targets }

export function achievements({ workouts, food, water, weights, targets }: Input) {
  const perDay = water.reduce<Record<string, number>>((a, w) => ({ ...a, [w.date]: (a[w.date] ?? 0) + w.ml }), {})
  const a = (id: string, title: string, desc: string, value: number, goal: number) =>
    ({ id, title, desc, value: Math.min(value, goal), goal, unlocked: value >= goal })
  return [
    a('first', 'First rep', 'Complete your first workout', workouts.length, 1),
    a('ten', 'In the groove', 'Complete 10 workouts', workouts.length, 10),
    a('streak', 'On fire', 'Train 3 days in a row', streaks(workouts).best, 3),
    a('sets', 'Century', 'Log 100 sets', workouts.reduce((n, w) => n + doneSets(w), 0), 100),
    a('volume', 'Heavy lifter', 'Move 10,000 kg total', Math.round(workouts.reduce((n, w) => n + workoutVolume(w), 0)), 10000),
    a('water', 'Well watered', 'Hit your water goal on 3 days', Object.values(perDay).filter((ml) => ml >= targets.waterMl).length, 3),
    a('food', 'Mindful eater', 'Log meals on 7 days', new Set(food.map((f) => f.date)).size, 7),
    a('weigh', 'Tracking trend', 'Record 5 weigh-ins', weights.length, 5),
  ]
}
