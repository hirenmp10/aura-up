/**
 * Yoga flows, breathing and guided meditations: Aura-Up's own wording and sequences.
 *
 * What the breathing sessions say about themselves rests on two published sources (CALM_SOURCES); everything
 * else (which poses, how long, the scripts) is ordinary practice, not a measured claim, and the app says so.
 */
import type { PhotoName } from './images'

export type Side = 'right' | 'left'

export interface Pose {
  id: string
  name: string
  /** Read out when the pose starts. {side} and {other} are filled in for poses done on each side. */
  setup: string
  /** Spoken during the hold, spaced out. */
  cues: string[]
  sides?: boolean
  /** Heart and head below the hips, or a deep fold. */
  inversion?: boolean
  seated?: boolean
}

const P = (id: string, name: string, setup: string, cues: string[], extra: Partial<Pose> = {}): Pose => ({ id, name, setup, cues, ...extra })

export const POSES: Pose[] = [
  P('easy-seat', 'Easy Seat', 'Sit cross-legged on a cushion or a folded blanket. Rest your hands on your knees and let your shoulders drop.',
    ['Lengthen up through the crown of your head.', 'Breathe in through your nose, slow and full.', 'Let each breath out be a little longer than the breath in.']),
  P('cat-cow', 'Cat-Cow', 'Come onto your hands and knees, wrists under shoulders, knees under hips.',
    ['Breathe in, let your belly drop and lift your gaze.', 'Breathe out, round your back and tuck your chin.', 'Move slowly, with your breath.']),
  P('childs-pose', "Child's Pose", 'Sit your hips back toward your heels, knees wide, and walk your hands forward. Rest your forehead down.',
    ['Feel your back widen as you breathe in.', 'Soften your shoulders and your jaw.', 'Put a cushion under your forehead if it does not reach the floor.']),
  P('down-dog', 'Downward Dog', 'From your hands and knees, tuck your toes and lift your hips up and back into an upside-down V.',
    ['Bend your knees as much as you need to keep your back long.', 'Press the floor away with your hands.', 'Let your head hang between your arms.'], { inversion: true }),
  P('low-lunge', 'Low Lunge', 'Step your {side} foot forward between your hands and lower your back knee to the floor. Pad the knee if you need to.',
    ['Keep your front knee over your ankle.', 'Let your hips sink forward gently.', 'Lift your chest and breathe.'], { sides: true }),
  P('cobra', 'Low Cobra', 'Lie on your front with your hands under your shoulders and elbows close to your ribs. Press the tops of your feet down and lift your chest a little.',
    ['Lift with your back muscles; your hands only steady you.', 'Keep your neck long, gaze down and forward.', 'Lower a little if your lower back pinches.']),
  P('mountain', 'Mountain Pose', 'Stand with your feet hip-width apart, arms by your sides, weight even across both feet.',
    ['Soften your knees.', 'Lift your chest and let your shoulders relax.', 'Feel your feet rooted to the floor.']),
  P('forward-fold', 'Standing Forward Fold', 'Breathe out and hinge at your hips to fold forward. Bend your knees generously.',
    ['Let your head and arms hang heavy.', 'Hold opposite elbows if that feels good.', 'Shift your weight a little toward your toes.'], { inversion: true }),
  P('chair-pose', 'Chair Pose', 'Bend your knees and sit your hips back as if onto a chair, arms reaching up.',
    ['Keep your weight in your heels.', 'Draw your belly in gently.', 'Keep breathing; do not hold your breath.']),
  P('warrior-2', 'Warrior Two', 'Step your feet wide. Turn your {side} foot out and bend your {side} knee over your ankle. Reach your arms out to the sides and look over your {side} hand.',
    ['Keep your front knee in line with your middle toes.', 'Sink your hips a little lower.', 'Shoulders soft, arms long.'], { sides: true }),
  P('triangle', 'Triangle', 'From a wide stance with your {side} foot turned out, straighten both legs. Reach forward over your {side} leg, rest your {side} hand on your shin and lift your other arm up.',
    ['Keep both sides of your waist long.', 'Rest your hand higher on your leg if you need to.', 'Turn your chest gently toward the ceiling.'], { sides: true }),
  P('tree', 'Tree Pose', 'Stand on your {other} leg. Place the sole of your {side} foot on your ankle, calf or inner thigh, never on the knee. Bring your hands together at your chest.',
    ['Fix your gaze on one still point.', 'Press your foot and leg into each other.', 'Touch a wall for balance if you need to.'], { sides: true }),
  P('plank', 'Plank', 'From your hands and knees, step your feet back so you make a straight line from head to heels. Lower your knees for an easier version.',
    ['Press the floor away.', 'Keep your hips level and your belly drawn in.', 'Breathe steadily.']),
  P('bridge', 'Bridge', 'Lie on your back with your knees bent and feet flat, hip-width apart. Press into your feet and lift your hips.',
    ['Keep your knees pointing forward.', 'Lift from your hips, not by arching your lower back.', 'Keep your neck relaxed and your head still.']),
  P('seated-fold', 'Seated Forward Fold', 'Sit with your legs straight in front of you. Breathe in to sit tall, then breathe out and hinge forward from your hips.',
    ['Bend your knees if your back rounds a lot.', 'Rest your hands wherever they land.', 'Let each breath out soften you a little further.']),
  P('supine-twist', 'Lying Twist', 'Lie on your back and hug your knees in. Let both knees fall to your {side} and open your arms wide.',
    ['Keep both shoulders heavy on the floor.', 'Put a cushion under your knees if they do not reach.', 'Breathe into your side ribs.'], { sides: true }),
  P('reclined-butterfly', 'Reclined Butterfly', 'Lie on your back, bring the soles of your feet together and let your knees fall open. Support them with cushions if you like.',
    ['Rest one hand on your chest and one on your belly.', 'Let your breath slow down by itself.']),
  P('legs-up', 'Legs Up the Wall', 'Sit side-on to a wall, then swing your legs up it as you lie back. Rest your arms by your sides.',
    ['Let your legs be heavy.', 'Soften your belly with each breath.', 'Bend your knees if the backs of your legs feel tight.'], { inversion: true }),
  P('rest', 'Final Rest', 'Lie on your back, legs long, arms a little away from your body, palms up. Close your eyes.',
    ['Let the floor take your full weight.', 'Nothing to do now. Just breathe.', 'Notice how your body feels.']),
  P('shoulder-rolls', 'Shoulder Rolls', 'Sitting tall, lift your shoulders toward your ears, then roll them back and down. Keep going, slowly.',
    ['Make the circles as big as is comfortable.', 'Breathe in as you lift, out as you lower.'], { seated: true }),
  P('neck-release', 'Seated Neck Release', 'Sitting tall, tip your {side} ear toward your {side} shoulder. Keep the other shoulder heavy.',
    ['Only go as far as a gentle stretch.', 'Breathe into the side of your neck.'], { sides: true, seated: true }),
  P('chair-cat-cow', 'Seated Cat-Cow', 'Sit near the front of a sturdy chair, feet flat, hands on your knees.',
    ['Breathe in, lift your chest and look slightly up.', 'Breathe out, round your back and drop your chin.', 'Move slowly, with your breath.'], { seated: true }),
  P('chair-side-bend', 'Seated Side Bend', 'Sit tall, reach your {other} arm up and lean gently toward your {side}.',
    ['Keep both hips on the seat.', 'Breathe into the long side of your body.'], { sides: true, seated: true }),
  P('chair-twist', 'Seated Twist', 'Sit tall. Place your {other} hand on your {side} knee and turn gently to your {side}, holding the back of the chair.',
    ['Grow taller as you breathe in.', 'Turn a little more as you breathe out, without forcing.'], { sides: true, seated: true }),
  P('seated-march', 'Seated March', 'Sitting tall, lift one knee and then the other, as if marching.',
    ['Swing your arms along with it.', 'Keep your back tall.'], { seated: true }),
  P('ankle-circles', 'Ankle Circles', 'Sitting, lift one foot a little and draw slow circles with it. Halfway through, change feet.',
    ['Circle the other way too.', 'Keep the rest of your body still and relaxed.'], { seated: true }),
  P('chair-fold', 'Seated Fold', 'Sit near the front of the chair with your feet wide. Breathe out and fold forward, letting your arms hang.',
    ['Let your head be heavy.', 'Breathe into your back.'], { seated: true, inversion: true }),
  P('seated-rest', 'Seated Rest', 'Sit back in the chair, feet flat and hands in your lap. Close your eyes if you like.',
    ['Feel your feet on the floor and your back against the chair.', 'Let your breath be slow and easy.'], { seated: true }),
]

