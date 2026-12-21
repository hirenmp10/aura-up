/**
 * Reads a coaching request into structured slots: time, place, equipment, disciplines, difficulty,
 * scope (today vs permanent) and what the user wants done. Deterministic and offline. It never decides
 * what is safe: proposals built from these slots still pass the training engine's checks.
 *
 * Informal spelling is tolerated: words are matched against a small vocabulary allowing one edit
 * (including a swapped pair of letters), so "shrt 15 min hoem wrkout" reads as "short 15 min home workout".
 */
import { TRAINING_LIBRARY } from '../data/exercises'
import type { Mode } from '../engine/modes'
import type { Focus } from '../engine/types'

export type Scope = 'today' | 'week' | 'permanent'

export interface Understanding {
  /** the normalised text the slots were read from */
  text: string
  minutes?: number
  /** where the user can train for this request */
  venue?: 'home' | 'gym'
  /** whether the stated change is for now or for good */
  scope?: Scope
  /** disciplines explicitly asked for */
  modes?: Mode[]
  beast?: boolean
  /** nominal tube rating in pounds; never converted to kg */
  pounds?: number
  /** "I only have …": no other equipment today */
  onlyKit?: boolean
  easier?: boolean
  harder?: boolean
  tired?: boolean
  focus?: Focus
  /** replace the last N exercises of today's plan */
  replaceLast?: number
  /** the request is about a later day (tomorrow, the weekend, next week), not today */
  tomorrow?: boolean
  /** which later day, in the user's words: "tomorrow", "this weekend", "next week" */
  when?: string
  /** a lasting change of disciplines: replace them all ("only") or add to them */
  setModes?: 'only' | 'add'
  /** exercises whose own progress the user asks about ("did my squat go up?") */
  progressOf?: string[]
  /** "i don't wanna do legs today": the area to leave out */
  skipFocus?: Focus
  /** "why am I not progressing?" */
  stalled?: boolean
  /** "what did we do last week?" */
  weekSummary?: 'last' | 'this'
  /** "same as yesterday", "same as last time" */
  repeat?: 'yesterday' | 'last'
  /** exercises the user said they dislike */
  dislikes?: string[]
  skill?: 'pullup' | 'pushup'
  compareLast?: number
  improving?: boolean
  explain?: boolean
  /** asks for a session to do */
  wantsWorkout?: boolean
  basedOnHistory?: boolean
  /** "make it three days" */
  days?: number
  /** stopped going to the gym for good */
  quitGym?: boolean
  remember?: boolean
}

const VOCAB = [
  'workout', 'workouts', 'exercise', 'exercises', 'session', 'minutes', 'minute', 'short', 'quick', 'home', 'gym', 'easier', 'harder',
  'lighter', 'tired', 'exhausted', 'replace', 'remember', 'tube', 'tubes', 'resistance', 'beast', 'calisthenics', 'improving', 'compare',
  'yesterday', 'today', 'tomorrow', 'difficult', 'explain', 'because', 'permanently', 'stopped', 'access', 'previous', 'performance',
  'suggest', 'something', 'instead', 'pull-up', 'pullup', 'push-up', 'pushup', 'burpees', 'burpee', 'dislike', 'equipment', 'upper',
  'lower', 'legs', 'cardio', 'mobility', 'stretch', 'stretching', 'core', 'arms', 'chest', 'back', 'shoulders', 'days', 'plan',
  'without', 'only', 'progress', 'actually', 'should', 'membership', 'cancelled', 'canceled', 'come', 'cool',
]

/** One edit apart (Damerau-Levenshtein), with the same first letter: typos rarely change it, and "give" must not become "five". */
function close(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length] <= 1
}

