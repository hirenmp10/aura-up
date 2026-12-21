import { achievements } from '../../data/achievements'
import { equipmentLevel, withProfileDefaults } from '../../data/profileDefaults'
import { streakTarget } from '../../engine/gamify'
import { personalRecords } from '../../engine/analytics'
import type { Adjustment, WeekPlan } from '../../engine/types'
import { DEFAULT_NUTRITION, type CustomFood, type DayMenu, type NutritionPrefs, type ShoppingState } from '../../nutrition/types'
import { DEFAULT_COACH, type ChatMessage, type MemoryItem, type ProposalRecord } from '../../store/coach'
import type { WeeklyReport } from '../../engine/report'
import type { Data } from '../../store/useStore'
import type { PracticeNote, Profile, WorkoutLog } from '../../types'
import type { CoachTone } from '../../store/coach'

export type Row = Record<string, unknown>

/**
 * Synced tables in dependency order (parents first). `keys` identify a row
 * within one user; `columns` are the only fields the app reads and writes.
 */
export const TABLES = [
  { name: 'profiles', keys: [], columns: ['display_name', 'age', 'sex', 'height_cm', 'current_weight_kg', 'weight_unit', 'rest_seconds', 'sound_enabled'] },
  { name: 'fitness_goals', keys: [], columns: ['primary_goal', 'target_weight_kg', 'daily_kcal', 'protein_g', 'carbs_g', 'fat_g', 'water_ml', 'active_minutes'] },
  { name: 'training_preferences', keys: [], columns: ['experience', 'training_days', 'days_per_week', 'session_minutes', 'location', 'intensity', 'diet', 'equipment_level', 'physical_limitations', 'active_plan_key', 'favorite_exercises', 'avoided_exercises', 'avoid_areas', 'ok_areas', 'no_impact', 'medical_condition'] },
  { name: 'equipment_availability', keys: ['equipment_key'], columns: ['equipment_key'] },
  { name: 'weight_history', keys: ['recorded_on'], columns: ['recorded_on', 'weight_kg'] },
  { name: 'nutrition_logs', keys: ['client_id'], columns: ['client_id', 'logged_on', 'meal', 'name', 'serving', 'quantity', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'fibre_g', 'food_key'] },
  { name: 'nutrition_settings', keys: [], columns: ['content'] },
  { name: 'meal_plans', keys: ['client_id'], columns: ['client_id', 'content'] },
  { name: 'custom_foods', keys: ['client_id'], columns: ['client_id', 'content'] },
  { name: 'hydration_logs', keys: ['client_id'], columns: ['client_id', 'logged_on', 'amount_ml'] },
  { name: 'workout_sessions', keys: ['client_id'], columns: ['client_id', 'performed_on', 'name', 'plan_key', 'duration_min'] },
  { name: 'exercise_sets', keys: ['client_id'], columns: ['client_id', 'session_client_id', 'exercise_key', 'exercise_order', 'set_number', 'weight_kg', 'reps', 'linked'] },
  { name: 'user_feedback', keys: ['client_id'], columns: ['client_id', 'session_client_id', 'difficulty', 'energy', 'fatigue', 'satisfaction', 'has_discomfort', 'discomfort_notes'] },
  { name: 'recovery_logs', keys: ['logged_on'], columns: ['logged_on', 'sleep_minutes', 'sleep_quality', 'energy', 'soreness', 'stress', 'motivation', 'pain_areas', 'red_flag'] },
  { name: 'workout_plans', keys: ['client_id'], columns: ['client_id', 'name', 'week_start', 'content'] },
  { name: 'training_adjustments', keys: ['client_id'], columns: ['client_id', 'suggested_on', 'status', 'content'] },
  { name: 'coaching_preferences', keys: [], columns: ['personalise', 'memory'] },
  { name: 'coach_conversations', keys: ['client_id'], columns: ['client_id', 'title', 'started_on'] },
  { name: 'coach_messages', keys: ['client_id'], columns: ['client_id', 'conversation_client_id', 'sent_on', 'content'] },
  { name: 'coach_recommendations', keys: ['client_id'], columns: ['client_id', 'decided_on', 'content'] },
  { name: 'weekly_reports', keys: ['week_start'], columns: ['week_start', 'content'] },
  { name: 'user_records', keys: ['client_id'], columns: ['client_id', 'kind', 'content'] },
  // The three below are derived from the records above; they are written for reporting and never read back.
  { name: 'personal_records', keys: ['exercise_key', 'record_type'], columns: ['exercise_key', 'record_type', 'value', 'achieved_on'] },
  { name: 'achievements', keys: ['achievement_key'], columns: ['achievement_key'] },
  { name: 'daily_activity_summaries', keys: ['summary_date'], columns: ['summary_date', 'active_minutes', 'workouts_completed', 'kcal_consumed', 'water_ml'] },
] as const

