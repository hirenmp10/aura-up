/**
 * Indian food catalogue. Values per 100 g are APPROXIMATE and have not been verified
 * line by line against a published table. For checking, use:
 *  - ICMR-NIN, Indian Food Composition Tables (2017)
 *  - USDA FoodData Central (https://fdc.nal.usda.gov)
 * Cooked dishes ('recipe') vary widely with oil, water and portion.
 */
import type { Allergen, Cooking, DietClass, FoodItem, Portion } from '../nutrition/types'

type Macros = [kcal: number, protein: number, carbs: number, fat: number, fibre?: number]

interface Extra {
  jain?: boolean
  allergens?: Allergen[]
  raw?: boolean
  ready?: boolean
  typical?: boolean
  cooking?: Cooking
  mess?: boolean
  more?: Portion[]
}

const f = (
  id: string, name: string, category: FoodItem['category'], [kcal, protein, carbs, fat, fibre]: Macros,
  label: string, grams: number, diet: DietClass, recipe: Record<string, number>, x: Extra = {},
): FoodItem => ({
  id, name, category, per100: { kcal, protein, carbs, fat, ...(fibre !== undefined && { fibre }) },
  portions: [{ label, grams }, ...(x.more ?? []), { label: '100 g', grams: 100 }],
  diet, jain: x.jain ?? false, allergens: x.allergens ?? [], recipe,
  state: x.raw ? 'raw' : x.ready ? 'ready' : 'cooked',
  estimate: x.typical ? 'typical' : 'recipe',
  cooking: x.cooking ?? 'full', mess: x.mess ?? false,
})