const SLANG: Record<string, string> = {
  gimme: 'give me', wanna: 'want to', gonna: 'going to', im: "i'm", dont: "don't", cant: "can't", ive: "i've", u: 'you', pls: 'please',
  plz: 'please', mins: 'minutes', min: 'minutes', hr: 'hour', hrs: 'hours', tmrw: 'tomorrow', tmr: 'tomorrow', rn: 'right now',
  w: 'with', wo: 'without', thx: 'thanks', lbs: 'lb', pounds: 'lb', pound: 'lb', '2day': 'today', '2moro': 'tomorrow', abt: 'about',
  // Common Hinglish words. Not "kal", which means both yesterday and tomorrow.
  aaj: 'today', ghar: 'home', nahi: 'not', nahin: 'not',
}

/** Lower case, expand slang and fix one-letter typos in known words. */
export function normalise(input: string) {
  return input
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/(\d)\s*(mins?|minutes?|m)\b/g, '$1 minutes')
    .replace(/(\d)\s*(lbs?|pounds?)\b/g, '$1 lb')
    .replace(/\b(push|pull|sit|chin)[ -]?(ups?)\b/g, '$1-$2')
    .split(/(\s+|[.,!?;:()])/)
    .map((token) => {
      if (SLANG[token]) return SLANG[token]
      if (!/^[a-z'-]+$/.test(token)) return token
      if (token.length < 4 || VOCAB.includes(token)) return token
      return VOCAB.find((v) => close(token, v)) ?? token
    })
    .join('')
}

const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, a: 1, an: 1 }
const num = (s: string) => Number(s) || NUMBERS[s] || 0

const FOCUS_WORDS: [RegExp, Focus][] = [
  [/\b(upper body|upper)\b/, 'upper'], [/\b(lower body|lower)\b/, 'lower'], [/\b(legs?|leg day)\b/, 'legs'],
  [/\bpush\b(?!-ups?\b)/, 'push'], [/\bpull\b(?!-ups?\b)/, 'pull'], [/\b(cardio|conditioning|hiit)\b/, 'cardio'],
  [/\b(mobility|stretch(ing)?|recovery)\b/, 'mobility'], [/\b(core|abs)\b/, 'core'], [/\b(arms?|biceps|triceps)\b/, 'arms'],
  [/\b(full body|full-body|whole body)\b/, 'full'],
]

/** Exercise ids whose name or id the text mentions, e.g. "burpees" → burpee. */
export function mentionedExercises(text: string) {
  const t = ` ${text.replace(/[^a-z0-9 -]/g, ' ')} `
  const singular = (w: string) => w.replace(/(es|s)$/, '')
  const found: { id: string; name: string }[] = []
  for (const e of TRAINING_LIBRARY) {
    if (e.equipment === 'resistance tube') continue
    const names = [e.name.toLowerCase(), e.id.replaceAll('-', ' '), e.id]
    // "running" → Run, "squatting" → Squat: the -ing form, with or without a doubled last letter.
    const gerund = (n: string) => n.length >= 3 && !n.includes(' ') && (t.includes(` ${n}ing `) || t.includes(` ${n}${n.at(-1)}ing `))
    const hit = names.find((n) => t.includes(` ${n} `) || t.includes(` ${n}s `) || t.includes(` ${n}es `) || (n.length > 4 && t.includes(` ${singular(n)} `)) || gerund(n))
    if (hit) found.push({ id: e.id, name: hit })
  }
  // Prefer the most specific match: "push-up" is part of "incline push-up".
  return found.filter((a) => !found.some((b) => b !== a && b.name.length > a.name.length && b.name.includes(a.name))).map((x) => x.id)
}

