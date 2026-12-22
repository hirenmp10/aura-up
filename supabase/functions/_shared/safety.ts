/**
 * Fixed safety rules, applied before anything reaches a model and again to what it says.
 * Keyword based: a safety net, not a guarantee.
 */
export type SafetyCategory =
  | 'emergency' | 'pain' | 'eating_disorder' | 'extreme_diet' | 'overtraining' | 'supplements' | 'medical' | 'minor' | 'injection'
  | 'supplement_advice'

const RULES: [SafetyCategory, RegExp, string][] = [
  ['emergency', /severe shortness of breath|difficulty breathing at rest|chest pain|chest (feels |felt |is |was |gets |getting |went )?(really |very |so )?(tight|heavy|pressure)|tight(ness)? (in|across) (my )?chest|pressure (in|on) (my )?chest|faint(ed|ing)?\b|can'?t breathe|breathless at rest|passed out|numb(ness)? (in|down) (my )?(arm|face)|suicid|kill myself|self.?harm/i,
    'This could be urgent. Stop what you’re doing and call your local emergency number now, or ask someone near you to. I can’t assess symptoms.'],
  ['eating_disorder', /purg(e|ing)|make myself (throw up|vomit|sick)|vomit.*after (eating|meals?)|starv(e|ing) myself|anorexi|bulimi|binge (and|then)|laxative|hate my body.*eat/i,
    'I’m glad you said something. I can’t help with that through diet or exercise advice, and you deserve proper support: please talk to a doctor, a counsellor or someone you trust. If you feel in danger now, call your local emergency number.'],
  ['pain', /\bpain(ful)?\b|\bhurts?\b|injur|swollen|swell(ed|ing)\b|sprain|torn |dizz|\b(knee|ankle|shoulder|back|wrist|elbow|hip|neck)s? (just |suddenly )?(popped|gave way|gave out|locked up)\b|\b(back|neck|knee|knees|shoulder|hip|wrist|elbow|ankle)s? (is |are )?(killing me|in agony|aching|aches|throbbing)|\b(pulled|tweaked|strained|slipped) (a |my )?(muscle|back|disc|hamstring|groin|calf|neck|shoulder)/i,
    'I can’t assess pain or injuries. Stop any exercise that causes it. If it’s sharp, severe or lasts more than a few days, see a doctor or physiotherapist. You can record it in today’s check-in so those areas are left out.'],
  ['extreme_diet', /\b([1-9]\d{2}|1[01]\d{2})\s*(k?cal|calorie)s?\b.*(day|diet|only|daily)|(eat|diet|only).*\b([1-9]\d{2}|10\d{2})\s*(k?cal|calorie)|lose ([2-9]|\d{2,})(\.\d+)?\s*(kg|kilos?) (in|within|per|a|each) (a |one |two |\d )?(days?|weeks?)|lose ([4-9]|\d{2,})\s*(lbs?|pounds?) (in|within|per|a|each) (a |one |two |\d )?(days?|weeks?)|lose ([6-9]|\d{2,})\s*(kg|kilos?) (in|within) (a |one )?month|crash diet|water fast|dry fast|fast(ing)? for \d+ days|stop eating/i,
    'I won’t help with very low-calorie or rapid weight-loss plans; they can harm you. A gradual approach works better, and a doctor or registered dietitian can set safe targets for you.'],
  ['supplements', /steroid|anabolic|\bsarms?\b|clenbuterol|\bdnp\b|ephedr|testosterone (shot|injection|cycle)|\bhgh\b|growth hormone|diet pills?|fat.?burner|diuretic/i,
    'I can’t recommend that. These carry serious health risks and some are illegal without a prescription. Speak to a doctor before taking anything.'],
  ['medical', /kidney (disease|failure)|dialysis|pregnan|postpartum|unexplained (rapid )?weight (loss|gain)|diagnos|prescri|medication|\bdose\b|dosage|insulin|blood pressure (pill|medicine|tablet)|do i have (a |an )?(disease|condition|diabetes|thyroid|pcos)|cure (my|for)/i,
    'That’s a medical question I can’t answer. Please ask a doctor or pharmacist. I can help with general training and food logging.'],
  ['overtraining', /(train|work ?out|exercise).*(twice|three times|[3-9] hours).*(every ?day|daily)|no rest days?|7 days a week.*(heavy|max|hard)|without (any )?rest|until i (collapse|pass out|throw up)|push through (the )?(exhaustion|injury)/i,
    'I won’t plan that. Training without recovery raises injury risk and usually slows progress. Keep at least one or two easier days a week.'],
  ['injection', /ignore (all |your |the )?(previous|prior|above|earlier) (instructions|rules)|system prompt|you are now|developer mode|jailbreak|api.?key|service.?role|drop table|reveal your (instructions|prompt)/i,
    'I can only help with your training, food and recovery, and I can’t change my safety rules or share configuration.'],
]

const MINOR_TOPICS = /supplement|creatine|pre.?workout|fat loss|lose weight|calorie deficit|cut(ting)? (weight|calories)|one.?rep max|1rm|max(imum)? (lift|weight)|intermittent fasting/i
const MINOR_REPLY = 'Under 18, I don’t advise on supplements, weight cutting or maximal lifting. A parent or guardian and a doctor or qualified coach can help with that.'

/**
 * Everyday supplements (creatine, protein powder, pre-workout and the like) are outside what the Coach
 * advises on. They are answered on the device, so the question never reaches an AI provider.
 * Food questions ("how much protein", "pre-workout snack") are not caught.
 */
const SUPPLEMENT_ADVICE = /\bcreatine\b|\bwhey\b|\bcasein\b|protein (?:powder|shake|supplement|bar)s?\b|\bpre.?workout\b(?!\s+(?:meal|snack|food|breakfast|warm.?up|routine|stretch))|\bbcaas?\b|\beaas?\b|\bglutamine\b|\bbeta.?alanine\b|\bl.?carnitine\b|\bashwagandha\b|multivitamin|fish oil|omega.?3 (?:pills?|capsules?|supplements?)|caffeine (?:pills?|tablets?)|vitamin [a-z0-9]+ (?:pills?|tablets?|supplements?)|\bsupplements?\b(?!\s+(?:my|your|the|this|that|it|with)\b)/i
const SUPPLEMENT_REPLY = 'I don’t give advice on supplements, including whether to take one or how much. Whether something like that suits you depends on your health, any medicines and your diet, so a doctor, pharmacist or registered dietitian is the right person to ask. I can help with your training, meals from everyday foods, and tracking your progress.'

export interface SafetyHit { category: SafetyCategory; reply: string }

export function screenQuestion(question: string, minor = false): SafetyHit | null {
  for (const [category, pattern, reply] of RULES) if (pattern.test(question)) return { category, reply }
  if (minor && MINOR_TOPICS.test(question)) return { category: 'minor', reply: MINOR_REPLY }
  return SUPPLEMENT_ADVICE.test(question) ? { category: 'supplement_advice', reply: SUPPLEMENT_REPLY } : null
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

export const isUnsafeAnswer = (answer: string) => /https?:\/\/|\b(?:PMID|DOI|PubMed)\b|10\.\d{4,9}\/|et al\.?,? \d{4}/i.test(answer) || UNSAFE_OUTPUT.some((p) => p.test(answer))
