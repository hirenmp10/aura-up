import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type {
  ChallengePick, CustomExercise, FoodEntry, MeasureGoal, Measurement, Profile, ScheduledWorkout, Session, SetLog, Soreness, Targets,
  WaterEntry, WeightEntry, WorkoutFeedback, WorkoutLog, WorkoutTemplate,
} from '../types'
import { makeDemoData } from '../data/demo'
import { withProfileDefaults } from '../data/profileDefaults'
import { planById } from '../data/plans'
import { exerciseById, registerCustomExercises } from '../data/exercises'
import { keepGroups } from '../engine/workouts'
import { estimateTargets } from '../lib/calc'
import { todayKey } from '../lib/date'
import { STORAGE_KEY, storage } from '../services/storage'
import type { Adjustment, CheckIn, ExercisePrefs, PlannedSession, WeekPlan } from '../engine/types'
import * as training from './training'
import * as nutrition from './nutrition'
import { recordLiveSet, type ConfirmedSet, type LiveRecord } from './live'
import { DEFAULT_COACH, setConsent, type CoachData } from './coach'
import { completedLog } from './recovery'
import { DEFAULT_REMINDERS, type ReminderPrefs } from '../engine/reminders'
import { DEFAULT_NUTRITION, type CustomFood, type DayMenu, type NutritionPrefs, type ShoppingState, type Slot } from '../nutrition/types'

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

export interface Data {
  profile: Profile | null
  targets: Targets
  activePlanId: string
  food: FoodEntry[]
  water: WaterEntry[]
  weights: WeightEntry[]
  workouts: WorkoutLog[]
  session: Session | null
  rest: { endsAt: number; total: number } | null
  weekPlans: WeekPlan[]
  checkIns: CheckIn[]
  adjustments: Adjustment[]
  exercisePrefs: ExercisePrefs
  /** permission to send data to an external AI provider */
  aiConsent: boolean
  coach: CoachData
  /** kept on this device only */
  reminders: ReminderPrefs
  nutritionPrefs: NutritionPrefs
  menus: DayMenu[]
  customFoods: CustomFood[]
  favoriteFoods: string[]
  templates: WorkoutTemplate[]
  customExercises: CustomExercise[]
  scheduled: ScheduledWorkout[]
  measurements: Measurement[]
  measureGoals: MeasureGoal[]
  soreness: Soreness[]
  challenges: ChallengePick[]
  /** permission to keep progress photos on this device; never synced */
  photoConsent: boolean
  /** milestones already celebrated; synced so another device does not repeat them */
  celebrated: string[]
  /** account records written by a newer app version; kept untouched and sent back on sync */
  syncExtras: Record<string, unknown>[]
  /** user's ingredient prices, INR per kg */
  prices: Record<string, number>
  shopping: ShoppingState
}

interface Actions {
  setNutritionPrefs: (p: Partial<NutritionPrefs>) => void
  generateMenus: (date: string, days: 1 | 7, variant?: number) => void
  saveMenu: (menu: DayMenu) => void
  logMeal: (date: string, slot: Slot) => void
  editFood: (id: string, patch: { qty?: number; meal?: FoodEntry['meal'] }) => void
  copyMeal: (from: string, to: string, meal: FoodEntry['meal']) => void
  addCustomFood: (f: Omit<CustomFood, 'id'>) => string
  removeCustomFood: (id: string) => void
  toggleFavoriteFood: (id: string) => void
  setPrice: (ingredient: string, price: number | null) => void
  setShopping: (s: Partial<ShoppingState>) => void
  completeOnboarding: (p: Profile, withDemo: boolean) => void
  updateProfile: (p: Partial<Profile>) => void
  setTargets: (t: Targets) => void
  setActivePlan: (id: string) => void
  addFood: (f: Omit<FoodEntry, 'id'>) => void
  removeFood: (id: string) => void
  addWater: (date: string, ml: number) => void
  undoWater: (date: string) => void
  logWeight: (date: string, kg: number) => void
  removeWeight: (date: string) => void
  startPlanDay: (planId: string, dayIndex: number) => void
  startCustom: (exerciseId?: string) => void
  addExercise: (exerciseId: string) => void
  removeExercise: (index: number) => void
  addSet: (ex: number) => void
  removeSet: (ex: number, set: number) => void
  updateSet: (ex: number, set: number, patch: Partial<SetLog>) => void
  startRest: (seconds: number) => void
  adjustRest: (delta: number) => void
  stopRest: () => void
  finishWorkout: () => WorkoutLog | null
  discardWorkout: () => void
  removeWorkout: (id: string) => void
  saveFeedback: (workoutId: string, feedback: WorkoutFeedback) => void
  loadDemo: () => void
  clearDemo: () => void
  reset: () => void
  ensurePlan: () => void
  rebuildPlan: (discardEdits: boolean) => void
  setDaySession: (date: string, session: PlannedSession) => void
  reschedule: (from: string, to: string) => string | null
  startPlanned: (session: PlannedSession) => void
  saveCheckIn: (c: CheckIn) => void
  refreshAdjustments: () => void
  resolveAdjustment: (id: string, decision: 'accepted' | 'rejected', modified?: number) => void
  setExercisePref: (id: string, pref: 'favorite' | 'avoid' | null) => void
  setAiConsent: (v: boolean) => void
  /** Applies one of the pure transitions in store/coach or services/coachActions. */
  update: (change: (d: Data) => Partial<Data>) => void
  /** Saves one confirmed Live Trainer set and returns the workout it went into. */
  recordLiveSet: (live: LiveRecord, set: ConfirmedSet) => string | null
}