export const DERIVED = ['personal_records', 'achievements', 'daily_activity_summaries']

/**
 * Columns added after rows were already synced. An empty one is left out when comparing rows,
 * so older records don't look changed, and sent as null when writing.
 */
export const OPTIONAL: Partial<Record<(typeof TABLES)[number]['name'], readonly string[]>> = { exercise_sets: ['linked'] }

export type TableName = (typeof TABLES)[number]['name']
export type Tables = Record<TableName, Row[]>

const r2 = (n: number) => Math.round(n * 100) / 100
const int = Math.round

/** App lists stored one record per row in `user_records`. */
const kindOf = <K extends 'templates' | 'customExercises' | 'scheduled' | 'measurements' | 'measureGoals' | 'soreness' | 'challenges'>(
  kind: string, list: K, id: (x: Data[K][number]) => string,
) => ({ kind, list, id: id as (x: never) => string })

const RECORD_KINDS = [
  kindOf('template', 'templates', (x) => x.id),
  kindOf('exercise', 'customExercises', (x) => x.id),
  kindOf('scheduled', 'scheduled', (x) => x.id),
  kindOf('measurement', 'measurements', (x) => x.date),
  kindOf('measure_goal', 'measureGoals', (x) => x.part),
  kindOf('soreness', 'soreness', (x) => `${x.date}:${x.muscle}`),
  kindOf('challenge', 'challenges', (x) => x.weekStart),
]

/** Kinds this version reads. Rows of any other kind come from a newer app and are kept as they are. */
const KNOWN_KINDS = new Set([...RECORD_KINDS.map((k) => k.kind), 'preference', 'workout_extra'])

/** Settings that were once kept on one device, one row each so two devices rarely conflict. */
function preferenceRows(d: Data): Row[] {
  const p = d.profile
  const prefs: [string, unknown][] = [
    ['goals', p?.goals],
    ['training', p?.training],
    ['tone', d.coach.tone && { tone: d.coach.tone }],
    ['celebrated', d.celebrated.length ? { ids: [...d.celebrated].sort() } : undefined],
  ]
  return prefs.filter(([, v]) => v != null).map(([name, content]) => ({ client_id: `preference:${name}`, kind: 'preference', content }))
}

/** A workout's own notes, skipped exercises and per-exercise feedback. */
type WorkoutExtra = { workoutId: string; notes?: Record<string, string>; skippedIds?: string[]; practice?: Record<string, PracticeNote> }
const filled = (x?: object) => !!x && Object.keys(x).length > 0

function workoutExtraRows(d: Data): Row[] {
  return d.workouts.filter((w) => !w.demo && (filled(w.notes) || filled(w.skippedIds) || filled(w.practice))).map((w) => ({
    client_id: `workout_extra:${w.id}`, kind: 'workout_extra',
    content: {
      workoutId: w.id,
      ...(filled(w.notes) && { notes: w.notes }),
      ...(filled(w.skippedIds) && { skippedIds: w.skippedIds }),
      ...(filled(w.practice) && { practice: w.practice }),
    } satisfies WorkoutExtra,
  }))
}