export const poseById = (id: string) => POSES.find((p) => p.id === id)

export interface Flow {
  id: string
  name: string
  blurb: string
  level: 'gentle' | 'beginner' | 'intermediate'
  /** [pose, seconds per side] */
  poses: [string, number][]
  photo: PhotoName
}

export const FLOWS: Flow[] = [
  {
    id: 'morning', name: 'Morning Wake-Up', level: 'beginner', photo: 'sunrise-yoga',
    blurb: 'Loosen the spine, open the hips and finish standing tall. Good before breakfast.',
    poses: [['easy-seat', 60], ['cat-cow', 60], ['down-dog', 45], ['low-lunge', 40], ['forward-fold', 40], ['mountain', 30], ['chair-pose', 30], ['warrior-2', 40], ['tree', 30], ['childs-pose', 45], ['rest', 60]],
  },
  {
    id: 'back-hips', name: 'Back & Hips Release', level: 'beginner', photo: 'downdog',
    blurb: 'For stiff backs and long days sitting: slow stretches on the floor.',
    poses: [['cat-cow', 60], ['childs-pose', 60], ['low-lunge', 50], ['cobra', 30], ['bridge', 30], ['reclined-butterfly', 60], ['supine-twist', 45], ['seated-fold', 60], ['legs-up', 90], ['rest', 60]],
  },
  {
    id: 'strength-balance', name: 'Strength & Balance', level: 'intermediate', photo: 'yoga',
    blurb: 'Standing poses held a little longer, with balance work and a plank.',
    poses: [['mountain', 30], ['chair-pose', 40], ['forward-fold', 30], ['plank', 30], ['cobra', 30], ['down-dog', 45], ['warrior-2', 45], ['triangle', 40], ['tree', 45], ['chair-pose', 40], ['bridge', 40], ['supine-twist', 30], ['rest', 60]],
  },
  {
    id: 'bedtime', name: 'Bedtime Wind-Down', level: 'gentle', photo: 'sunrise-yoga',
    blurb: 'Slow, low poses to settle before sleep. No standing.',
    poses: [['childs-pose', 60], ['cat-cow', 45], ['seated-fold', 60], ['reclined-butterfly', 60], ['supine-twist', 45], ['legs-up', 120], ['rest', 120]],
  },
  {
    id: 'chair', name: 'Chair Yoga', level: 'gentle', photo: 'kit',
    blurb: 'Everything on a sturdy chair: kind to knees, wrists and balance.',
    poses: [['shoulder-rolls', 45], ['neck-release', 30], ['chair-cat-cow', 60], ['chair-side-bend', 30], ['chair-twist', 30], ['seated-march', 45], ['ankle-circles', 45], ['chair-fold', 30], ['seated-rest', 60]],
  },
]