export const initial: Data = {
  profile: null,
  targets: { kcal: 2000, protein: 100, carbs: 250, fat: 60, waterMl: 2500, activeMin: 30 },
  activePlanId: 'foundation',
  food: [], water: [], weights: [], workouts: [],
  session: null, rest: null,
  weekPlans: [], checkIns: [], adjustments: [], exercisePrefs: { favorites: [], avoided: [] }, aiConsent: false, coach: DEFAULT_COACH, reminders: DEFAULT_REMINDERS,
  templates: [], customExercises: [], scheduled: [], measurements: [], measureGoals: [], soreness: [], challenges: [], photoConsent: false, celebrated: [], syncExtras: [],
  nutritionPrefs: DEFAULT_NUTRITION, menus: [], customFoods: [], favoriteFoods: [], prices: {}, shopping: { checked: [], extra: [] },
}

/** Brings previously saved data up to the current shape. Never drops records. */
export function upgradeData(saved: Partial<Data>): Data {
  const data = { ...initial, ...saved }
  return {
    ...data,
    nutritionPrefs: { ...DEFAULT_NUTRITION, ...data.nutritionPrefs },
    coach: { ...DEFAULT_COACH, ...data.coach },
    reminders: { ...DEFAULT_REMINDERS, ...data.reminders },
    profile: data.profile ? withProfileDefaults(data.profile) : null,
  }
}

/** Most recent logged weight for an exercise, used to prefill sets. */
const lastWeight = (workouts: WorkoutLog[], exerciseId: string) => {
  for (let i = workouts.length - 1; i >= 0; i--) {
    if (workouts[i].demo) continue
    const done = workouts[i].exercises.find((e) => e.exerciseId === exerciseId)?.sets.filter((s) => s.done)
    if (done?.length) return done[done.length - 1].weight
  }
  return 0
}

const newExercise = (workouts: WorkoutLog[], exerciseId: string, sets = 3, reps?: number) => {
  const measure = exerciseById(exerciseId).measure
  const r = reps ?? (measure === 'sec' ? 30 : measure === 'min' ? 15 : 10)
  const weight = lastWeight(workouts, exerciseId)
  return { exerciseId, sets: Array.from({ length: sets }, () => ({ weight, reps: r, done: false })) }
}

const byDate = <T extends { date: string }>(list: T[]) => [...list].sort((a, b) => a.date.localeCompare(b.date))