/** App state → database rows. Demo records are never included. */
export function toRows(d: Data): Tables {
  const t = Object.fromEntries(TABLES.map((x) => [x.name, [] as Row[]])) as Tables
  const p = d.profile
  if (!p) return t

  t.profiles = [{
    display_name: p.name, age: int(p.age), sex: p.sex, height_cm: Math.round(p.heightCm * 10) / 10,
    current_weight_kg: r2(p.weightKg), weight_unit: p.unit, rest_seconds: int(p.restSeconds), sound_enabled: p.sound,
  }]
  t.fitness_goals = [{
    primary_goal: p.goal, target_weight_kg: p.targetWeightKg ? r2(p.targetWeightKg) : null,
    daily_kcal: int(d.targets.kcal), protein_g: int(d.targets.protein), carbs_g: int(d.targets.carbs),
    fat_g: int(d.targets.fat), water_ml: int(d.targets.waterMl), active_minutes: int(d.targets.activeMin),
  }]
  t.training_preferences = [{
    experience: p.experience, training_days: [...p.trainingDays].sort(), days_per_week: int(p.daysPerWeek),
    session_minutes: int(p.sessionMinutes), location: p.location, intensity: p.intensity, diet: p.diet,
    equipment_level: p.equipment, physical_limitations: p.limitations, active_plan_key: d.activePlanId,
    favorite_exercises: [...d.exercisePrefs.favorites].sort(), avoided_exercises: [...d.exercisePrefs.avoided].sort(),
    avoid_areas: p.avoidAreas ?? null, ok_areas: p.okAreas ?? null, no_impact: p.noImpact ?? null, medical_condition: p.medicalCondition ?? null,
  }]
  const settings = { prefs: d.nutritionPrefs, favorites: d.favoriteFoods, prices: d.prices, shopping: d.shopping }
  const untouched = { prefs: DEFAULT_NUTRITION, favorites: [], prices: {}, shopping: { checked: [], extra: [] } }
  t.nutrition_settings = JSON.stringify(settings) === JSON.stringify(untouched) ? [] : [{ content: settings }]
  t.meal_plans = d.menus.map((m) => ({ client_id: m.date, content: m }))
  t.custom_foods = d.customFoods.map((f) => ({ client_id: f.id, content: f }))
  t.recovery_logs = d.checkIns.map((c) => ({
    logged_on: c.date, sleep_minutes: int(c.sleepHours * 60), sleep_quality: c.sleepQuality, energy: c.energy,
    soreness: c.soreness, stress: c.stress, motivation: c.motivation, pain_areas: [...c.painAreas].sort(), red_flag: c.redFlag,
  }))
  t.workout_plans = d.weekPlans.map((w) => ({
    client_id: w.weekStart, name: `Week of ${w.weekStart}`, week_start: w.weekStart, content: { signature: w.signature, days: w.days },
  }))
  t.training_adjustments = d.adjustments.map((a) => ({ client_id: a.id, suggested_on: a.date, status: a.status, content: a }))
  const coach = d.coach
  t.coaching_preferences = coach.personalise && !coach.memory.length ? [] : [{ personalise: coach.personalise, memory: coach.memory }]
  t.coach_conversations = coach.conversations.map((c) => ({ client_id: c.id, title: c.title, started_on: c.startedOn }))
  // Action buttons stay on the device: they are only valid on the day they were offered.
  t.coach_messages = coach.conversations.flatMap((c) =>
    c.messages.map(({ actions: _, ...m }) => ({ client_id: m.id, conversation_client_id: c.id, sent_on: m.date, content: m })))
  t.coach_recommendations = coach.history.map((h) => ({ client_id: h.id, decided_on: h.date, content: h }))
  t.weekly_reports = coach.reports.map((r) => ({ week_start: r.weekStart, content: r }))
  t.user_records = [
    ...RECORD_KINDS.flatMap(({ kind, list, id }) =>
      (d[list] as object[]).map((content) => ({ client_id: `${kind}:${id(content as never)}`, kind, content }))),
    ...preferenceRows(d),
    ...workoutExtraRows(d),
    // Written by a newer version of the app: sent back unchanged so this version never deletes them.
    ...(d.syncExtras ?? []).filter((r) => !KNOWN_KINDS.has(String(r.kind))),
  ]
  addDerived(t, d)
  t.equipment_availability = p.availableEquipment.map((equipment_key) => ({ equipment_key }))
  t.weight_history = d.weights.filter((w) => !w.demo).map((w) => ({ recorded_on: w.date, weight_kg: r2(w.kg) }))
  t.nutrition_logs = d.food.filter((f) => !f.demo).map((f) => ({
    client_id: f.id, logged_on: f.date, meal: f.meal, name: f.name, serving: f.serving, quantity: r2(f.qty),
    kcal: r2(f.kcal), protein_g: r2(f.protein), carbs_g: r2(f.carbs), fat_g: r2(f.fat),
    fibre_g: f.fibre === undefined ? null : r2(f.fibre), food_key: f.foodKey ?? null,
  }))
  t.hydration_logs = d.water.filter((w) => !w.demo).map((w) => ({ client_id: w.id, logged_on: w.date, amount_ml: int(w.ml) }))

  for (const w of d.workouts.filter((x) => !x.demo)) {
    t.workout_sessions.push({ client_id: w.id, performed_on: w.date, name: w.name, plan_key: w.planId ?? null, duration_min: int(w.durationMin) })
    w.exercises.forEach((e, i) =>
      e.sets.forEach((s, j) =>
        t.exercise_sets.push({
          client_id: `${w.id}:${i}:${j}`, session_client_id: w.id, exercise_key: e.exerciseId,
          exercise_order: i, set_number: j, weight_kg: r2(s.weight), reps: int(s.reps), ...(e.linked && { linked: true }),
        }),
      ),
    )
    const f = w.feedback
    if (f) {
      t.user_feedback.push({
        client_id: w.id, session_client_id: w.id, difficulty: f.difficulty, energy: f.energy, fatigue: f.fatigue,
        satisfaction: f.satisfaction, has_discomfort: f.discomfort, discomfort_notes: f.discomfortNotes,
      })
    }
  }
  return t
}

