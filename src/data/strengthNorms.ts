/**
 * Median (50th centile) grip strength by age and sex, in kg: Table 2 of Dodds RM et al. (2014), "Grip strength
 * across the life course: normative data from twelve British studies", PLOS ONE 9(12): e113637,
 * https://doi.org/10.1371/journal.pone.0113637 — 60,803 observations from 49,964 people aged 4 to 90.
 * Copied exactly from the published table. Grip strength is the standard population marker of overall muscle
 * strength; the app uses only its shape with age (each age relative to the peak), never the kilograms themselves.
 */
export const GRIP_P50: Record<'male' | 'female', [age: number, kg: number][]> = {
  male: [[20, 40], [25, 48], [30, 51], [35, 51], [40, 50], [45, 49], [50, 48], [55, 47], [60, 45], [65, 43], [70, 39], [75, 35], [80, 32], [85, 29], [90, 25]],
  female: [[20, 28], [25, 30], [30, 31], [35, 31], [40, 31], [45, 30], [50, 29], [55, 28], [60, 27], [65, 25], [70, 24], [75, 21], [80, 19], [85, 17], [90, 14]],
}

export const GRIP_SOURCE = 'Dodds et al. 2014, PLOS ONE: grip strength of 49,964 people'
