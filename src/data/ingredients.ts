/**
 * Shopping ingredients with ILLUSTRATIVE prices in INR per kilogram (or litre).
 * They are rough placeholders, not market data; the user can edit every one.
 */
export interface Ingredient { id: string; name: string; price: number }

const i = (id: string, name: string, price: number): Ingredient => ({ id, name, price })

export const INGREDIENTS: Ingredient[] = [
  i('rice', 'Rice', 60), i('atta', 'Wheat flour (atta)', 45), i('ragi', 'Ragi flour', 70), i('millet', 'Foxtail millet', 110),
  i('oats', 'Oats', 180), i('poha', 'Poha', 70), i('rava', 'Rava (semolina)', 60), i('bread', 'Whole wheat bread', 120),
  i('urad', 'Urad dal', 150), i('toor', 'Toor dal', 160), i('moong', 'Moong dal / green gram', 130), i('rajma', 'Rajma', 150),
  i('chickpea', 'Chickpeas', 110), i('roasted-chana', 'Roasted chana', 160), i('soya', 'Soya chunks', 150),
  i('peanut', 'Peanuts', 150), i('almond', 'Almonds', 900), i('makhana', 'Makhana', 900),
  i('paneer', 'Paneer', 400), i('tofu', 'Tofu', 280), i('milk', 'Milk', 60), i('curd', 'Curd', 80), i('soymilk', 'Soya milk', 120),
  i('egg', 'Eggs', 140), i('chicken', 'Chicken', 250), i('fish', 'Fish', 300),
  i('banana', 'Bananas', 60), i('apple', 'Apples', 180), i('orange', 'Oranges', 100), i('guava', 'Guava', 80), i('papaya', 'Papaya', 50),
  i('vegetables', 'Mixed vegetables', 50), i('greens', 'Leafy greens', 60), i('potato', 'Potatoes', 35), i('onion-tomato', 'Onions and tomatoes', 40),
  i('tomato', 'Tomatoes', 40), i('cucumber', 'Cucumber', 40),
  i('oil', 'Cooking oil', 150), i('spices', 'Spices and tamarind', 400), i('sugar', 'Sugar', 45), i('tea', 'Tea powder', 400),
  i('biscuit', 'Biscuits', 150), i('khakhra', 'Khakhra', 350), i('samosa', 'Samosa (bought)', 190),
]

export const ingredientById = (id: string) => INGREDIENTS.find((x) => x.id === id)

/** Assumed to be in the kitchen when suggesting what can be cooked. */
export const STAPLES = ['oil', 'spices', 'sugar', 'tea']
