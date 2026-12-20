import type { Area, Pattern } from '../engine/types'
import type { Experience, Muscle } from '../types'
import type { LibraryExercise } from './exercises'

/**
 * Calisthenics progressions. Like the tube variants these are written-only: no media is seeded and
 * the server keeps no copy, so logged sets sync by id (synced sets check the id format only).
 * `needs` uses the same keys as Profile equipment and the Training modes kit.
 */
type Row = [id: string, name: string, muscle: Muscle, level: Experience, pattern: Pattern, needs: string[], stresses: Area[],
  measure: LibraryExercise['measure'], cues: string[], mistake: string, secondary: string[]]

const ROWS: Row[] = [
  ['dead-hang', 'Dead Hang', 'Back', 'beginner', 'pull_v', ['pullup_bar'], ['shoulder', 'wrist', 'elbow'], 'sec',
    ['Full grip, hands shoulder width', 'Let your body hang long, shoulders not shrugged to the ears', 'Step down before your grip slips'], 'Dropping off the bar instead of stepping down', ['Arms']],
  ['scap-pull', 'Scapular Pull-Up', 'Back', 'beginner', 'pull_v', ['pullup_bar'], ['shoulder'], 'reps',
    ['Start from a still dead hang', 'Pull shoulder blades down and back without bending the elbows', 'Lower slowly to the hang'], 'Bending the elbows to cheat the movement', ['Shoulders']],
  ['inverted-row', 'Inverted Row', 'Back', 'beginner', 'pull_h', ['rings'], ['shoulder', 'elbow'], 'reps',
    ['Rings at waist height, body straight under them', 'Pull chest to hands, elbows near ribs', 'Walk feet back to make it easier'], 'Letting the hips sag', ['Arms', 'Core']],
  ['band-pullup', 'Band-Assisted Pull-Up', 'Back', 'intermediate', 'pull_v', ['pullup_bar', 'assistance'], ['shoulder', 'elbow', 'wrist'], 'reps',
    ['Loop a rated assistance band securely over the bar', 'Step in carefully; never let the band snap free', 'Pull chin over the bar, lower all the way'], 'Bouncing out of the bottom on the band', ['Arms', 'Core']],
  ['negative-pullup', 'Pull-Up Negative', 'Back', 'intermediate', 'pull_v', ['pullup_bar'], ['shoulder', 'elbow', 'wrist'], 'reps',
    ['Step or jump to the top position, chin over the bar', 'Lower for 3–5 seconds to a full hang', 'Step back up; do not jump into the drop'], 'Dropping fast through the bottom half', ['Arms']],
  ['hanging-knee', 'Hanging Knee Raise', 'Core', 'intermediate', 'core', ['pullup_bar'], ['shoulder', 'hip'], 'reps',
    ['Start from a still hang', 'Bring knees towards the chest by curling the pelvis', 'Lower without swinging'], 'Swinging for momentum', ['Arms']],
  ['decline-pushup', 'Decline Push-Up', 'Chest', 'intermediate', 'push_h', ['bench'], ['shoulder', 'wrist', 'elbow'], 'reps',
    ['Feet on a stable bench, hands on the floor', 'Body straight from head to heels', 'Lower until your chest is near the floor'], 'Hips piking up', ['Shoulders', 'Arms']],
  ['archer-pushup', 'Archer Push-Up', 'Chest', 'advanced', 'push_h', [], ['shoulder', 'wrist', 'elbow'], 'reps',
    ['Hands wide, one arm stays nearly straight', 'Lower towards the bending arm', 'Alternate sides each rep'], 'Twisting the hips', ['Arms', 'Core']],
  ['pike-elevated', 'Elevated Pike Push-Up', 'Shoulders', 'advanced', 'push_v', ['bench'], ['shoulder', 'wrist', 'neck'], 'reps',
    ['Feet on a stable bench, hips stacked high', 'Lower the head towards the floor between the hands', 'Press back to straight arms'], 'Letting elbows flare wide', ['Arms']],
  ['bar-dip', 'Parallel Bar Dip', 'Arms', 'intermediate', 'elbow_ext', ['station'], ['shoulder', 'elbow', 'wrist'], 'reps',
    ['Lock out on the bars, shoulders down', 'Lower until elbows reach about 90 degrees', 'Press up without shrugging'], 'Sinking below a comfortable depth', ['Chest', 'Shoulders']],
  ['bulgarian', 'Bulgarian Split Squat', 'Legs', 'intermediate', 'lunge', ['bench'], ['knee', 'hip', 'ankle'], 'reps',
    ['Rear foot laces-down on a stable bench', 'Lower straight down over the front foot', 'Finish one side, then swap'], 'Standing too close to the bench', ['Core']],
  ['box-pistol', 'Box Pistol Squat', 'Legs', 'intermediate', 'squat', ['bench'], ['knee', 'hip', 'ankle'], 'reps',
    ['Stand in front of a stable bench on one leg', 'Sit back to touch the bench under control', 'Stand without rocking; swap legs'], 'Dropping onto the bench', ['Core']],
  ['hollow-hold', 'Hollow Body Hold', 'Core', 'intermediate', 'core', [], ['lower_back'], 'sec',
    ['Lower back pressed into the floor', 'Arms and legs extended, low to the floor', 'Bend the knees if the back lifts'], 'Lower back arching off the floor', []],
  ['tuck-lsit', 'Tuck L-Sit', 'Core', 'intermediate', 'core', ['parallettes'], ['wrist', 'shoulder'], 'sec',
    ['Hands on parallettes, arms locked', 'Push the floor away and lift knees to the chest', 'Lower the feet before form breaks'], 'Shrugging the shoulders up', ['Arms', 'Shoulders']],
  ['ring-support', 'Ring Support Hold', 'Arms', 'intermediate', 'elbow_ext', ['rings'], ['shoulder', 'wrist', 'elbow'], 'sec',
    ['Rings low enough to step off safely', 'Arms locked, shoulders pressed down', 'Turn the rings out slightly if steady'], 'Letting the rings drift wide', ['Chest', 'Shoulders', 'Core']],
]

