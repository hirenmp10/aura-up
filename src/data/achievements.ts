import { bestWeekStreak } from '../engine/motivation'
import { doneSets, workoutVolume } from '../lib/calc'
import type { FoodEntry, Targets, WaterEntry, WeightEntry, WorkoutLog } from '../types'

interface Input { workouts: WorkoutLog[]; food: FoodEntry[]; water: WaterEntry[]; weights: WeightEntry[]; targets: Targets; targetDays?: number }

export function achievements({ workouts, food, water, weights, targets, targetDays = 3 }: Input) {
  const perDay = water.reduce<Record<string, number>>((a, w) => ({ ...a, [w.date]: (a[w.date] ?? 0) + w.ml }), {})
  const a = (id: string, title: string, desc: string, value: number, goal: number) =>
    ({ id, title, desc, value: Math.min(value, goal), goal, unlocked: value >= goal })
  return [
    a('first', 'First rep', 'Complete your first workout', workouts.length, 1),
    a('ten', 'In the groove', 'Complete 10 workouts', workouts.length, 10),
    // Weeks that met the user's own target: rest days are part of the plan, so they never break it.
    a('streak', 'Steady', 'Meet your weekly training target 3 weeks running', bestWeekStreak(workouts, targetDays), 3),
    a('sets', 'Century', 'Log 100 sets', workouts.reduce((n, w) => n + doneSets(w), 0), 100),
    a('volume', 'Heavy lifter', 'Move 10,000 kg total', Math.round(workouts.reduce((n, w) => n + workoutVolume(w), 0)), 10000),
    a('water', 'Well watered', 'Hit your water goal on 3 days', Object.values(perDay).filter((ml) => ml >= targets.waterMl).length, 3),
    a('food', 'Mindful eater', 'Log meals on 7 days', new Set(food.map((f) => f.date)).size, 7),
    a('weigh', 'Tracking trend', 'Record 5 weigh-ins', weights.length, 5),
  ]
}