export const flowById = (id: string) => FLOWS.find((f) => f.id === id)

export type BreathKind = 'in' | 'sip' | 'hold' | 'out'
/** One part of a breath. `scale` is how full the circle is at its end (0.55 empty to 1 full). */
export interface Phase { kind: BreathKind; sec: number; say: string; scale: number }

export interface Meditation {
  id: string
  name: string
  blurb: string
  kind: 'breath' | 'guided'
  photo: PhotoName
  /** minutes on offer; the first is the default */
  minutes: number[]
  intro: string
  breath?: Phase[]
  /** guided: [line, seconds of quiet after it in the 10-minute version] */
  script?: [string, number][]
  /** a sleep session fades out instead of calling you back */
  sleep?: boolean
  source?: keyof typeof CALM_SOURCES
}

const inn = (sec: number, scale = 1, say = 'Breathe in'): Phase => ({ kind: 'in', sec, say, scale })
const out = (sec: number, say = 'Breathe out'): Phase => ({ kind: 'out', sec, say, scale: 0.55 })
const hold = (sec: number, scale: number): Phase => ({ kind: 'hold', sec, say: 'Hold', scale })

export const MEDITATIONS: Meditation[] = [
  {
    id: 'sigh', name: 'Cyclic Sighing', kind: 'breath', photo: 'dusk-run', minutes: [5, 3, 10], source: 'balban',
    blurb: 'Two breaths in through the nose, one long breath out. Five minutes a day lifted mood in a month-long study.',
    intro: 'This is cyclic sighing. Breathe in through your nose, then take a second short sip of air to fill up completely. Then let it all go in a long, slow breath out through your mouth. Follow the circle and my voice.',
    breath: [inn(2, 0.85), { kind: 'sip', sec: 1, say: 'And a little more', scale: 1 }, out(6, 'Long breath out')],
  },
  {
    id: 'box', name: 'Box Breathing', kind: 'breath', photo: 'focus', minutes: [4, 2, 8],
    blurb: 'In, hold, out, hold, four seconds each. A steady rhythm to focus before a task.',
    intro: 'This is box breathing. Breathe in for four, hold for four, breathe out for four, and hold for four. If holding feels uncomfortable, simply pause without straining.',
    breath: [inn(4), hold(4, 1), out(4), hold(4, 0.55)],
  },
  {
    id: 'slow', name: 'Slow Breathing', kind: 'breath', photo: 'sunrise-yoga', minutes: [5, 3, 10], source: 'zaccaro',
    blurb: 'Six breaths a minute, five seconds in and five out. Slow breathing is linked with calmer heart rhythms.',
    intro: 'We will breathe at about six breaths a minute: five seconds in, five seconds out, through the nose if you can. Let the breath be smooth, not forced.',
    breath: [inn(5), out(5)],
  },
  {
    id: 'unwind', name: 'Longer Breath Out', kind: 'breath', photo: 'empty-gym', minutes: [3, 5, 10],
    blurb: 'Four in, six out. A simple way to wind down after training or a busy day.',
    intro: 'Breathe in for four, and out for six. Letting the breath out take longer than the breath in is one of the simplest ways to slow down.',
    breath: [inn(4), out(6)],
  },
  {
    id: 'body-scan', name: 'Body Scan', kind: 'guided', photo: 'downdog', minutes: [10, 5, 15],
    blurb: 'Move your attention slowly from your feet to your head, noticing without changing anything.',
    intro: 'Welcome to the body scan.',
    script: [
      ['Find a comfortable position, lying down or sitting. Let your eyes close, or rest your gaze on the floor.', 8],
      ['Take three slow breaths, a little deeper than usual.', 15],
      ['Now let your breath find its own pace. There is nothing to change.', 10],
      ['Bring your attention to your feet. Notice any warmth, coolness, pressure or tingling. Just notice.', 25],
      ['Move your attention up into your ankles, shins and calves.', 20],
      ['Your knees and your thighs. If you find tension, let the next breath out soften it.', 25],
      ['Your hips and your lower back. Feel where your body touches the floor or the chair.', 25],
      ['Your belly. Feel it rise as you breathe in, and fall as you breathe out.', 25],
      ['Your chest and your upper back.', 20],
      ['Your hands, your forearms, your upper arms.', 20],
      ['Your shoulders. Let them drop away from your ears.', 20],
      ['Your neck and your jaw. Let your teeth part a little and your tongue rest.', 20],
      ['Your face. Soften around your eyes and your forehead.', 20],
      ['If your mind wanders, that is normal. Notice where it went, and gently come back to the body.', 15],
      ['Now feel your whole body at once, breathing.', 30],
    ],
  },
  {
    id: 'mindful', name: 'Breath Awareness', kind: 'guided', photo: 'focus', minutes: [10, 5, 15],
    blurb: 'Rest your attention on the breath and practise coming back when the mind wanders.',
    intro: 'Welcome. This is a breath awareness meditation.',
    script: [
      ['Sit comfortably, with your back upright but not stiff. Rest your hands in your lap.', 8],
      ['Close your eyes, or let your gaze rest softly on a spot in front of you.', 8],
      ['Notice the breath where you feel it most clearly: at the nose, the chest or the belly.', 20],
      ['You do not need to control it. Just feel each breath come in, and go out.', 30],
      ['If it helps, silently count each breath out, from one to ten, then start again.', 40],
      ['When you notice your mind has wandered, that moment of noticing is the practice. Gently return to the breath.', 45],
      ['Feel the small pause at the end of each breath out.', 40],
      ['Keep resting your attention on the breath.', 60],
      ['Again, if thoughts pull you away, kindly come back.', 50],
    ],
  },
  {
    id: 'sleep', name: 'Sleep Wind-Down', kind: 'guided', photo: 'lift', minutes: [10, 15, 20], sleep: true,
    blurb: 'Lie down, breathe out slowly and let the body grow heavy. The sound fades out at the end.',
    intro: 'Time to wind down for sleep.',
    script: [
      ['Lie down in bed and get comfortable. Turn the screen face down if you like, and just listen.', 8],
      ['We will breathe with a longer breath out. In for four, and out for six.', 30],
      ['Let your feet and legs grow heavy, sinking into the bed.', 25],
      ['Let your hips and lower back sink down.', 20],
      ['Let your belly soften, and your chest rise and fall on its own.', 25],
      ['Let your hands and arms go heavy and still.', 20],
      ['Let your shoulders melt down, and your neck relax into the pillow.', 20],
      ['Soften your jaw, your cheeks, your eyes and your forehead.', 25],
      ['If thoughts about the day come, let them pass like clouds. There is nothing to solve right now.', 35],
      ['Picture a calm place you know well. Notice the light there, the sounds, the temperature.', 45],
      ['Stay there, breathing slowly.', 60],
    ],
  },
]

export const meditationById = (id: string) => MEDITATIONS.find((m) => m.id === id)

export const CALM_SOURCES = {
  balban: {
    short: 'Balban et al., Cell Reports Medicine, 2023',
    text: 'In a month-long randomised study, 5 minutes a day of cyclic sighing improved mood more than the same time of mindfulness meditation, and lowered resting breathing rate. One study, with self-reported mood.',
    url: 'https://pubmed.ncbi.nlm.nih.gov/36630953/',
  },
  zaccaro: {
    short: 'Zaccaro et al., Frontiers in Human Neuroscience, 2018',
    text: 'A systematic review of 15 studies in healthy people linked slow breathing (under 10 breaths a minute) with higher heart rate variability and feeling more relaxed. The authors call the mechanisms still under debate.',
    url: 'https://pubmed.ncbi.nlm.nih.gov/30245619/',
  },
} as const

export const CALM_SAFETY =
  'Move gently and stop if anything hurts. If you are pregnant, or have high blood pressure, glaucoma or a recent injury, skip the poses marked head-down and check with a clinician. If breathing practice makes you light-headed, go back to normal breathing.'
