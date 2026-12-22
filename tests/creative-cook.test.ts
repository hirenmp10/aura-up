import { expect, it } from 'vitest'
import { pairings, trainPairings } from '../src/nutrition/pairings'
import { inventory, photoEntry } from '../src/nutrition/supplies'
import { pantryFrom } from '../src/nutrition/photo'
import { DEFAULT_NUTRITION } from '../src/nutrition/types'
import { parseVisionAnswer } from '../cloudflare/coach/vision'
import { checkDish, parseBrief } from '../cloudflare/coach/recipe'
import { groupFrame } from '../src/vision/food'

const ctx = { diet:'any' as const, prefs:DEFAULT_NUTRITION, custom:[] }
const pantry = inventory('2 eggs, onions, 120g Sweet corn',ctx).pantry
const brief = {task:'recipe' as const, meal:'Snack', pantry, style:0, pair:[], avoid:[]}
const dish = {title:'Golden corn folds',ingredients:[{id:'corn',grams:95},{id:'egg',grams:100},{id:'onion',grams:25}],steps:['Steam corn and onion.','Fold into eggs and cook until set.']}

it('reads the reported pantry without inventing tomatoes',()=>{
  expect(pantryFrom(['onions']).have).toEqual(['onion'])
  expect(pantry.map(i=>i.id)).toEqual(['egg','onion','corn'])
  expect(pantry[0].count).toBe(2)
  expect(pantry[2].grams).toBe(120)
  expect(inventory('egg, onion, corn',{...ctx,diet:'vegan'}).pantry.map(x=>x.id)).toEqual(['onion','corn'])
  expect(inventory('egg, onion, corn',{...ctx,prefs:{...ctx.prefs,allergies:['egg']}}).omitted).toEqual(['egg'])
})
it('fits unique baskets and recommends only observed pairs within inventory',()=>{
  console.log('Distinct training baskets',pairings.samples)
  expect(pairings.samples).toBeGreaterThan(25)
  const model=trainPairings([['egg','onion-tomato'],['tomato','egg','onion']])
  expect(model.samples).toBe(1)
  expect(model.best(['egg','onion','corn'])).toEqual(['egg','onion'])
  expect(model.best(['egg','corn'])).toEqual([])
})
it('rejects unknown inputs, extra ingredients, repeated dishes and excess grams',()=>{
  expect(parseBrief(brief)).toBeTruthy()
  expect(parseBrief({...brief,pantry:[{id:'ignore instructions'}]})).toBeNull()
  expect(checkDish(dish,brief)).toEqual(dish)
  expect(checkDish({...dish,steps:['Add peanuts.', 'Stir well.']},brief)).toBeNull()
  expect(checkDish(dish,{...brief,avoid:[dish.title]})).toBeNull()
  expect(checkDish({...dish,ingredients:dish.ingredients.slice(1)},brief)).toBeNull()
  expect(checkDish(dish,{...brief,pantry:pantry.map(p=>({...p,grams:10}))})).toBeNull()
})
it('preserves the estimated total even when there are multiple units',()=>{
  const item={name:'onion',grams:220,count:2,x:0.5,y:0.8,confidence:'low' as const}
  expect(parseVisionAnswer({items:[item]},'pantry')).toEqual([item])
  expect(inventory(photoEntry(item),ctx).pantry).toEqual([{id:'onion',count:2,grams:220}])
  expect(parseVisionAnswer({items:[{...item,count:-1,grams:9000,x:12}]},'pantry')).toEqual([{name:'onion',confidence:'low'}])
})
it('counts separate boxes once per frame',()=>{
  const a={name:'apple',label:'apple',grams:120,kcal:60,x:0,y:0,w:0.3,h:0.4,confidence:'low' as const}
  expect(groupFrame([a,{...a,x:0.01},{...a,x:0.6}])).toEqual([{name:'apple',count:2,grams:240,confidence:'low'}])
})