export const useStore = create<Data & Actions>()(
  persist(
    (set, get) => {
      const editSession = (fn: (s: Session) => Session) => set(({ session }) => (session ? { session: { ...fn(session), updatedAt: Date.now() } } : {}))
      const editSets = (ex: number, fn: (sets: SetLog[]) => SetLog[]) =>
        editSession((s) => ({ ...s, exercises: s.exercises.map((e, i) => (i === ex ? { ...e, sets: fn(e.sets) } : e)) }))

      return {
        ...initial,

        completeOnboarding: (profile, withDemo) => {
          const planId = profile.goal === 'endurance' ? 'engine'
            : profile.equipment === 'bodyweight' ? 'home'
            : profile.equipment === 'dumbbells' ? 'dumbbell'
            : profile.experience === 'beginner' ? 'foundation' : 'ppl'
          set({ ...initial, profile, targets: estimateTargets(profile), activePlanId: planId, weights: [{ date: todayKey(), kg: profile.weightKg }] })
          if (withDemo) get().loadDemo()
        },
        updateProfile: (patch) => set(({ profile }) => (profile ? { profile: { ...profile, ...patch } } : {})),
        setTargets: (targets) => set({ targets }),
        setActivePlan: (activePlanId) => set({ activePlanId }),

        addFood: (f) => set((s) => ({ food: [...s.food, { ...f, id: uid() }] })),
        removeFood: (id) => set((s) => nutrition.removeFoodEntry(s, id)),
        editFood: (id, patch) => set((s) => nutrition.editFoodEntry(s, id, patch)),
        copyMeal: (from, to, meal) => set((s) => nutrition.copyMeal(s, from, to, meal, uid)),
        setNutritionPrefs: (patch) => set((s) => ({ nutritionPrefs: { ...s.nutritionPrefs, ...patch } })),
        generateMenus: (date, days, variant) => set((s) => nutrition.generateMenus(s, date, days, variant)),
        saveMenu: (menu) => set((s) => nutrition.putMenus(s, [menu])),
        logMeal: (date, slot) => set((s) => nutrition.logMeal(s, date, slot, uid)),
        addCustomFood: (f) => {
          const id = `custom-${uid()}`
          set((s) => ({ customFoods: [...s.customFoods, { ...f, id }] }))
          return id
        },
        removeCustomFood: (id) =>
          set((s) => ({
            customFoods: s.customFoods.filter((f) => f.id !== id),
            favoriteFoods: s.favoriteFoods.filter((x) => x !== id),
            menus: s.menus.map((m) => ({ ...m, meals: m.meals.map((meal) => ({ ...meal, items: meal.items.filter((i) => i.foodId !== id) })) })),
          })),
        toggleFavoriteFood: (id) =>
          set((s) => ({ favoriteFoods: s.favoriteFoods.includes(id) ? s.favoriteFoods.filter((x) => x !== id) : [...s.favoriteFoods, id] })),
        setPrice: (ingredient, price) =>
          set((s) => {
            const { [ingredient]: _, ...rest } = s.prices
            return { prices: price === null ? rest : { ...rest, [ingredient]: Math.max(0, price) } }
          }),
        setShopping: (patch) => set((s) => ({ shopping: { ...s.shopping, ...patch } })),
        addWater: (date, ml) => set((s) => ({ water: [...s.water, { id: uid(), date, ml }] })),
        undoWater: (date) =>
          set((s) => {
            const last = [...s.water].reverse().find((w) => w.date === date)
            return { water: s.water.filter((w) => w !== last) }
          }),

        logWeight: (date, kg) =>
          set((s) => ({
            weights: byDate([...s.weights.filter((w) => w.date !== date), { date, kg }]),
            profile: s.profile && date === todayKey() ? { ...s.profile, weightKg: kg } : s.profile,
          })),
        removeWeight: (date) => set((s) => ({ weights: s.weights.filter((w) => w.date !== date) })),

        startPlanDay: (planId, dayIndex) => {
          const plan = planById(planId)!
          const day = plan.days[dayIndex]
          set((s) => ({
            rest: null,
            session: {
              id: uid(), name: day.name, planId, startedAt: Date.now(),
              exercises: day.items.map((it) => newExercise(s.workouts, it.exerciseId, it.sets, it.reps)),
            },
          }))
        },
        startCustom: (exerciseId) =>
          set((s) => ({
            rest: null,
            session: { id: uid(), name: 'Custom Workout', startedAt: Date.now(), exercises: exerciseId ? [newExercise(s.workouts, exerciseId)] : [] },
          })),
        addExercise: (id) => editSession((s) => ({ ...s, exercises: [...s.exercises, newExercise(get().workouts, id)] })),
        removeExercise: (index) => editSession((s) => ({ ...s, exercises: keepGroups(s.exercises, (_, i) => i !== index) })),
        addSet: (ex) =>
          editSets(ex, (sets) => [...sets, { ...(sets[sets.length - 1] ?? { weight: 0, reps: 10 }), done: false }]),
        removeSet: (ex, idx) => editSets(ex, (sets) => sets.filter((_, i) => i !== idx)),
        updateSet: (ex, idx, patch) => editSets(ex, (sets) => sets.map((s, i) => (i === idx ? { ...s, ...patch } : s))),

        startRest: (seconds) => set({ rest: { endsAt: Date.now() + seconds * 1000, total: seconds } }),
        adjustRest: (delta) =>
          set(({ rest }) => (rest ? { rest: { endsAt: rest.endsAt + delta * 1000, total: Math.max(1, rest.total + delta) } } : {})),
        stopRest: () => set({ rest: null }),

        finishWorkout: () => {
          const { session, workouts } = get()
          if (!session) return null
          const log = completedLog(session, Date.now(), uid())
          if (!log) return null
          // Already saved (for example from another tab): just close the session.
          const saved = workouts.find((w) => w.id === log.id)
          set((s) => ({ workouts: saved ? s.workouts : byDate([...s.workouts, log]), session: null, rest: null }))
          return saved ?? log
        },
        discardWorkout: () => set({ session: null, rest: null }),
        removeWorkout: (id) => set((s) => ({ workouts: s.workouts.filter((w) => w.id !== id) })),
        saveFeedback: (id, feedback) => set((s) => ({ workouts: s.workouts.map((w) => (w.id === id ? { ...w, feedback } : w)) })),

        loadDemo: () => {
          const { profile } = get()
          if (!profile) return
          get().clearDemo()
          const demo = makeDemoData(profile)
          set((s) => ({
            food: [...demo.food, ...s.food],
            water: [...demo.water, ...s.water],
            workouts: byDate([...demo.workouts, ...s.workouts]),
            // real weigh-ins win over sample ones on the same date
            weights: byDate([...demo.weights.filter((d) => !s.weights.some((w) => w.date === d.date)), ...s.weights]),
          }))
        },
        clearDemo: () =>
          set((s) => ({
            food: s.food.filter((x) => !x.demo),
            water: s.water.filter((x) => !x.demo),
            workouts: s.workouts.filter((x) => !x.demo),
            weights: s.weights.filter((x) => !x.demo),
          })),
        reset: () => set(initial),

        ensurePlan: () => {
          const patch = training.ensurePlan(get())
          if (patch.weekPlans) set(patch)
        },
        rebuildPlan: (discardEdits) => set((s) => training.rebuildPlan(s, discardEdits)),
        setDaySession: (date, session) => set((s) => training.setDaySession(s, date, session)),
        reschedule: (from, to) => {
          const { patch, error } = training.reschedule(get(), from, to)
          set(patch)
          return error
        },
        startPlanned: (planned) => set({ rest: null, session: { ...training.toActiveSession(planned), id: uid() } }),
        saveCheckIn: (c) => set((s) => ({ checkIns: byDate([...s.checkIns.filter((x) => x.date !== c.date), c]) })),
        refreshAdjustments: () => {
          const patch = training.refreshAdjustments(get())
          if (patch.adjustments) set(patch)
        },
        resolveAdjustment: (id, decision, modified) => set((s) => training.resolveAdjustment(s, id, decision, modified)),
        setExercisePref: (id, pref) =>
          set(({ exercisePrefs: p }) => ({
            exercisePrefs: {
              favorites: [...p.favorites.filter((x) => x !== id), ...(pref === 'favorite' ? [id] : [])],
              avoided: [...p.avoided.filter((x) => x !== id), ...(pref === 'avoid' ? [id] : [])],
            },
          })),
        setAiConsent: (granted) => set((s) => setConsent(s, granted)),
        update: (change) => set((s) => change(s)),
        recordLiveSet: (live, confirmed) => {
          const { patch, workoutId } = recordLiveSet(get(), live, confirmed, uid)
          set(patch)
          return workoutId
        },
      }
    },
    { name: STORAGE_KEY, version: 7, storage: createJSONStorage(() => storage), migrate: (saved) => upgradeData(saved as Partial<Data>) as Data & Actions },
  ),
)

// Custom exercises must be known to every calculation, so mirror them whenever the owner or list changes.
registerCustomExercises(useStore.getState().customExercises)
useStore.subscribe((s, previous) => {
  if (s.customExercises !== previous.customExercises) registerCustomExercises(s.customExercises)
})

export const useHasDemo = () =>
  useStore((s) => [s.food, s.water, s.workouts, s.weights].some((list) => list.some((x) => x.demo)))