function addDerived(t: Tables, d: Data) {
  const real = <T extends { demo?: boolean }>(list: T[]) => list.filter((x) => !x.demo)
  const workouts = real(d.workouts)
  const food = real(d.food)
  const water = real(d.water)
  t.personal_records = personalRecords(workouts).map((r) => ({ exercise_key: r.exerciseId, record_type: r.type, value: r2(r.value), achieved_on: r.date }))
  t.achievements = achievements({ workouts, food, water, weights: real(d.weights), targets: d.targets, targetDays: streakTarget(d) })
    .filter((a) => a.unlocked)
    .map((a) => ({ achievement_key: a.id }))
  const dates = [...new Set([...workouts, ...food, ...water].map((x) => x.date))].sort()
  t.daily_activity_summaries = dates.map((date) => {
    const today = workouts.filter((w) => w.date === date)
    return {
      summary_date: date,
      active_minutes: int(today.reduce((a, w) => a + w.durationMin, 0)),
      workouts_completed: today.length,
      kcal_consumed: r2(food.filter((f) => f.date === date).reduce((a, f) => a + f.kcal, 0)),
      water_ml: int(water.filter((w) => w.date === date).reduce((a, w) => a + w.ml, 0)),
    }
  })
}

/** Database rows → app state. Local-only things (demo records, active workout) are carried over. */
export function fromRows(t: Tables, local: Data): Data {
  const str = (v: unknown) => String(v)
  const num = (v: unknown) => Number(v)
  const sortBy = <T,>(list: T[], key: (x: T) => string) => list.sort((a, b) => key(a).localeCompare(key(b)))
  const demo = <T extends { demo?: boolean }>(list: T[]) => list.filter((x) => x.demo)

  const p = t.profiles[0]
  const g = t.fitness_goals[0]
  const pref = t.training_preferences[0]
  if (!p) return local

  const userRecords = t.user_records ?? []
  // These rows are the record of truth: a missing row means the setting was cleared on another device.
  const preference = (name: string) => userRecords.find((r) => r.kind === 'preference' && r.client_id === `preference:${name}`)?.content as Row | undefined
  const tone = preference('tone')?.tone as CoachTone | undefined
  const celebrated = (preference('celebrated')?.ids as string[] | undefined) ?? []
  const extras = new Map(userRecords.filter((r) => r.kind === 'workout_extra').map((r) => {
    const c = r.content as WorkoutExtra
    return [c.workoutId, c] as const
  }))

  const equipment = t.equipment_availability.map((r) => str(r.equipment_key))
  const { goals: _goals, training: _training, ...localProfile } = local.profile ?? ({} as Profile)
  const goals = preference('goals') as Profile['goals'] | undefined
  const training = preference('training') as Profile['training'] | undefined
  const profile = withProfileDefaults({
    ...localProfile,
    ...(goals && { goals }),
    ...(training && { training }),
    name: str(p.display_name), age: num(p.age), sex: p.sex as never, heightCm: num(p.height_cm),
    weightKg: num(p.current_weight_kg), unit: p.weight_unit as never, restSeconds: num(p.rest_seconds), sound: Boolean(p.sound_enabled),
    ...(g && { goal: g.primary_goal as never, targetWeightKg: g.target_weight_kg == null ? undefined : num(g.target_weight_kg) }),
    ...(pref && {
      experience: pref.experience as never, trainingDays: (pref.training_days as number[]).map(Number),
      daysPerWeek: num(pref.days_per_week), sessionMinutes: num(pref.session_minutes), location: pref.location as never,
      intensity: pref.intensity as never, diet: pref.diet as never, equipment: (pref.equipment_level as never) ?? equipmentLevel(equipment),
      limitations: str(pref.physical_limitations),
      avoidAreas: (pref.avoid_areas as string[] | null) ?? undefined, okAreas: (pref.ok_areas as string[] | null) ?? undefined,
      noImpact: (pref.no_impact as boolean | null) ?? undefined, medicalCondition: (pref.medical_condition as boolean | null) ?? undefined,
    }),
    availableEquipment: equipment,
  })

  const workouts: WorkoutLog[] = t.workout_sessions.map((s) => {
    const id = str(s.client_id)
    const sets = t.exercise_sets
      .filter((x) => x.session_client_id === id)
      .sort((a, b) => num(a.exercise_order) - num(b.exercise_order) || num(a.set_number) - num(b.set_number))
    const exercises: WorkoutLog['exercises'] = []
    let order = -1
    for (const x of sets) {
      if (num(x.exercise_order) !== order) {
        order = num(x.exercise_order)
        exercises.push({ exerciseId: str(x.exercise_key), sets: [], ...(x.linked ? { linked: true } : {}) })
      }
      exercises[exercises.length - 1].sets.push({ weight: num(x.weight_kg), reps: num(x.reps), done: true })
    }
    const extra = extras.get(id)
    const f = t.user_feedback.find((x) => x.session_client_id === id)
    return {
      ...(extra?.practice && { practice: extra.practice }),
      ...(extra?.skippedIds && { skippedIds: extra.skippedIds }),
      ...(extra?.notes && { notes: extra.notes }),
      id, date: str(s.performed_on), name: str(s.name), durationMin: num(s.duration_min), exercises,
      ...(s.plan_key ? { planId: str(s.plan_key) } : {}),
      ...(f && {
        feedback: {
          difficulty: num(f.difficulty), energy: num(f.energy), fatigue: num(f.fatigue), satisfaction: num(f.satisfaction),
          discomfort: Boolean(f.has_discomfort), discomfortNotes: str(f.discomfort_notes),
        },
      }),
    }
  })

  const weights = t.weight_history.map((r) => ({ date: str(r.recorded_on), kg: num(r.weight_kg) }))
  const realDates = new Set(weights.map((w) => w.date))

  const settings = t.nutrition_settings[0]?.content as
    | { prefs: NutritionPrefs; favorites: string[]; prices: Record<string, number>; shopping: ShoppingState }
    | undefined

  const prefs = t.coaching_preferences[0]
  const localActions = new Map(local.coach.conversations.flatMap((c) => c.messages.map((m) => [m.id, m.actions] as const)))
  const conversations = sortBy(t.coach_conversations.map((r) => ({
    id: str(r.client_id), title: str(r.title), startedOn: str(r.started_on),
    messages: sortBy(t.coach_messages.filter((m) => m.conversation_client_id === r.client_id).map((m) => {
      const message = m.content as ChatMessage
      const actions = localActions.get(message.id)
      return actions ? { ...message, actions } : message
    }), (m) => m.date + m.id),
  })), (c) => c.startedOn + c.id)

  const records = Object.fromEntries(RECORD_KINDS.map(({ kind, list, id }) => [
    list,
    sortBy(userRecords.filter((r) => r.kind === kind).map((r) => r.content as never), (x) => id(x)),
  ])) as unknown as Pick<Data, 'templates' | 'customExercises' | 'scheduled' | 'measurements' | 'measureGoals' | 'soreness' | 'challenges'>
  records.scheduled.sort((a, b) => a.date.localeCompare(b.date))

  return {
    ...local,
    ...records,
    profile,
    celebrated,
    syncExtras: sortBy(userRecords.filter((r) => !KNOWN_KINDS.has(String(r.kind))), (r) => str(r.client_id)),
    coach: {
      ...local.coach,
      tone,
      personalise: prefs ? Boolean(prefs.personalise) : DEFAULT_COACH.personalise,
      memory: (prefs?.memory as MemoryItem[] | undefined) ?? [],
      conversations,
      history: sortBy(t.coach_recommendations.map((r) => r.content as ProposalRecord), (h) => h.date + h.id),
      reports: sortBy(t.weekly_reports.map((r) => r.content as WeeklyReport), (r) => r.weekStart),
    },
    nutritionPrefs: { ...DEFAULT_NUTRITION, ...settings?.prefs },
    favoriteFoods: settings?.favorites ?? [],
    prices: settings?.prices ?? {},
    shopping: settings?.shopping ?? { checked: [], extra: [] },
    menus: sortBy(t.meal_plans.map((r) => r.content as DayMenu), (m) => m.date),
    customFoods: sortBy(t.custom_foods.map((r) => r.content as CustomFood), (f) => f.id),
    targets: g
      ? { kcal: num(g.daily_kcal), protein: num(g.protein_g), carbs: num(g.carbs_g), fat: num(g.fat_g), waterMl: num(g.water_ml), activeMin: num(g.active_minutes) }
      : local.targets,
    activePlanId: pref ? str(pref.active_plan_key) : local.activePlanId,
    exercisePrefs: pref
      ? { favorites: (pref.favorite_exercises as string[] | null) ?? [], avoided: (pref.avoided_exercises as string[] | null) ?? [] }
      : local.exercisePrefs,
    checkIns: sortBy(t.recovery_logs.map((r) => ({
      date: str(r.logged_on), sleepHours: num(r.sleep_minutes) / 60, sleepQuality: num(r.sleep_quality), energy: num(r.energy),
      soreness: num(r.soreness), stress: num(r.stress), motivation: num(r.motivation),
      painAreas: ((r.pain_areas as string[] | null) ?? []) as never, redFlag: Boolean(r.red_flag),
    })), (c) => c.date),
    weekPlans: sortBy(t.workout_plans.map((r) => ({ weekStart: str(r.week_start), ...(r.content as Pick<WeekPlan, 'signature' | 'days'>) })), (w) => w.weekStart),
    adjustments: sortBy(t.training_adjustments.map((r) => r.content as Adjustment), (a) => a.date + a.id),
    weights: sortBy([...weights, ...demo(local.weights).filter((w) => !realDates.has(w.date))], (w) => w.date),
    food: [
      ...demo(local.food),
      ...sortBy(t.nutrition_logs.map((r) => ({
        id: str(r.client_id), date: str(r.logged_on), meal: r.meal as never, name: str(r.name), serving: str(r.serving),
        qty: num(r.quantity), kcal: num(r.kcal), protein: num(r.protein_g), carbs: num(r.carbs_g), fat: num(r.fat_g),
        ...(r.fibre_g != null && { fibre: num(r.fibre_g) }), ...(r.food_key ? { foodKey: str(r.food_key) } : {}),
      })), (x) => x.id),
    ],
    water: [...demo(local.water), ...sortBy(t.hydration_logs.map((r) => ({ id: str(r.client_id), date: str(r.logged_on), ml: num(r.amount_ml) })), (x) => x.id)],
    workouts: sortBy([...demo(local.workouts), ...workouts], (w) => w.date + w.id),
  }
}
