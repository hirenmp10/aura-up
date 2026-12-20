/** Daily nutrition estimates. General wellness guidance, not a prescription. */
import type { Profile } from '../types'
import type { Activity, NutritionPrefs } from './types'

export const SOURCES = [
  { id: 'mifflin', text: 'Resting energy, adults: Mifflin MD, St Jeor ST et al., Am J Clin Nutr 1990;51:241–247.' },
  { id: 'schofield', text: 'Resting energy, ages 10–18: Schofield WN, Hum Nutr Clin Nutr 1985;39C Suppl 1:5–41 (used by FAO/WHO/UNU).' },
  { id: 'fao', text: 'Activity multipliers: FAO/WHO/UNU, Human Energy Requirements, 2004.' },
  { id: 'icmr', text: 'Protein and fat ranges: ICMR-NIN, Nutrient Requirements for Indians, 2020.' },
  { id: 'issn', text: 'Protein when training: Jäger R et al., J Int Soc Sports Nutr 2017;14:20.' },
  { id: 'fibre', text: 'Fibre of about 14 g per 1000 kcal: Dietary Guidelines for Americans 2020–2025.' },
]

export const ACTIVITY_LABELS: Record<Activity, string> = {
  sedentary: 'Mostly sitting', light: 'Lightly active', moderate: 'Moderately active', active: 'Very active',
}
const PAL: Record<Activity, number> = { sedentary: 1.4, light: 1.55, moderate: 1.7, active: 1.85 }

export interface Estimate {
  kcal: number
  protein: number
  carbs: number
  fat: number
  fibre: number
  waterMl: number
  /** false when calorie numbers could be harmful to focus on */
  showCalories: boolean
  assumptions: string[]
  warnings: string[]
}

export function estimateNutrition(profile: Profile, prefs: NutritionPrefs): Estimate {
  const assumptions: string[] = []
  const warnings: string[] = []
  const valid = (v: number, lo: number, hi: number, fallback: number, label: string) => {
    if (Number.isFinite(v) && v >= lo && v <= hi) return v
    warnings.push(`Your ${label} looks missing or invalid, so a typical value is assumed.`)
    return fallback
  }
  const age = valid(profile.age, 10, 120, 30, 'age')
  const weight = valid(profile.weightKg, 25, 300, 65, 'weight')
  const height = valid(profile.heightCm, 100, 250, 165, 'height')
  const minor = age < 18
  const activity = prefs.activity in PAL ? prefs.activity : 'sedentary'

  let resting: number
  if (minor) {
    const male = 17.686 * weight + 658.2
    const female = 13.384 * weight + 692.6
    resting = profile.sex === 'male' ? male : profile.sex === 'female' ? female : (male + female) / 2
    assumptions.push('Under 18: Schofield equation, maintenance energy only. No weight-loss or weight-gain adjustment.')
  } else {
    resting = 10 * weight + 6.25 * height - 5 * age + (profile.sex === 'male' ? 5 : profile.sex === 'female' ? -161 : -78)
    assumptions.push('Mifflin–St Jeor equation. Individual needs commonly differ by 10% or more.')
  }
  if (profile.sex === 'unspecified') assumptions.push('Sex not given, so an average of the two equations is used.')
  const maintenance = resting * PAL[activity]
  assumptions.push(`${ACTIVITY_LABELS[activity]} (×${PAL[activity]}).`)

  const protectedGroup = minor || prefs.conditions.length > 0
  const bmi = weight / (height / 100) ** 2
  let adjust = 0
  if (!protectedGroup) {
    if (profile.goal === 'lose') {
      if (bmi < 18.5) warnings.push('Your weight is already low for your height, so no calorie reduction is applied.')
      else {
        adjust = -Math.min(400, maintenance * 0.15)
        assumptions.push('Gentle reduction of up to 15% (at most 400 kcal) for fat loss.')
      }
    } else if (profile.goals?.primary === 'recomp' && profile.goal === 'build') {
      assumptions.push('Recomposition: eating near maintenance, with enough protein to build muscle.')
    } else if (profile.goal === 'build' || profile.goal === 'strength') {
      adjust = 200
      assumptions.push('About 200 kcal extra to support muscle gain.')
    }
  }
  // Never below resting energy or 1200 kcal (1800 for under-18s).
  const kcal = Math.round(Math.max(maintenance + adjust, resting, minor ? 1800 : 1200) / 10) * 10

  const training = ['build', 'strength', 'lose'].includes(profile.goal) ? 1.6 : profile.goal === 'endurance' ? 1.4 : 1.1
  const perKg = protectedGroup ? 1 : training
  // Above BMI 30, protein is based on the weight at BMI 25 to avoid overstating it.
  const proteinWeight = bmi > 30 ? 25 * (height / 100) ** 2 : weight
  const protein = Math.round(proteinWeight * perKg)
  const fat = Math.round((kcal * 0.25) / 9)
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4))
  assumptions.push(`Protein ${perKg} g per kg; fat 25% of energy; carbohydrate makes up the rest.`)

  if (prefs.conditions.includes('pregnancy')) warnings.push('Pregnancy and breastfeeding change nutrition needs. These figures don’t account for that: please follow your doctor or dietitian.')
  if (prefs.conditions.includes('medical')) warnings.push('With a medical condition (such as diabetes or kidney disease), these general figures may not be safe. Check with your doctor or dietitian first.')
  if (prefs.conditions.includes('eating_disorder')) warnings.push('Calorie targets are hidden. Please plan food with a qualified professional; if you are struggling now, reach out to a doctor or someone you trust.')
  if (minor) warnings.push('Growing bodies need enough food. Talk to a parent and a doctor before changing your diet.')

  return {
    kcal, protein, carbs, fat, fibre: Math.round((kcal / 1000) * 14),
    waterMl: Math.round((Math.min(weight, 120) * 35) / 250) * 250,
    showCalories: !prefs.conditions.includes('eating_disorder'),
    assumptions, warnings,
  }
}