export const FOOD_DB: FoodItem[] = [
  // Breakfast and grains
  f('idli', 'Idli', 'grain', [135, 4.5, 27, 0.5, 1.2], '3 idli', 120, 'vegan', { rice: 30, urad: 12 }, { jain: true, mess: true }),
  f('dosa', 'Masala dosa', 'meal', [180, 4, 27, 6, 2], '1 dosa', 180, 'vegan', { rice: 20, urad: 7, potato: 30, 'onion-tomato': 10, oil: 5 }, { mess: true }),
  f('plain-dosa', 'Plain dosa', 'grain', [190, 4.8, 31, 5, 1.3], '2 dosa', 150, 'vegan', { rice: 36, urad: 12, oil: 5 }, { jain: true, mess: true }),
  f('upma', 'Rava upma', 'meal', [135, 3.5, 20, 4.5, 1.4], '1 bowl', 180, 'vegan', { rava: 28, vegetables: 15, 'onion-tomato': 10, oil: 4 }, { allergens: ['gluten'], mess: true, cooking: 'minimal' }),
  f('poha', 'Vegetable poha', 'meal', [150, 3.2, 25, 4.5, 1.2], '1 plate', 180, 'vegan', { poha: 32, 'onion-tomato': 12, potato: 10, peanut: 4, oil: 3 }, { allergens: ['peanut'], mess: true, cooking: 'minimal' }),
  f('jain-poha', 'Poha, no onion or potato', 'meal', [145, 2.8, 26, 3.5, 1.2], '1 plate', 180, 'vegan', { poha: 36, vegetables: 12, oil: 3 }, { jain: true, cooking: 'minimal' }),
  f('paratha', 'Aloo paratha', 'meal', [220, 5, 31, 8.5, 3], '1 paratha', 130, 'vegetarian', { atta: 40, potato: 35, oil: 7 }, { allergens: ['gluten', 'milk'], mess: true }),
  f('roti', 'Whole wheat roti', 'grain', [264, 9, 46, 5, 6.5], '2 roti', 80, 'vegan', { atta: 70, oil: 2 }, { jain: true, allergens: ['gluten'], mess: true, more: [{ label: '1 roti', grams: 40 }] }),
  f('rice', 'Rice, cooked', 'grain', [130, 2.7, 28, 0.3, 0.4], '1 cup', 160, 'vegan', { rice: 36 }, { jain: true, typical: true, mess: true, cooking: 'minimal' }),
  f('rice-raw', 'Rice, raw', 'grain', [360, 6.8, 79, 0.6, 1.3], '1/4 cup', 50, 'vegan', { rice: 100 }, { jain: true, typical: true, raw: true }),
  f('brown-rice', 'Brown rice, cooked', 'grain', [112, 2.3, 24, 0.8, 1.8], '1 cup', 160, 'vegan', { rice: 38 }, { jain: true, typical: true }),
  f('ragi-mudde', 'Ragi mudde', 'grain', [120, 2.6, 26, 0.6, 3], '1 ball', 200, 'vegan', { ragi: 34 }, { jain: true }),
  f('ragi-porridge', 'Ragi porridge', 'grain', [70, 1.8, 14, 0.6, 1.5], '1 glass', 250, 'vegan', { ragi: 15, sugar: 3 }, { jain: true, cooking: 'minimal' }),
  f('ragi-flour', 'Ragi flour, raw', 'grain', [320, 7.3, 72, 1.3, 11], '3 tbsp', 30, 'vegan', { ragi: 100 }, { jain: true, typical: true, raw: true }),
  f('millet', 'Foxtail millet, cooked', 'grain', [120, 3.5, 24, 1.2, 2], '1 cup', 170, 'vegan', { millet: 35 }, { jain: true, typical: true }),
  f('oats-raw', 'Oats, dry', 'grain', [389, 16.9, 66, 6.9, 10.6], '1/2 cup', 40, 'vegan', { oats: 100 }, { jain: true, typical: true, raw: true, cooking: 'minimal', allergens: ['gluten'] }),
  f('oats', 'Oats porridge with milk', 'grain', [100, 4, 13, 3.2, 1.3], '1 bowl', 250, 'vegetarian', { oats: 16, milk: 75, sugar: 2 }, { jain: true, allergens: ['gluten', 'milk'], cooking: 'minimal' }),
  f('bread', 'Whole wheat bread', 'grain', [250, 12, 43, 3.5, 6], '2 slices', 60, 'vegetarian', { bread: 100 }, { allergens: ['gluten', 'milk', 'soy'], ready: true, typical: true, cooking: 'none', mess: true }),

  // Rice dishes and mixed meals
  f('khichdi', 'Moong dal khichdi', 'meal', [125, 4.5, 20, 3, 1.8], '1 bowl', 220, 'vegan', { rice: 18, moong: 10, oil: 3 }, { jain: true, mess: true, cooking: 'minimal' }),
  f('curd-rice', 'Curd rice', 'meal', [120, 3.2, 19, 3.5, 0.5], '1 bowl', 250, 'vegetarian', { rice: 22, curd: 40, oil: 2 }, { jain: true, allergens: ['milk'], mess: true, cooking: 'minimal' }),
  f('lemon-rice', 'Lemon rice', 'meal', [170, 3, 28, 5, 1], '1 plate', 200, 'vegan', { rice: 33, peanut: 5, oil: 4 }, { allergens: ['peanut'], mess: true }),
  f('veg-pulao', 'Vegetable pulao', 'meal', [150, 3, 24, 4.5, 1.5], '1 plate', 250, 'vegan', { rice: 26, vegetables: 30, 'onion-tomato': 10, oil: 4 }, { mess: true }),
  f('biryani', 'Chicken biryani', 'meal', [180, 9.5, 22, 6, 1], '1 plate', 300, 'nonveg', { rice: 25, chicken: 30, 'onion-tomato': 12, curd: 6, oil: 5 }, { allergens: ['milk'], mess: true }),

  // Dals, curries and legumes
  f('dal', 'Dal, oil tadka', 'dal', [105, 5.5, 13, 3.5, 3], '1 bowl', 180, 'vegan', { toor: 22, 'onion-tomato': 12, oil: 3 }, { mess: true }),
  f('jain-dal', 'Dal, no onion or garlic', 'dal', [100, 5.5, 13, 3, 3], '1 bowl', 180, 'vegan', { toor: 22, tomato: 8, oil: 3 }, { jain: true, cooking: 'minimal' }),
  f('sambar', 'Sambar', 'dal', [65, 3, 9, 2, 2], '1 bowl', 180, 'vegan', { toor: 10, vegetables: 20, 'onion-tomato': 12, oil: 1.5, spices: 2 }, { mess: true }),
  f('rasam', 'Rasam', 'dal', [30, 1.2, 4.5, 0.8, 0.8], '1 bowl', 180, 'vegan', { toor: 3, tomato: 15, oil: 0.5, spices: 2 }, { mess: true }),
  f('rajma', 'Rajma curry', 'dal', [120, 6, 17, 3, 5], '1 bowl', 190, 'vegan', { rajma: 28, 'onion-tomato': 22, oil: 3 }, { mess: true }),
  f('chole', 'Chole', 'dal', [145, 6.5, 19, 5, 5.5], '1 bowl', 190, 'vegan', { chickpea: 30, 'onion-tomato': 22, oil: 4 }, { mess: true }),
  f('chana-boiled', 'Chickpeas, boiled', 'dal', [164, 8.9, 27, 2.6, 7.6], '1 cup', 160, 'vegan', { chickpea: 42 }, { jain: true, typical: true, cooking: 'minimal' }),
  f('sprouts', 'Moong sprout chaat', 'dal', [85, 6, 14, 0.7, 3], '1 bowl', 180, 'vegan', { moong: 25, 'onion-tomato': 20 }, { mess: true, cooking: 'minimal' }),

  // Protein foods
  f('paneer-raw', 'Paneer', 'protein', [290, 18, 4, 22, 0], '100 g', 100, 'vegetarian', { paneer: 100 }, { jain: true, allergens: ['milk'], ready: true, typical: true, cooking: 'none' }),
  f('paneer', 'Paneer bhurji', 'protein', [215, 13, 6, 16, 1], '1 serving', 150, 'vegetarian', { paneer: 65, 'onion-tomato': 30, oil: 4 }, { allergens: ['milk'], cooking: 'minimal' }),
  f('palak', 'Palak paneer', 'protein', [150, 7, 6, 11, 2], '1 bowl', 200, 'vegetarian', { paneer: 30, greens: 55, 'onion-tomato': 12, oil: 4 }, { allergens: ['milk'], mess: true }),
  f('tofu', 'Tofu, firm', 'protein', [144, 15, 3, 8.7, 2.3], '100 g', 100, 'vegan', { tofu: 100 }, { jain: true, allergens: ['soy'], ready: true, typical: true, cooking: 'none' }),
  f('tofu-bhurji', 'Tofu bhurji', 'protein', [140, 11, 5, 9, 2], '1 serving', 150, 'vegan', { tofu: 70, 'onion-tomato': 25, oil: 4 }, { allergens: ['soy'], cooking: 'minimal' }),
  f('soya', 'Soya chunk curry', 'protein', [115, 11, 9, 4, 3], '1 bowl', 200, 'vegan', { soya: 18, 'onion-tomato': 25, oil: 3 }, { allergens: ['soy'], cooking: 'minimal' }),
  f('soya-dry', 'Soya chunks, dry', 'protein', [345, 52, 33, 0.5, 13], '30 g', 30, 'vegan', { soya: 100 }, { jain: true, allergens: ['soy'], typical: true, raw: true }),
  f('egg', 'Boiled eggs', 'protein', [155, 12.6, 1.1, 10.6, 0], '2 eggs', 100, 'egg', { egg: 100 }, { allergens: ['egg'], typical: true, mess: true, cooking: 'minimal', more: [{ label: '1 egg', grams: 50 }] }),
  f('egg-bhurji', 'Egg bhurji', 'protein', [180, 11.5, 4, 13, 0.8], '2 eggs', 130, 'egg', { egg: 75, 'onion-tomato': 22, oil: 4 }, { allergens: ['egg'], mess: true, cooking: 'minimal' }),
  f('chicken-breast', 'Chicken breast, cooked', 'protein', [165, 31, 0, 3.6, 0], '100 g', 100, 'nonveg', { chicken: 130 }, { typical: true }),
  f('chicken', 'Tandoori chicken', 'protein', [165, 25, 3, 6, 0], '1 serving', 150, 'nonveg', { chicken: 125, curd: 10, oil: 3 }, { allergens: ['milk'] }),
  f('chicken-curry', 'Chicken curry', 'protein', [145, 13, 4, 8.5, 1], '1 bowl', 200, 'nonveg', { chicken: 60, 'onion-tomato': 25, oil: 5 }, { mess: true }),
  f('fish', 'Fish curry', 'protein', [120, 12, 3.5, 6.5, 0.8], '1 bowl', 200, 'nonveg', { fish: 55, 'onion-tomato': 20, oil: 4, spices: 2 }, { allergens: ['fish'], mess: true }),

  // Dairy and drinks
  f('milk', 'Milk, toned', 'dairy', [60, 3.2, 4.8, 3.2, 0], '1 glass', 250, 'vegetarian', { milk: 100 }, { jain: true, allergens: ['milk'], ready: true, typical: true, cooking: 'none', mess: true }),
  f('curd', 'Curd (dahi)', 'dairy', [62, 3.3, 4.7, 3.3, 0], '1 bowl', 150, 'vegetarian', { curd: 100 }, { jain: true, allergens: ['milk'], ready: true, typical: true, cooking: 'none', mess: true }),
  f('buttermilk', 'Buttermilk', 'drink', [25, 1.2, 2.4, 1, 0], '1 glass', 250, 'vegetarian', { curd: 35 }, { jain: true, allergens: ['milk'], ready: true, cooking: 'none', mess: true }),
  f('lassi', 'Sweet lassi', 'drink', [90, 2.8, 13, 2.8, 0], '1 glass', 250, 'vegetarian', { curd: 75, sugar: 9 }, { jain: true, allergens: ['milk'], ready: true, cooking: 'none' }),
  f('soy-milk', 'Soya milk, unsweetened', 'drink', [40, 3.3, 2, 1.8, 0.5], '1 glass', 250, 'vegan', { soymilk: 100 }, { jain: true, allergens: ['soy'], ready: true, typical: true, cooking: 'none' }),
  f('chai', 'Masala chai with milk', 'drink', [60, 2, 8, 2, 0], '1 cup', 150, 'vegetarian', { milk: 50, sugar: 6, tea: 1.5 }, { allergens: ['milk'], mess: true, cooking: 'minimal' }),

  // Vegetables and fruit
  f('sabzi', 'Mixed vegetable sabzi', 'vegetable', [95, 2.5, 9, 5.5, 3], '1 bowl', 150, 'vegan', { vegetables: 85, 'onion-tomato': 15, oil: 5 }, { mess: true }),
  f('poriyal', 'Beans poriyal, no onion', 'vegetable', [85, 2.2, 8, 5, 3.2], '1 bowl', 120, 'vegan', { vegetables: 100, oil: 4 }, { jain: true, mess: true, cooking: 'minimal' }),
  f('aloo-sabzi', 'Potato sabzi', 'vegetable', [115, 2, 15, 5.5, 2], '1 bowl', 150, 'vegan', { potato: 80, 'onion-tomato': 15, oil: 5 }, { mess: true }),
  f('salad', 'Cucumber tomato salad', 'vegetable', [18, 0.8, 3.6, 0.2, 1], '1 bowl', 120, 'vegan', { cucumber: 60, tomato: 45 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('spinach-raw', 'Spinach, raw', 'vegetable', [23, 2.9, 3.6, 0.4, 2.2], '1 cup', 30, 'vegan', { greens: 100 }, { jain: true, typical: true, raw: true }),
  f('banana', 'Banana', 'fruit', [89, 1.1, 22.8, 0.3, 2.6], '1 medium', 118, 'vegan', { banana: 140 }, { jain: true, ready: true, typical: true, cooking: 'none', mess: true }),
  f('apple', 'Apple', 'fruit', [52, 0.3, 13.8, 0.2, 2.4], '1 medium', 180, 'vegan', { apple: 105 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('orange', 'Orange', 'fruit', [47, 0.9, 11.8, 0.1, 2.4], '1 medium', 130, 'vegan', { orange: 135 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('guava', 'Guava', 'fruit', [68, 2.6, 14.3, 1, 5.4], '1 medium', 100, 'vegan', { guava: 105 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('papaya', 'Papaya', 'fruit', [43, 0.5, 10.8, 0.3, 1.7], '1 bowl', 150, 'vegan', { papaya: 130 }, { jain: true, ready: true, typical: true, cooking: 'none' }),

  // Nuts and snacks
  f('peanuts', 'Peanuts, roasted', 'nut', [585, 24, 21, 50, 8], '1 handful', 30, 'vegan', { peanut: 100 }, { allergens: ['peanut'], ready: true, typical: true, cooking: 'none', mess: true }),
  f('almonds', 'Almonds', 'nut', [579, 21, 22, 50, 12.5], '15 almonds', 18, 'vegan', { almond: 100 }, { jain: true, allergens: ['tree_nut'], ready: true, typical: true, cooking: 'none' }),
  f('chana', 'Roasted chana', 'snack', [370, 20, 58, 6, 16], '40 g', 40, 'vegan', { 'roasted-chana': 100 }, { jain: true, ready: true, typical: true, cooking: 'none', mess: true }),
  f('makhana', 'Roasted makhana', 'snack', [390, 9, 72, 7, 8], '1 bowl', 30, 'vegan', { makhana: 95, oil: 5 }, { jain: true, ready: true, cooking: 'none' }),
  f('khakhra', 'Khakhra', 'snack', [400, 12, 60, 12, 8], '2 pieces', 40, 'vegan', { khakhra: 100 }, { jain: true, allergens: ['gluten', 'sesame'], ready: true, cooking: 'none' }),
  f('biscuit', 'Biscuits', 'snack', [450, 7, 72, 15, 2], '4 biscuits', 30, 'vegetarian', { biscuit: 100 }, { allergens: ['gluten', 'milk', 'soy'], ready: true, cooking: 'none', mess: true }),
  f('samosa', 'Samosa', 'snack', [290, 5, 32, 16, 2.5], '1 samosa', 80, 'vegan', { samosa: 100 }, { allergens: ['gluten'], ready: true, cooking: 'none', mess: true }),
  f('vada', 'Medu vada', 'snack', [300, 10, 30, 15, 4], '2 vada', 80, 'vegan', { urad: 40, oil: 14 }, { jain: true, mess: true }),

  // Wider whole foods, so common items in meal photos have numbers. Values per 100 g follow USDA FoodData Central
  // (SR Legacy) entries for the plain food, rounded; like the rest of this table they are approximate and were not
  // re-checked line by line. Pizza and fries vary a lot by recipe.
  f('avocado', 'Avocado', 'fruit', [160, 2, 8.5, 14.7, 6.7], 'half avocado', 70, 'vegan', { avocado: 140 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('quinoa', 'Quinoa, cooked', 'grain', [120, 4.4, 21.3, 1.9, 2.8], '1 cup', 185, 'vegan', { quinoa: 35 }, { jain: true, typical: true, cooking: 'minimal' }),
  f('pasta', 'Pasta, cooked', 'grain', [158, 5.8, 30.9, 0.9, 1.8], '1 cup', 140, 'vegan', { pasta: 40 }, { jain: true, allergens: ['gluten'], typical: true, cooking: 'minimal' }),
  f('noodles', 'Egg noodles, cooked', 'grain', [138, 4.5, 25.2, 2.1, 1.2], '1 cup', 160, 'egg', { noodles: 40 }, { allergens: ['gluten', 'egg'], typical: true, cooking: 'minimal' }),
  f('carrot', 'Carrot, raw', 'vegetable', [41, 0.9, 9.6, 0.2, 2.8], '1 medium', 60, 'vegan', { carrot: 110 }, { ready: true, typical: true, raw: true, cooking: 'none' }),
  f('lettuce', 'Salad greens', 'vegetable', [15, 1.4, 2.9, 0.2, 1.3], '1 cup', 35, 'vegan', { lettuce: 110 }, { jain: true, ready: true, typical: true, raw: true, cooking: 'none' }),
  f('broccoli', 'Broccoli, cooked', 'vegetable', [35, 2.4, 7.2, 0.4, 3.3], '1 cup', 155, 'vegan', { broccoli: 110 }, { jain: true, typical: true, cooking: 'minimal' }),
  f('sweet-potato', 'Sweet potato, baked', 'vegetable', [90, 2, 20.7, 0.2, 3.3], '1 medium', 115, 'vegan', { 'sweet-potato': 120 }, { typical: true }),
  f('mushroom', 'Mushrooms', 'vegetable', [22, 3.1, 3.3, 0.3, 1], '1 cup', 70, 'vegan', { mushroom: 105 }, { typical: true, raw: true, cooking: 'minimal' }),
  f('capsicum', 'Bell pepper', 'vegetable', [31, 1, 6, 0.3, 2.1], '1 medium', 120, 'vegan', { capsicum: 110 }, { jain: true, ready: true, typical: true, raw: true, cooking: 'none' }),
  f('corn', 'Sweet corn, cooked', 'vegetable', [96, 3.4, 21, 1.5, 2.4], '1 cup', 150, 'vegan', { corn: 105 }, { jain: true, typical: true, cooking: 'minimal' }),
  f('peas', 'Green peas, cooked', 'vegetable', [78, 5.2, 14.3, 0.3, 4.5], '1 cup', 160, 'vegan', { peas: 100 }, { jain: true, typical: true, cooking: 'minimal' }),
  f('cauliflower', 'Cauliflower', 'vegetable', [25, 1.9, 5, 0.3, 2], '1 cup', 100, 'vegan', { cauliflower: 110 }, { jain: true, typical: true, raw: true, cooking: 'minimal' }),
  f('cabbage', 'Cabbage', 'vegetable', [25, 1.3, 5.8, 0.1, 2.5], '1 cup', 90, 'vegan', { cabbage: 110 }, { jain: true, typical: true, raw: true, cooking: 'none' }),
  f('onion', 'Onion, raw', 'vegetable', [40, 1.1, 9.3, 0.1, 1.7], '1 medium', 110, 'vegan', { onion: 110 }, { ready: true, typical: true, raw: true, cooking: 'none' }),
  f('tomato', 'Tomato, raw', 'vegetable', [18, 0.9, 3.9, 0.2, 1.2], '1 medium', 125, 'vegan', { tomato: 105 }, { jain: true, ready: true, typical: true, raw: true, cooking: 'none' }),
  f('cucumber', 'Cucumber, raw', 'vegetable', [15, 0.7, 3.6, 0.1, 0.5], '1 cup sliced', 120, 'vegan', { cucumber: 105 }, { jain: true, ready: true, typical: true, raw: true, cooking: 'none' }),
  f('beetroot', 'Beetroot', 'vegetable', [43, 1.6, 9.6, 0.2, 2.8], '1 medium', 80, 'vegan', { beetroot: 110 }, { typical: true, raw: true, cooking: 'none' }),
  f('black-beans', 'Black beans, cooked', 'dal', [132, 8.9, 23.7, 0.5, 8.7], '1 cup', 170, 'vegan', { 'black-beans': 40 }, { jain: true, typical: true }),
  f('hummus', 'Hummus', 'dal', [166, 7.9, 14.3, 9.6, 6], '2 tbsp', 30, 'vegan', { chickpea: 45, tahini: 15, 'olive-oil': 5 }, { jain: true, allergens: ['sesame'], ready: true, cooking: 'none' }),
  f('salmon', 'Salmon, cooked', 'protein', [206, 22.1, 0, 12.4, 0], '1 fillet', 150, 'nonveg', { salmon: 130 }, { allergens: ['fish'], typical: true, cooking: 'minimal' }),
  f('tuna', 'Tuna, canned in water', 'protein', [116, 25.5, 0, 0.8, 0], '1 can drained', 140, 'nonveg', { tuna: 100 }, { allergens: ['fish'], ready: true, typical: true, cooking: 'none' }),
  f('shrimp', 'Prawns, cooked', 'protein', [99, 24, 0.2, 0.3, 0], '10 large prawns', 80, 'nonveg', { shrimp: 120 }, { allergens: ['shellfish'], typical: true, cooking: 'minimal' }),
  f('beef', 'Beef mince, cooked', 'protein', [250, 25.9, 0, 15.4, 0], '100 g', 100, 'nonveg', { beef: 130 }, { typical: true }),
  f('cheese', 'Cheddar cheese', 'dairy', [403, 24.9, 1.3, 33.1, 0], '1 slice', 28, 'vegetarian', { cheese: 100 }, { allergens: ['milk'], ready: true, typical: true, cooking: 'none' }),
  f('feta', 'Feta cheese', 'dairy', [264, 14.2, 4.1, 21.3, 0], '30 g', 30, 'vegetarian', { cheese: 100 }, { allergens: ['milk'], ready: true, typical: true, cooking: 'none' }),
  f('greek-yogurt', 'Greek yogurt, plain low-fat', 'dairy', [59, 10.2, 3.6, 0.4, 0], '1 cup', 170, 'vegetarian', { curd: 140 }, { jain: true, allergens: ['milk'], ready: true, typical: true, cooking: 'none' }),
  f('butter', 'Butter', 'dairy', [717, 0.9, 0.1, 81.1, 0], '1 tbsp', 14, 'vegetarian', { butter: 100 }, { jain: true, allergens: ['milk'], ready: true, typical: true, cooking: 'none' }),
  f('olive-oil', 'Olive oil', 'snack', [884, 0, 0, 100, 0], '1 tbsp', 14, 'vegan', { 'olive-oil': 100 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('grapes', 'Grapes', 'fruit', [69, 0.7, 18.1, 0.2, 0.9], '1 cup', 150, 'vegan', { grapes: 105 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('mango', 'Mango', 'fruit', [60, 0.8, 15, 0.4, 1.6], '1 cup sliced', 165, 'vegan', { mango: 150 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('strawberry', 'Strawberries', 'fruit', [32, 0.7, 7.7, 0.3, 2], '1 cup', 150, 'vegan', { strawberry: 105 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('blueberry', 'Blueberries', 'fruit', [57, 0.7, 14.5, 0.3, 2.4], '1 cup', 150, 'vegan', { blueberry: 100 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('watermelon', 'Watermelon', 'fruit', [30, 0.6, 7.6, 0.2, 0.4], '1 cup', 150, 'vegan', { watermelon: 160 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('pineapple', 'Pineapple', 'fruit', [50, 0.5, 13.1, 0.1, 1.4], '1 cup', 165, 'vegan', { pineapple: 150 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('pomegranate', 'Pomegranate seeds', 'fruit', [83, 1.7, 18.7, 1.2, 4], 'half cup', 87, 'vegan', { pomegranate: 180 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('kiwi', 'Kiwi', 'fruit', [61, 1.1, 14.7, 0.5, 3], '1 medium', 70, 'vegan', { kiwi: 110 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('pear', 'Pear', 'fruit', [57, 0.4, 15.2, 0.1, 3.1], '1 medium', 180, 'vegan', { pear: 110 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('dates', 'Dates', 'fruit', [277, 1.8, 75, 0.2, 6.7], '2 dates', 48, 'vegan', { dates: 100 }, { jain: true, ready: true, typical: true, cooking: 'none' }),
  f('walnuts', 'Walnuts', 'nut', [654, 15.2, 13.7, 65.2, 6.7], '7 halves', 14, 'vegan', { walnut: 100 }, { jain: true, allergens: ['tree_nut'], ready: true, typical: true, cooking: 'none' }),
  f('cashews', 'Cashews', 'nut', [553, 18.2, 30.2, 43.9, 3.3], '15 cashews', 25, 'vegan', { cashew: 100 }, { jain: true, allergens: ['tree_nut'], ready: true, typical: true, cooking: 'none' }),
  f('peanut-butter', 'Peanut butter', 'nut', [588, 25.1, 19.6, 50.4, 6], '1 tbsp', 16, 'vegan', { peanut: 100 }, { jain: true, allergens: ['peanut'], ready: true, typical: true, cooking: 'none' }),
  f('fries', 'French fries', 'snack', [312, 3.4, 41.4, 14.7, 3.8], '1 medium serving', 117, 'vegan', { fries: 100 }, { ready: true, cooking: 'none' }),
  f('pizza', 'Cheese pizza', 'meal', [266, 11.4, 33.3, 9.7, 2.3], '1 slice', 107, 'vegetarian', { pizza: 100 }, { allergens: ['gluten', 'milk'], ready: true, cooking: 'none' }),
  f('rice-dry', 'Rice, long-grain white, unenriched (dry weight)', 'grain', [365, 7.13, 79.95, 0.66, 1.3], '50 g dry', 50, 'vegan', { rice: 100 }, { raw: true, typical: true }),
]

export const foodById = (id: string) => FOOD_DB.find((x) => x.id === id)
