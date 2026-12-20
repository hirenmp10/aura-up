import { ratings } from '../engine/modes'
import type { Area, Pattern } from '../engine/types'
import type { Muscle } from '../types'
import type { LibraryExercise } from './exercises'

export const tubeSafety = 'Inspect tube and fittings first. Use one compatible tube within manufacturer limits. Keep clear of recoil. Stop for pain or loss of control.'
const anchored = 'Use a rated, secure anchor at chest height. Follow its instructions and test gently. Never use a loose door or furniture.'
const stance = 'Centre under both shod midfeet on a non-slip floor. Keep both feet planted.'
const upper: Area[] = ['shoulder','wrist','elbow','lower_back']
const lower: Area[] = ['knee','ankle','hip','lower_back','wrist','shoulder']
type Movement = [string, string, Muscle, Pattern, Area[], string[], string, string]
const movements: Movement[] = [
  ['squat','Squat','Legs','squat',lower,[],stance,'Hold compatible grips at your sides. Sit back as far as controlled, then stand smoothly.'],
  ['hinge','Hip Hinge','Legs','hinge',lower,[],stance,'Hold compatible grips by thighs. Soften knees, move hips back with a neutral spine, then stand.'],
  ['row','Bent Row','Back','pull_h',[...upper,'hip','knee'],[],stance,'Hinge with a neutral spine. Pull compatible grips to ribs and slowly release.'],
  ['curl','Curl','Arms','elbow_flex',upper,[],stance,'Hold compatible grips palms forward. Keep elbows still, curl and lower slowly.'],
  ['hammer','Hammer Curl','Arms','elbow_flex',upper,['handles'],stance,'Use matching handles. Keep palms facing each other and elbows close. Bend the elbows, then lower with control.'],
  ['extension','Triceps Pressdown','Arms','elbow_ext',upper,['handles','fixed'],'Secure a manufacturer-rated high fixed anchor. Check the connection gently and stay clear of recoil.','Face the anchor. Keep elbows at sides and press handles down, then return slowly.'],
  ['lateral','Lateral Raise','Shoulders','shoulder_iso',[...upper,'neck'],['handles'],stance,'With soft elbows, lift handles out below shoulder level. Lower slowly.'],
  ['press','Chest Press','Chest','push_h',upper,['handles','anchor'],anchored,'Face away in a stable split stance. Press handles forward from chest height, then return slowly.'],
  ['standing-row','Standing Row','Back','pull_h',upper,['handles','anchor'],anchored,'Face the anchor. Draw handles towards your ribs without leaning back. Return slowly.'],
  ['brace','Anti-Rotation Press','Core','core',[...upper,'hip'],['handles','anchor'],anchored,'Stand side-on. Hold handles at chest, extend arms without turning. Repeat facing the other way.'],
  ['overhead','Overhead Press','Shoulders','push_v',[...upper,'neck'],[],stance,'Hold compatible grips at shoulder height. Brace and press straight up without arching, then lower slowly.'],
  ['split-squat','Split Squat','Legs','lunge',lower,[],'Centre the tube under the shod midfoot of your front foot on a non-slip floor. Keep the back heel up and both feet planted.','Hold compatible grips at your sides. Lower straight down until both knees bend comfortably, then stand. Finish one side, then swap.'],
  ['pull-apart','Pull-Apart','Back','pull_h',[...upper,'neck'],['handles'],'Hold the tube in front at chest height with a light pre-stretch only. No anchor needed.','Arms long, elbows soft. Spread the hands to the sides by squeezing the shoulder blades, then return slowly.'],
  ['face-pull','Face Pull','Shoulders','shoulder_iso',[...upper,'neck'],['handles','anchor'],anchored,'Face the anchor. Pull handles towards your face with elbows high and wide, then return slowly.'],
  ['woodchop','Low-to-High Chop','Core','core',[...upper,'hip','knee'],['handles','anchor'],'Use a rated, secure anchor at shin height. Follow its instructions and test gently. Never use a loose door or furniture.','Stand side-on. Rotate through the hips and draw the handle diagonally up across your body. Return slowly; repeat facing the other way.'],
  ['kickback','Hip Extension','Legs','hinge',['hip','knee','ankle','lower_back'],['straps','fixed'],'Fit a rated low fixed anchor and secure ankle strap. Use stable exercise rails for balance.','Face the anchor. Keep torso still and extend one leg slightly behind you. Return slowly. Repeat both sides.'],
]

const secondary: Record<string, string[]> = {
  squat: ['Core'], hinge: ['Core'], row: ['Arms', 'Core'], curl: ['Forearms'], hammer: ['Forearms'], lateral: ['Upper back'],
  press: ['Arms', 'Shoulders'], overhead: ['Arms', 'Core'], 'split-squat': ['Core'], 'pull-apart': ['Shoulders'], 'face-pull': ['Upper back'], woodchop: ['Shoulders', 'Legs'], 'standing-row': ['Arms'], brace: ['Shoulders'], kickback: ['Core'], extension: ['Forearms'],
}

// The rating is part of the exercise key so history survives kit changes without recording a kg load.
export const tubes: LibraryExercise[] = ratings.flatMap(lb => movements.map(([key,name,muscle,pattern,stresses,extras,setup,action]): LibraryExercise => ({
  id: `tube-${key}-${lb}`, name: `Tube ${name} · ${lb} lb`, muscle, pattern, stresses, level: 'beginner',
  equipment: 'resistance tube', needs: [`tube-${lb}`, ...extras, ...(!extras.length ? ['grip'] : []), ...(key === 'kickback' ? ['parallel'] : [])],
  measure: 'reps', cues: [tubeSafety, setup, action], primaryMuscles: [muscle], secondaryMuscles: secondary[key], secondary: secondary[key],
  mistake: 'Letting the tube snap back', commonMistakes: ['Letting the tube snap back', 'Exceeding rated stretch'],
  breathing: 'Exhale on effort. Breathe in on return.', alternativeIds: movements.filter(([other,,,slot]) => slot === pattern && other !== key).map(([other]) => `tube-${other}-${lb}`),
})))
