import type { Template } from '../data/mealTemplates'
import { foodById } from '../data/foodDb'

// Keep pantry combinations separate from scheduled meals.
function bowl(name: string, ...ids: string[]): Template {
  return { id: 'cook-' + ids.join('-'), name, kinds: ['main'], items: ids.map(foodId => ({ foodId, servings: 1 })) }
}
export const KITCHEN = [
  bowl('Apple and carrot raita', 'apple', 'carrot', 'curd'),
  bowl('Carrot and orange ribbons', 'carrot', 'orange'),
  bowl('Warm apple oats', 'oats-raw', 'apple'),
  bowl('Banana oat bowl', 'oats-raw', 'banana'),
  bowl('Broccoli and tofu rice bowl', 'rice', 'broccoli', 'tofu'),
  bowl('Paneer and broccoli skillet', 'paneer-raw', 'broccoli'),
  bowl('Carrot curd bowl', 'carrot', 'curd'),
  bowl('Apple and banana fruit bowl', 'apple', 'banana'),
  bowl('Broccoli with rice', 'rice', 'broccoli'),
  bowl('Tomato cucumber curd bowl', 'salad', 'curd'),
  bowl('Banana toast', 'bread', 'banana'),
  bowl('Simple curd rice', 'rice', 'curd'),
]

const prep: Record<string,string> = {
  rice: 'Rinse the rice. Simmer with water following the pack directions, then cover off the heat for five minutes and fluff.',
  roti: 'Knead the flour with water and a little oil. Rest for ten minutes. Roll thin rounds and cook on a hot pan until cooked through on both sides.',
  'oats-raw': 'Simmer the oats in water following the pack directions. Stir until soft and spoon into a bowl.',
  oats: 'Simmer the oats in milk, stirring until creamy. Sweeten to taste.',
  apple: 'Wash and core the apple. Grate or dice it just before serving.',
  banana: 'Peel the banana and slice it into coins.',
  orange: 'Peel and segment the orange. Save the juice to dress the bowl.',
  carrot: 'Wash and peel the carrot, then shave into ribbons or grate finely.',
  broccoli: 'Wash and cut into small florets. Steam until tender and drain.',
  tofu: 'Pat the tofu dry, cube it and brown in a nonstick pan until hot throughout.',
  'paneer-raw': 'Cut the paneer into cubes and brown on both sides in a nonstick skillet.',
  bread: 'Toast the bread until crisp. Cut into triangles.',
  salad: 'Wash and dice the cucumber and tomato, then toss together.',
  curd: 'Whisk plain curd until smooth. Fold in the prepared ingredients just before serving.',
  egg: 'Boil the eggs until both whites and yolks are firm. Cool, peel and slice.',
  'egg-bhurji': 'Soften chopped onion and tomato in a little oil. Stir in beaten eggs and cook until fully set.',
  paneer: 'Soften chopped onion and tomato in oil. Fold in crumbled paneer and stir until hot.',
  'tofu-bhurji': 'Soften chopped onion and tomato in oil. Crumble in the tofu and stir until hot.',
  khichdi: 'Rinse the rice and moong dal. Simmer together with plenty of water until both are very soft, stirring as needed.',
  dal: 'Rinse and simmer the dal until soft. Fry chopped onion and tomato in a little oil and stir into the dal.',
  sabzi: 'Chop the vegetables evenly. Soften onion and tomato in oil, add vegetables and a splash of water, then cover and cook until tender.',
}

export function kitchenSteps(t: Template) {
  const steps = t.items.map(({foodId}) => prep[foodId] ?? ('Portion the prepared ' + foodById(foodId)!.name.toLowerCase() + '.'))
  if (t.id === 'cook-paneer-raw-broccoli') steps.push('Toss the broccoli with the paneer in the skillet and serve warm.')
  if (t.id === 'cook-bread-banana') steps.push('Lightly mash the banana onto the warm toast.')
  if (t.id === 'cook-rice-broccoli-tofu') steps.push('Spread rice in a bowl and top with the broccoli and browned tofu.')
  if (t.id === 'cook-carrot-orange') steps.push('Toss the ribbons with the orange segments and reserved juice.')
  return steps
}
