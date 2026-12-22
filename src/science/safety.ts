import type { Profile } from '../types'
import { readLimitations } from '../engine/limitations'
export function needsReview(p: Profile, conditions: readonly string[]) {
  return (
    !Number.isFinite(p.age) ||
    p.age < 18 ||
    p.age > 78 ||
    conditions.length > 0 ||
    (p.medicalCondition ?? readLimitations(p.limitations || '').medical)
  )
}
export const reviewMessage =
  'Personalized recommendations are paused. Review your training and nutrition with a qualified professional. You can still record activity and meals.'
