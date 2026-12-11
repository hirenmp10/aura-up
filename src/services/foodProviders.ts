/**
 * Provider-independent interfaces for future food features. NONE is connected.
 * Implementations must call a server of ours (never embed API keys in the app),
 * ask for consent before sending anything, and return suggestions the user confirms.
 * Anything they return must still pass restrictionReason() before it is used.
 */
import type { Nutrients } from '../nutrition/types'

export interface FoodSuggestion {
  name: string
  serving: string
  nutrients: Nutrients
  source: string
  /** 0–1, shown to the user */
  confidence: number
}

export interface FoodImageRecognizer { recognize(image: Blob): Promise<FoodSuggestion[]> }
export interface BarcodeLookup { lookup(barcode: string): Promise<FoodSuggestion | null> }
export interface TextFoodLogger { parse(text: string): Promise<FoodSuggestion[]> }
export interface NutritionDatabase { search(query: string): Promise<FoodSuggestion[]> }

export interface FoodProviders {
  image: FoodImageRecognizer | null
  barcode: BarcodeLookup | null
  text: TextFoodLogger | null
  database: NutritionDatabase | null
}

export const foodProviders: FoodProviders = { image: null, barcode: null, text: null, database: null }