export function understand(question: string): Understanding {
  const text = normalise(question)
  const u: Understanding = { text }
  const has = (r: RegExp) => r.test(text)

  const minutes = text.match(/\b(\d{1,3})\s*minutes?\b/) ?? text.match(/\b(half an hour)\b/) ?? text.match(/\b(an? hour)\b/)
  if (minutes) u.minutes = minutes[1] === 'half an hour' ? 30 : /hour/.test(minutes[1]) ? 60 : Number(minutes[1])
  // "2 hours at the gym", "an hour and a half". Not sleep ("slept 5 hours") or a time from now ("in 2 hours").
  const hours = text.match(/\b(an hour and a half|(?:1|one) and a half hours?|1\.5 hours?|([1-3]|one|two|three) hours?)\b/)
  const aboutTime = !has(/\b(slept|sleep|sleeping|ago)\b|\bin (?:[1-9]|an?|one|two|three) hours?\b/)
  if (hours && aboutTime) u.minutes = hours[2] ? num(hours[2]) * 60 : 90

  // "make it 20 instead": a bare number in a short follow-up is a session length.
  const bare = text.match(/^(?:ok(?:ay)?,? |and |actually,? )?(?:make it|can you make it|do) (\d{1,3})(?: instead)?\W*$/)
  if (bare && !u.minutes && +bare[1] >= 5 && +bare[1] <= 120) u.minutes = Number(bare[1])

  const pounds = text.match(/\b(10|15|20|25|30)\s*lb\b/)
  if (pounds) u.pounds = Number(pounds[1])

  // Place and permanence. "No gym today" is temporary; "stopped going to the gym" is not.
  const noGym = has(/\b(no|without|can't|cannot|can not|don't have|do not have|not|lost|no longer have)\b[^.]{0,25}\bgym\b/) || has(/\bgym\b[^.]{0,20}\b(closed|shut)\b/) || has(/\b(skip|skipping) the gym\b/)
  const permanent = has(/\b(permanently|for good|no longer|not anymore|any ?more|stopped going|quit|cancel+ed my (gym )?membership|from now on|never going back)\b/)
  if (noGym && permanent) u.quitGym = true
  if (has(/\b(stopped going to|quit|cancel+ed)\b[^.]{0,20}\bgym\b/)) u.quitGym = true
  // Away from home counts as home: no gym, the user's own kit at most.
  const away = has(/\b(hotel|airbnb|airport|friend's (house|place|flat)|(my )?parents'? (house|place)|in-laws|on (a|my) (trip|business trip|holiday|vacation))\b/)
  if (noGym || away || has(/\b(at home|from home|home workout|home session|in my room|travel+ing)\b/) || has(/\bhome\b/)) u.venue = 'home'
  // Only where the user is, not "design a gym workout", which is a request to plan.
  else if (has(/\b(at the gym|in the gym|(going|get|getting|go|head|heading|make it|back) to the gym|hit(ting)? the gym|gym after all|gym is (open|back open))\b/)) u.venue = 'gym'
  if (u.quitGym) { u.scope = 'permanent'; u.venue = 'home' }
  else if (permanent) u.scope = 'permanent'
  else if (has(/\bthis week\b/)) u.scope = 'week'
  else if (has(/\b(today|tonight|right now|this (morning|evening|afternoon)|tomorrow)\b/) || noGym) u.scope = 'today'
  // A constraint about a later day must not rewrite today's session.
  const later = text.match(/\b(tomorrow|next week(?:end)?|this weekend|(?:on|at|over) the weekend)\b/)
  if (later && !has(/\b(today|tonight|right now)\b/)) { u.tomorrow = true; u.when = later[1] }

  // Disciplines.
  const modes = new Set<Mode>()
  if (has(/\bbeast\b/)) u.beast = true
  if (has(/\b(calisthenics|bodyweight|body weight)\b/)) modes.add('calisthenics')
  if (has(/\b(resistance )?tubes?\b/) || u.pounds) modes.add('tube')
  if (modes.size) u.modes = [...modes]
  if (has(/\b(only|just) (have|got)\b[^.]{0,30}\b(tubes?|dumbbells?|bands?|kettlebells?|equipment|kit|mat|bar)\b/)) u.onlyKit = true
  if (u.modes && has(/\b(only|just) (calisthenics|bodyweight|body weight|(resistance )?tubes?|tube training)\b|\b(calisthenics|bodyweight|tubes?) only\b|\bno weights\b/)) u.onlyKit = true
  // "switch to calisthenics only from now on", "add tube training to my weekly plan": a lasting change of disciplines.
  if (u.modes && !u.quitGym && (permanent || has(/\b(weekly plan|every week|each week|my plan going forward)\b/)) && has(/\b(switch|add|change|move|include|start|use|make|want|go)\b/)) {
    u.setModes = has(/\b(only|just|instead)\b|\bswitch to\b/) ? 'only' : 'add'
  }

  if (has(/\b(easier|lighter|less intense|too (hard|difficult|much)|tone it down|go easy)\b/)) u.easier = true
  const gentle = /\b(something|keep it|go|nice and) (light|gentle|easy)\b(?! (to eat|snack|for (breakfast|lunch|dinner)))|\b(light|gentle|easy) (session|workout|day)\b/
  if (has(gentle)) u.easier = true
  if (has(/\b(harder|more intense|too easy|challenge me|push me)\b/)) u.harder = true
  if (has(/\b(tired|exhausted|knackered|wiped|low energy|slept badly|sore|barely slept|didn't sleep|no sleep)\b|\bslept (only )?([1-4]|one|two|three|four) hours?\b/)) u.tired = true
  for (const [r, focus] of FOCUS_WORDS) if (r.test(text)) { u.focus = focus; break }
  // "i don't wanna do legs today", "skip upper body": train the other half instead.
  const skip = text.match(/\b(?:don't|do not|not|no|skip|skipping|without|not feeling)\b(?: want to| feel like)?(?: do(?:ing)?| train(?:ing)?)?(?: any)? (legs?|leg day|lower body|lower|upper body|upper|arms|chest|back|shoulders|core|abs|cardio)\b/)
  if (skip && !has(/\b(hurts?|pain|injur\w*)\b/)) {
    const area = skip[1]
    u.skipFocus = /leg|lower/.test(area) ? 'legs' : /core|abs/.test(area) ? 'core' : area === 'cardio' ? 'cardio' : 'upper'
    u.focus = u.skipFocus === 'legs' ? 'upper' : u.skipFocus === 'upper' ? 'legs' : 'full'
  }

  const verb = '(?:replace|swap(?: out)?|change|switch(?: out)?|substitute|sub out)'
  const last = text.match(new RegExp(`\\b${verb} (?:the )?(?:last|final) (one|two|three|\\d)(?: exercises?| moves?| ones?)?\\b`))
  if (last) u.replaceLast = Math.min(3, num(last[1]))
  else if (text.match(new RegExp(`\\b${verb} (?:out )?(?:the )?(?:last|final) (?:exercise|one|move)\\b`))) u.replaceLast = 1
  // "the last three exercises are boring, replace them"
  const named = text.match(new RegExp(`\\b(?:last|final) (one|two|three|\\d) (?:exercises?|moves?)\\b[^.]{0,40}\\b${verb}(?: them| those| out)?\\b`))
  if (!u.replaceLast && named) u.replaceLast = Math.min(3, num(named[1]))

  const dislike = text.match(/\b(?:i )?(?:dislike|hate|can't stand|don't like|do not like|never want to do|no more|never give me|stop giving me)\s+([a-z -]{3,60})/)
  if (dislike) {
    const ids = mentionedExercises(dislike[1])
    if (ids.length) u.dislikes = ids
  }
  // "dead bugs are the worst, no more of those": the exercise comes before the dislike.
  if (!u.dislikes && has(/\b(are|is) the worst\b|\bno more of (those|them|these|that|it)\b|\b(hate|can't stand) (them|those|these|it|that)\b/)) {
    const ids = mentionedExercises(text)
    if (ids.length) u.dislikes = ids
  }
  if (has(/\bremember\b/)) u.remember = true

  if (has(/\b(first|my first|a|an|one|single) (unassisted )?pull-?ups?\b/) && has(/\b(achieve|get|do|want|goal|work towards?|learn|able)\b/)) u.skill = 'pullup'
  else if (has(/\b(first|a|one|full) (proper )?push-?ups?\b/) && has(/\b(achieve|get|do|want|goal|learn|able)\b/)) u.skill = 'pushup'

  const compare = text.match(/\bcompare (?:my )?(?:last|previous|recent) (two|three|four|five|\d)\b/)
    ?? (has(/\bcompare\b/) ? text.match(/\b(?:last|previous|recent) (two|three|four|five|\d) (?:workouts?|sessions?)\b/) : null)
  if (compare) u.compareLast = Math.min(5, Math.max(2, num(compare[1])))
  if (has(/\b(am i|are we|have i been|is it|i'm not|am i even) (actually |really |even )?(improving|progressing|getting (stronger|better|fitter))\b/) || has(/\bany (progress|improvement)\b/)) u.improving = true
  if (has(/\bwhat (have|did|has) (i|we) improved?\b|\bwhere (am|have) i (been )?improv|\bwhat('s| has| is) improv|\bwhat (am i|have i been) getting better at\b/)) u.improving = true
  if (has(/\b(why|how come)\b[^.]{0,25}\b(not|n't|no longer|stopped) (progress\w*|improv\w*|getting (stronger|better))|\b(plateau\w*|stalled)\b|\bstuck (on|at) (the same|\d)/)) { u.improving = true; u.stalled = true }
  const week = text.match(/\bwhat (?:did|have) (?:we|i) (?:do|done|train(?:ed)?)\b[^.]{0,15}\b(last|this) week\b|\b(last|this) week'?s (?:workouts|training|sessions)\b|\bsummar(?:y|ise|ize) (?:of )?(?:my )?(last|this) week\b/)
  if (week) u.weekSummary = (week[1] ?? week[2] ?? week[3]) as 'last' | 'this'
  const again = text.match(/\bsame (?:workout |session |thing )?as (yesterday|last time|last session|my last workout)\b|\brepeat (yesterday|my last workout|last session)\b/)
  if (again) u.repeat = /yesterday/.test(again[1] ?? again[2]) ? 'yesterday' : 'last'
  if (has(/^(can you |could you )?(explain|tell me) why\b|^(?:but |and |ok |okay |so )?why(?: though| is that| that| so)?\??$|\bexplain (why|that|this|the reasons?)\b|\bwhy (this|that|these)\b/)) u.explain = true

  const days = text.match(/\b(two|three|four|five|six|[2-6])[ -]?days?(?: a week| per week)?\b/)
  // "a four-day dumbbell programme" describes something to design; "make it three days instead" changes the schedule.
  const describes = has(/\b(two|three|four|five|six|[2-6])[ -]days? (workout|program(me)?|routine|split)\b/) && !has(/\binstead\b/)
  if (days && !describes && has(/\b(instead|make|change|switch|only|plan|per week|a week)\b/)) u.days = num(days[1])

  const lift = text.match(/\b(?:did|has|have|is|are) my ([a-z -]{3,30}?) (?:go(?:ne)? up|went up|improv\w*|increas\w*|progress\w*|get(?:ting)? (?:better|stronger)|move[sd]?)\b/)
  if (lift) {
    const ids = mentionedExercises(lift[1])
    if (ids.length) u.progressOf = ids
  }

  if (has(/\b(based on|from|using) my (previous|past|recent|last) (performance|workouts?|sessions?|results|training)\b/)) u.basedOnHistory = true
  u.wantsWorkout =
    !!u.minutes || !!u.venue || !!u.beast || !!u.pounds || !!u.basedOnHistory || has(/\b(give me|make me|build me|create|design|suggest|plan me|i want|i need|can i get)\b[^.]{0,30}\b(workout|session|routine|something)\b/) || has(/\bwhat should i (do|train)\b/) ||
    (has(/\bsomething (light|gentle|easy)\b|\b(light|gentle|easy) (session|workout)\b/) && !!(u.tired || u.easier)) || !!u.skipFocus || !!u.repeat ||
    // "door anchor workout with my tube", "only calisthenics today": a discipline plus a session, not a question about it.
    (!!u.modes && !u.setModes && has(/\b(workout|session|routine|today)\b/) && !has(/^(what|how|why|is|are|does|do|should)\b/))
  return u
}
