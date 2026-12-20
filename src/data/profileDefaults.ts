import type { Equipment, Profile } from '../types'

export const EQUIPMENT_OPTIONS: [string, string][] = [
  ['barbell', 'Barbell & rack'], ['machines', 'Machines'], ['cables', 'Cables'], ['dumbbells', 'Dumbbells'],
  ['bench', 'Bench'], ['pullup_bar', 'Pull-up bar'], ['bands', 'Resistance bands'], ['cardio', 'Cardio machine'],
]

/** Coarse level used to pick a built-in plan. */
export const equipmentLevel = (list: string[]): Equipment =>
  list.some((e) => ['barbell', 'machines', 'cables'].includes(e)) ? 'gym' : list.includes('dumbbells') ? 'dumbbells' : 'bodyweight'

export const DAY_SPREAD = [[], [0], [0, 3], [0, 2, 4], [0, 1, 3, 4], [0, 1, 2, 3, 4], [0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5, 6]]

export const DEFAULT_PROFILE: Profile = {
  name: '', age: 28, sex: 'unspecified', heightCm: 170, weightKg: 70, goal: 'build', experience: 'beginner',
  diet: 'any', equipment: 'gym', daysPerWeek: 4, unit: 'kg', restSeconds: 60, sound: true,
  trainingDays: DAY_SPREAD[4], sessionMinutes: 45, location: 'gym',
  availableEquipment: ['barbell', 'machines', 'cables', 'dumbbells', 'bench'], limitations: '', intensity: 'moderate',
}

/** Fills fields added after a profile was first saved, without touching existing values. */
export function withProfileDefaults(p: Partial<Profile>): Profile {
  const level = p.equipment ?? 'gym'
  return {
    ...DEFAULT_PROFILE,
    trainingDays: DAY_SPREAD[p.daysPerWeek ?? 4] ?? DAY_SPREAD[4],
    location: level === 'gym' ? 'gym' : 'home',
    availableEquipment: level === 'gym' ? DEFAULT_PROFILE.availableEquipment : level === 'dumbbells' ? ['dumbbells'] : [],
    ...p,
  }
}
