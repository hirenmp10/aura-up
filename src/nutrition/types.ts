export type Allergen = 'milk' | 'egg' | 'fish' | 'shellfish' | 'peanut' | 'tree_nut' | 'soy' | 'gluten' | 'sesame'

export const ALLERGEN_LABELS: Record<Allergen, string> = {
  milk: 'Milk / dairy', egg: 'Egg', fish: 'Fish', shellfish: 'Shellfish', peanut: 'Peanut',
  tree_nut: 'Tree nuts', soy: 'Soy', gluten: 'Gluten / wheat', sesame: 'Sesame',
}

export type DietClass = 'vegan' | 'vegetarian' | 'egg' | 'nonveg'
export type Cooking = 'none' | 'minimal' | 'full'
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active'
export type Condition = 'medical' | 'pregnancy' | 'eating_disorder'

export interface Nutrients { kcal: number; protein: number; carbs: number; fat: number; fibre?: number }

export interface Portion { label: string; grams: number }

export interface FoodItem {
  id: string
  name: string
  category: 'grain' | 'dal' | 'protein' | 'dairy' | 'fruit' | 'vegetable' | 'nut' | 'snack' | 'meal' | 'drink'
  per100: Nutrients
  /** household portions; the first is the default serving */
  portions: Portion[]
  diet: DietClass
  jain: boolean
  allergens: Allergen[]
  state: 'raw' | 'cooked' | 'ready'
  /** 'typical': approximate value for a single ingredient. 'recipe': depends heavily on how it is made. Neither is verified. */
  estimate: 'typical' | 'recipe'
  cooking: Cooking
  /** commonly served in a hostel mess or canteen */
  mess: boolean
  /** raw ingredients in grams per 100 g of this food, for cost and shopping */
  recipe: Record<string, number>
}

export interface CustomFood extends Nutrients {
  id: string
  name: string
  serving: string
  diet: DietClass
  /** null means the user doesn't know, so it is never auto-planned for someone with allergies */
  allergens: Allergen[] | null
  /** INR per serving, if the user entered it */
  price?: number
}

export interface NutritionPrefs {
  activity: Activity
  allergies: Allergen[]
  /** an allergy not in the list, matched against names and ingredients */
  otherAllergy: string
  /** food ids the user does not want */
  dislikes: string[]
  cooking: Cooking
  eating: 'home' | 'hostel'
  /** INR; 0 = no limit */
  budgetDaily: number
  budgetWeekly: number
  mealsPerDay: 3 | 4 | 5
  preWorkout: boolean
  postWorkout: boolean
  conditions: Condition[]
}

export const DEFAULT_NUTRITION: NutritionPrefs = {
  activity: 'light', allergies: [], otherAllergy: '', dislikes: [], cooking: 'full', eating: 'home',
  budgetDaily: 0, budgetWeekly: 0, mealsPerDay: 4, preWorkout: false, postWorkout: false, conditions: [],
}

export type Slot = 'Breakfast' | 'Lunch' | 'Snack' | 'Dinner' | 'Pre-workout' | 'Post-workout' | 'Evening snack'

export interface MealItem { foodId: string; servings: number }

export interface PlannedMeal {
  slot: Slot
  name: string
  items: MealItem[]
  locked: boolean
  /** ids of the food log entries created from this meal */
  loggedIds?: string[]
}

export interface DayMenu {
  date: string
  meals: PlannedMeal[]
  /** why something could not be satisfied */
  problems: string[]
}

export interface ShoppingState { checked: string[]; extra: string[] }