const BREATHING: Partial<Record<Pattern, string>> = {
  pull_v: 'Exhale as you pull, inhale as you return.', pull_h: 'Exhale as you pull, inhale as you return.',
  push_h: 'Inhale as you lower, exhale as you press.', push_v: 'Brace, exhale as you press.',
  elbow_ext: 'Exhale as you straighten the arms.', lunge: 'Inhale as you step down, exhale as you rise.',
  squat: 'Inhale and brace on the way down, exhale as you stand.', core: 'Breathe steadily; do not hold your breath.',
}

export const CALISTHENICS: LibraryExercise[] = ROWS.map(([id, name, muscle, level, pattern, needs, stresses, measure, cues, mistake, secondary]) => ({
  id, name, muscle, level, pattern, needs, stresses, measure, cues, mistake, secondary, equipment: 'bodyweight',
  primaryMuscles: [muscle], secondaryMuscles: secondary, commonMistakes: [mistake],
  breathing: BREATHING[pattern] ?? 'Breathe steadily.',
  alternativeIds: ROWS.filter((r) => r[0] !== id && r[4] === pattern).map((r) => r[0]).slice(0, 4),
}))

/**
 * Ladders from easiest to hardest. Each step is a separate exercise, so assisted and unassisted work
 * never share a record. Moving up is a suggestion to review with the user, never an automatic unlock.
 */
export const PROGRESSIONS: Record<string, { title: string; steps: string[] }> = {
  pullup: { title: 'Pull-up', steps: ['dead-hang', 'scap-pull', 'inverted-row', 'band-pullup', 'negative-pullup', 'pullup'] },
  pushup: { title: 'Push-up', steps: ['wall-pushup', 'incline-pushup', 'knee-pushup', 'pushup', 'decline-pushup', 'archer-pushup'] },
  dip: { title: 'Dip', steps: ['dips', 'ring-support', 'bar-dip'] },
  squat: { title: 'Single-leg squat', steps: ['bw-squat', 'split-squat', 'bulgarian', 'box-pistol'] },
  core: { title: 'Core control', steps: ['deadbug', 'plank', 'hollow-hold', 'tuck-lsit'] },
  hanging: { title: 'Hanging core', steps: ['hanging-knee', 'leg-raise'] },
  overhead: { title: 'Overhead press', steps: ['pike', 'pike-elevated'] },
}

/** What one step is good for before moving on. Kept short; shown on the exercise page. */
export const STEP_GOALS: Record<string, string> = {
  'dead-hang': '3 × 30 s with relaxed breathing',
  'scap-pull': '3 × 8 controlled reps',
  'inverted-row': '3 × 10 with the body nearly horizontal',
  'band-pullup': '3 × 6 with a lighter band',
  'negative-pullup': '3 × 4 lowering for 5 s',
  'wall-pushup': '3 × 15', 'incline-pushup': '3 × 12', 'knee-pushup': '3 × 12', pushup: '3 × 12', 'decline-pushup': '3 × 10',
  dips: '3 × 12', 'ring-support': '3 × 20 s steady',
  'bw-squat': '3 × 15', 'split-squat': '3 × 10 each side', bulgarian: '3 × 8 each side',
  deadbug: '3 × 10 each side', plank: '3 × 45 s', 'hollow-hold': '3 × 30 s',
  'hanging-knee': '3 × 10 without swinging', pike: '3 × 10',
}

export interface ProgressionStep { ladder: string; title: string; index: number; total: number; easier?: string; harder?: string; goal?: string }

export function progressionOf(id: string): ProgressionStep | undefined {
  for (const [ladder, { title, steps }] of Object.entries(PROGRESSIONS)) {
    const index = steps.indexOf(id)
    if (index < 0) continue
    return { ladder, title, index, total: steps.length, easier: steps[index - 1], harder: steps[index + 1], goal: STEP_GOALS[id] }
  }
}
