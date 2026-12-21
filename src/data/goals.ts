/**
 * The goals people choose, kept separate from training disciplines (gym, home, tubes, calisthenics).
 * The planning engine still works from one of its original goals, so every choice maps onto one:
 * older profiles with only `goal` keep working, and nothing stored needs migrating.
 */
import type { Goal, Profile } from '../types'

export const GOAL_CHOICES = ['fat_loss', 'muscle', 'recomp', 'strength', 'endurance', 'mobility', 'general', 'skills'] as const
export type GoalChoice = (typeof GOAL_CHOICES)[number]

export const GOAL_INFO: Record<GoalChoice, { label: string; hint: string; engine: Goal }> = {
  fat_loss: { label: 'Fat loss', hint: 'Lean out while keeping strength', engine: 'lose' },
  muscle: { label: 'Muscle gain', hint: 'Add size and strength', engine: 'build' },
  recomp: { label: 'Recomposition', hint: 'Build muscle, eat near maintenance', engine: 'build' },
  strength: { label: 'Strength', hint: 'Lift heavier over time', engine: 'strength' },
  endurance: { label: 'Endurance', hint: 'Improve stamina', engine: 'endurance' },
  mobility: { label: 'Mobility', hint: 'Move more freely', engine: 'mobility' },
  general: { label: 'General fitness', hint: 'Feel fit and stay consistent', engine: 'maintain' },
  skills: { label: 'Calisthenics skills', hint: 'Bodyweight skills and progressions', engine: 'bodyweight' },
}

/** The choice an older profile (goal only) corresponds to. */
const FROM_ENGINE: Record<Goal, GoalChoice> = {
  lose: 'fat_loss', build: 'muscle', strength: 'strength', endurance: 'endurance', mobility: 'mobility', maintain: 'general', bodyweight: 'skills',
}

export const primaryGoal = (p: Pick<Profile, 'goal' | 'goals'>): GoalChoice =>
  p.goals && GOAL_CHOICES.includes(p.goals.primary) && GOAL_INFO[p.goals.primary].engine === p.goal ? p.goals.primary : FROM_ENGINE[p.goal] ?? 'general'

export const secondaryGoals = (p: Pick<Profile, 'goal' | 'goals'>): GoalChoice[] => {
  const primary = primaryGoal(p)
  return (p.goals?.secondary ?? []).filter((g) => GOAL_CHOICES.includes(g) && g !== primary).slice(0, 2)
}

/** The profile change for choosing a primary goal: the engine goal follows it. */
export function choosePrimary(p: Pick<Profile, 'goal' | 'goals'>, primary: GoalChoice): Pick<Profile, 'goal' | 'goals'> {
  return { goal: GOAL_INFO[primary].engine, goals: { primary, secondary: secondaryGoals(p).filter((g) => g !== primary) } }
}

/** Up to two secondary goals; choosing a third replaces the oldest. */
export function toggleSecondary(p: Pick<Profile, 'goal' | 'goals'>, g: GoalChoice): Pick<Profile, 'goals'> {
  const primary = primaryGoal(p)
  const list = secondaryGoals(p)
  if (g === primary) return { goals: { primary, secondary: list } }
  const secondary = list.includes(g) ? list.filter((x) => x !== g) : [...list, g].slice(-2)
  return { goals: { primary, secondary } }
}
