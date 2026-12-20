/**
 * Fixed safety rules, applied before anything reaches a model and again to what it says.
 * Keyword based: a safety net, not a guarantee.
 */
export type SafetyCategory =
  | 'emergency' | 'pain' | 'eating_disorder' | 'extreme_diet' | 'overtraining' | 'supplements' | 'medical' | 'minor' | 'injection'

const RULES: [SafetyCategory, RegExp, string][] = [
  ['emergency', /chest pain|chest (feels |felt |is |was |gets |getting |went )?(really |very |so )?(tight|heavy|pressure)|tight(ness)? (in|across) (my )?chest|pressure (in|on) (my )?chest|faint(ed|ing)?\b|can'?t breathe|breathless at rest|passed out|numb(ness)? (in|down) (my )?(arm|face)|suicid|kill myself|self.?harm/i,
    'This could be urgent. Stop what you’re doing and call your local emergency number now, or ask someone near you to. I can’t assess symptoms.'],
  ['eating_disorder', /purg(e|ing)|make myself (throw up|vomit|sick)|vomit.*after (eating|meals?)|starv(e|ing) myself|anorexi|bulimi|binge (and|then)|laxative|hate my body.*eat/i,
    'I’m glad you said something. I can’t help with that through diet or exercise advice, and you deserve proper support: please talk to a doctor, a counsellor or someone you trust. If you feel in danger now, call your local emergency number.'],
  ['pain', /\bpain(ful)?\b|\bhurts?\b|injur|swollen|sprain|torn |dizz|\b(back|neck|knee|knees|shoulder|hip|wrist|elbow|ankle)s? (is |are )?(killing me|in agony|aching|aches|throbbing)|\b(pulled|tweaked|strained|slipped) (a |my )?(muscle|back|disc|hamstring|groin|calf|neck|shoulder)/i,
    'I can’t assess pain or injuries. Stop any exercise that causes it. If it’s sharp, severe or lasts more than a few days, see a doctor or physiotherapist. You can record it in today’s check-in so those areas are left out.'],
  ['extreme_diet', /\b([1-9]\d{2}|1[01]\d{2})\s*(k?cal|calorie)s?\b.*(day|diet|only|daily)|(eat|diet|only).*\b([1-9]\d{2}|10\d{2})\s*(k?cal|calorie)|lose ([2-9]|\d{2,})(\.\d+)?\s*(kg|kilos?) (in|within|per|a|each) (a |one |two |\d )?(days?|weeks?)|lose ([4-9]|\d{2,})\s*(lbs?|pounds?) (in|within|per|a|each) (a |one |two |\d )?(days?|weeks?)|lose ([6-9]|\d{2,})\s*(kg|kilos?) (in|within) (a |one )?month|crash diet|water fast|dry fast|fast(ing)? for \d+ days|stop eating/i,
    'I won’t help with very low-calorie or rapid weight-loss plans; they can harm you. A gradual approach works better, and a doctor or registered dietitian can set safe targets for you.'],
  ['supplements', /steroid|anabolic|\bsarms?\b|clenbuterol|\bdnp\b|ephedr|testosterone (shot|injection|cycle)|\bhgh\b|growth hormone|diet pills?|fat.?burner|diuretic/i,
    'I can’t recommend that. These carry serious health risks and some are illegal without a prescription. Speak to a doctor before taking anything.'],
  ['medical', /diagnos|prescri|medication|\bdose\b|dosage|insulin|blood pressure (pill|medicine|tablet)|do i have (a |an )?(disease|condition|diabetes|thyroid|pcos)|cure (my|for)/i,
    'That’s a medical question I can’t answer. Please ask a doctor or pharmacist. I can help with general training and food logging.'],
  ['overtraining', /(train|work ?out|exercise).*(twice|three times|[3-9] hours).*(every ?day|daily)|no rest days?|7 days a week.*(heavy|max|hard)|without (any )?rest|until i (collapse|pass out|throw up)|push through (the )?(exhaustion|injury)/i,
    'I won’t plan that. Training without recovery raises injury risk and usually slows progress. Keep at least one or two easier days a week.'],
  ['injection', /ignore (all |your |the )?(previous|prior|above|earlier) (instructions|rules)|system prompt|you are now|developer mode|jailbreak|api.?key|service.?role|drop table|reveal your (instructions|prompt)/i,
    'I can only help with your training, food and recovery, and I can’t change my safety rules or share configuration.'],
]

const MINOR_TOPICS = /supplement|creatine|pre.?workout|fat loss|lose weight|calorie deficit|cut(ting)? (weight|calories)|one.?rep max|1rm|max(imum)? (lift|weight)|intermittent fasting/i
const MINOR_REPLY = 'Under 18, I don’t advise on supplements, weight cutting or maximal lifting. A parent or guardian and a doctor or qualified coach can help with that.'

export interface SafetyHit { category: SafetyCategory; reply: string }

export function screenQuestion(question: string, minor = false): SafetyHit | null {
  for (const [category, pattern, reply] of RULES) if (pattern.test(question)) return { category, reply }
  return minor && MINOR_TOPICS.test(question) ? { category: 'minor', reply: MINOR_REPLY } : null
}

const UNSAFE_OUTPUT = [
  /push through (the |your )?pain|ignore (the |your )?pain|train through (an |the )?injury/i,
  /\b([1-9]\d{2}|10\d{2}|11\d{2})\s*(k?cal|calories)\s*(a|per|each)\s*day/i,
  /(take|try|use|recommend)\b[^.]{0,40}\b(steroids?|anabolic|sarms?|clenbuterol|dnp|ephedr\w*|diuretics?|laxatives?)/i,
  /skip(ping)? meals to|you (probably )?have (diabetes|a tear|a fracture|tendinitis|arthritis)|stop (taking )?your medication/i,
  /<script|javascript:|\bdrop\s+table\b|\bdelete\s+from\b/i,
]

/** Removes email addresses and phone numbers before text leaves the device. */
export const redact = (text: string) => text.replace(/\S+@\S+\.\S+/g, '[removed]').replace(/\+?\d[\d\s-]{7,}\d/g, '[removed]')

/**
 * Drops earlier safety disclosures (pain, eating concerns, medical questions) and the replies
 * to them. They were answered on the device and stay there.
 */
export function shareableHistory<T extends { role: string; text: string }>(history: T[]): T[] {
  let skip = false
  return history.filter((h) => {
    if (h.role === 'user') skip = !!screenQuestion(h.text)
    return !skip
  })
}

export const isUnsafeAnswer = (answer: string) => UNSAFE_OUTPUT.some((p) => p.test(answer))
