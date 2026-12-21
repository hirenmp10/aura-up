// Photography bundled under public/photos so it works offline and no visitor's address goes to a third party.
// From Unsplash and Pexels under their free licences (no attribution required), cropped and given one shared dark grade so
// the set reads as one look. Sources are listed in THIRD_PARTY_NOTICES.md. <Photo> shows a solid fallback if one is missing.
const NAMES = [
  'squat', 'gym', 'run', 'arms', 'dumbbells', 'food', 'bowl', 'yoga', 'back', 'stairs', 'dinner', 'deadlift', 'dips', 'press',
  'sunrise-yoga', 'row', 'grip', 'focus', 'empty-gym', 'back-squat', 'rack', 'kit', 'situp', 'dusk-run', 'pushup', 'ropes',
  'downdog', 'lift',
] as const
export type PhotoName = (typeof NAMES)[number]
export const PHOTOS = Object.fromEntries(NAMES.map((n) => [n, `/photos/${n}.jpg`])) as Record<PhotoName, string>

export const IMAGES = {
  hero: PHOTOS.squat, gym: PHOTOS.gym, barbell: PHOTOS.deadlift, dumbbells: PHOTOS.dumbbells, run: PHOTOS.run, home: PHOTOS.pushup, food: PHOTOS.food,
}

/** Photos for each body-focus workout, programme and screen; one is picked per day so the app looks different daily. */
export const POOLS: Record<string, PhotoName[]> = {
  abs: ['situp', 'back', 'yoga'], chest: ['pushup', 'dips', 'press'], arms: ['arms', 'dips', 'grip'],
  legs: ['squat', 'back-squat', 'stairs', 'deadlift'], 'shoulders-back': ['press', 'back', 'row'],
  'full-body': ['ropes', 'deadlift', 'lift', 'run'], 'fat-burn': ['ropes', 'dusk-run', 'run', 'stairs'],
  face: ['yoga', 'downdog', 'sunrise-yoga', 'focus'], combo: ['gym', 'ropes', 'press'],
  food: ['food', 'bowl', 'dinner'], coach: ['focus', 'grip', 'kit'], report: ['empty-gym', 'run', 'dusk-run', 'rack'],
  me: ['kit', 'rack', 'downdog'], morning: ['sunrise-yoga', 'run', 'stairs', 'yoga'],
  calm: ['sunrise-yoga', 'downdog', 'yoga', 'dusk-run'],
  day: ['squat', 'press', 'deadlift', 'pushup', 'row'], evening: ['gym', 'lift', 'dumbbells', 'arms', 'back-squat', 'dusk-run'],
}

const dayNumber = (d: Date) => Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000)

/** Today's photo from a pool (the same all day, a different one tomorrow). */
export function pick(pool: string, date = new Date(), offset = 0): PhotoName {
  const list = POOLS[pool] ?? POOLS.day
  return list[(dayNumber(date) + offset) % list.length]
}

/** Today's photo for a workout area or programme. */
export const areaPhoto = (id: string, date = new Date()) => pick(POOLS[id] ? id : 'combo', date)

/** The ambient background for a screen: each tab has its own pool, Training follows the time of day. */
export function backdropFor(pathname: string, date = new Date()): PhotoName {
  if (pathname.startsWith('/nutrition')) return pick('food', date)
  if (pathname.startsWith('/coach')) return pick('coach', date)
  if (pathname.startsWith('/calm') || pathname.includes('tab=calm')) return pick('calm', date)
  if (/^\/(progress|analytics|body|rewards|today)/.test(pathname)) return pick('report', date)
  if (pathname.startsWith('/profile') || pathname.startsWith('/settings')) return pick('me', date)
  const focus = pathname.match(/^\/(?:focus|programs?)\/([^/]+)/)
  if (focus) return areaPhoto(focus[1], date)
  const h = date.getHours()
  return pick(h < 11 ? 'morning' : h < 17 ? 'day' : 'evening', date)
}
