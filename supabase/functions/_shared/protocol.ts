/**
 * The contract between the app and the AI gateway. No imports, so the same file runs
 * in the browser and in the Edge Function. Everything from outside is validated here.
 */
export const CONSENT_VERSION = 1
export const MAX_QUESTION = 500
export const MAX_ANSWER = 2000
export const MAX_HISTORY = 8
export const MAX_CONTEXT_CHARS = 8000
export const MAX_BODY_BYTES = 32_000
export const MAX_ACTIONS = 3

export const FOCUSES = ['full', 'upper', 'lower', 'push', 'pull', 'legs', 'cardio', 'mobility', 'arms', 'core'] as const
export const SLOTS = ['Breakfast', 'Lunch', 'Snack', 'Dinner'] as const
export const MODES = ['home', 'gym', 'calisthenics', 'tube'] as const
export const VENUES = ['home', 'gym'] as const
export const TUBE_RATINGS = [10, 15, 20, 25, 30] as const

/** Everything the coach may propose. None of these runs without the user confirming it. */
export type AiAction =
  | { type: 'custom_workout'; focus: (typeof FOCUSES)[number]; minutes: number; venue?: (typeof VENUES)[number]; modes?: (typeof MODES)[number][]; pounds?: number; easier?: boolean }
  | { type: 'replace_last'; count: number }
  | { type: 'avoid_exercise'; exerciseId: string }
  | { type: 'set_modes'; modes: (typeof MODES)[number][] }
  | { type: 'set_days'; days: number }
  | { type:'plan_week'; pattern:'weekend_gym'|'home_tubes'|'saturday_home'; minutes:number }
  | { type: 'ease_recent'; when: 'last' | 'yesterday'; scope: 'final_two' | 'flagged' }
  | { type: 'tube_session'; pounds: number; minutes: number }
  | { type: 'generate_workout'; focus: (typeof FOCUSES)[number]; minutes: number }
  | { type: 'modify_today'; change: 'easier' | 'no_equipment' }
  | { type: 'replace_exercise'; exerciseId: string; replacementId?: string }
  | { type: 'reschedule'; from: string; to: string }
  | { type: 'adjust_duration'; minutes: number }
  | { type: 'recovery_session'; minutes: number }
  | { type: 'meal_alternative'; slot: (typeof SLOTS)[number] }
  | { type: 'shopping_list' }
  | { type: 'log_food'; meal: (typeof SLOTS)[number]; items: { foodId: string; servings: number }[] }
  | { type: 'weekly_report' }
  | { type: 'explain_progress' }
  | { type: 'remember'; text: string }

export interface ChatTurn { role: 'user' | 'coach'; text: string }
export interface CoachRequest { version: 1; question: string; history: ChatTurn[]; context: Record<string, unknown> }
export interface CoachResponse { version: 1; text: string; actions: AiAction[]; followUps: string[] }

type Check = (v: unknown) => boolean
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (max: number): Check => (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= max
const id: Check = (v) => typeof v === 'string' && /^[a-z0-9_-]{1,60}$/i.test(v)
const date: Check = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const between = (min: number, max: number): Check => (v) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const oneOf = (list: readonly string[]): Check => (v) => list.includes(v as string)
const optional = (c: Check): Check => (v) => v === undefined || v === null || c(v)
const items: Check = (v) =>
  Array.isArray(v) && v.length > 0 && v.length <= 10 &&
  v.every((i) => isObject(i) && Object.keys(i).length === 2 && id(i.foodId) && between(0.25, 10)(i.servings))

const modeList: Check = (v) => Array.isArray(v) && v.length > 0 && v.length <= MODES.length && new Set(v).size === v.length && v.every(oneOf(MODES))
const SHAPES: Record<AiAction['type'], Record<string, Check>> = {
  custom_workout: {
    focus: oneOf(FOCUSES), minutes: (v) => Number.isInteger(v) && between(10, 120)(v), venue: optional(oneOf(VENUES)), modes: optional(modeList),
    pounds: optional((v) => (TUBE_RATINGS as readonly unknown[]).includes(v)), easier: optional((v) => typeof v === 'boolean'),
  },
  replace_last: { count: (v) => Number.isInteger(v) && between(1, 3)(v) },
  avoid_exercise: { exerciseId: id },
  set_modes: { modes: modeList },
  set_days: { days: (v) => Number.isInteger(v) && between(2, 6)(v) },
  plan_week: { pattern:oneOf(['weekend_gym','home_tubes','saturday_home']), minutes:v=>Number.isInteger(v) && between(10,120)(v) },
  ease_recent: { when: oneOf(['last','yesterday']), scope: oneOf(['final_two','flagged']) },
  tube_session: { pounds: v => typeof v === 'number' && [10,15,20,25,30].includes(v), minutes: v => Number.isInteger(v) && between(10,120)(v) },
  generate_workout: { focus: oneOf(FOCUSES), minutes: between(10, 120) },
  modify_today: { change: oneOf(['easier', 'no_equipment']) },
  replace_exercise: { exerciseId: id, replacementId: optional(id) },
  reschedule: { from: date, to: date },
  adjust_duration: { minutes: between(10, 120) },
  recovery_session: { minutes: between(10, 60) },
  meal_alternative: { slot: oneOf(SLOTS) },
  shopping_list: {},
  log_food: { meal: oneOf(SLOTS), items },
  weekly_report: {},
  explain_progress: {},
  remember: { text: text(200) },
}

export const ACTION_TYPES = Object.keys(SHAPES) as AiAction['type'][]

/** null unless it is exactly a known action: unknown fields are rejected, not ignored. */
export function parseAction(v: unknown): AiAction | null {
  if (!isObject(v) || typeof v.type !== 'string' || !Object.hasOwn(SHAPES, v.type)) return null
  const shape = SHAPES[v.type as AiAction['type']]
  if (Object.keys(v).some((k) => k !== 'type' && !Object.hasOwn(shape, k))) return null
  if (!Object.entries(shape).every(([k, check]) => check(v[k]))) return null
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null)) as unknown as AiAction
}

/** One invalid part rejects the whole response. */
export function parseResponse(v: unknown): CoachResponse | null {
  if (!isObject(v) || v.version !== 1 || !text(MAX_ANSWER)(v.text)) return null
  const rawActions = v.actions ?? []
  const rawFollowUps = v.followUps ?? []
  if (!Array.isArray(rawActions) || rawActions.length > MAX_ACTIONS) return null
  if (!Array.isArray(rawFollowUps) || rawFollowUps.length > 3 || !rawFollowUps.every(text(120))) return null
  const actions = rawActions.map(parseAction)
  if (actions.some((a) => !a)) return null
  return { version: 1, text: (v.text as string).trim(), actions: actions as AiAction[], followUps: rawFollowUps as string[] }
}

export const CONTEXT_KEYS = [
  'personalised', 'today', 'profile', 'limits', 'schedule', 'todaySession', 'upcoming', 'recentWorkouts', 'performance',
  'records', 'readiness', 'recovery', 'nutrition', 'weightTrend', 'adjustments', 'memory',
  // What the app understood from the question and the change it has already validated, so the model explains rather than invents.
  'request', 'draft',
]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The id of the request to stop, from exactly `{ version: 1, cancel: <uuid> }`; otherwise null. */
export function parseCancel(v: unknown): string | null {
  if (!isObject(v) || v.version !== 1 || typeof v.cancel !== 'string' || !UUID.test(v.cancel)) return null
  return Object.keys(v).length === 2 ? v.cancel.toLowerCase() : null
}

/** `requestId` is optional: it lets the user stop this request later (see parseCancel). */
export function parseRequest(v: unknown): (CoachRequest & { requestId?: string }) | null {
  if (!isObject(v) || v.version !== 1 || !text(MAX_QUESTION)(v.question)) return null
  if (Object.keys(v).some((k) => !['version', 'question', 'history', 'context', 'requestId'].includes(k))) return null
  if (v.requestId !== undefined && (typeof v.requestId !== 'string' || !UUID.test(v.requestId))) return null
  const { history, context } = v
  if (!Array.isArray(history) || history.length > MAX_HISTORY) return null
  if (!history.every((h) => isObject(h) && (h.role === 'user' || h.role === 'coach') && text(MAX_ANSWER)(h.text))) return null
  if (!isObject(context) || Object.keys(context).some((k) => !CONTEXT_KEYS.includes(k))) return null
  if (JSON.stringify(context).length > MAX_CONTEXT_CHARS) return null
  const requestId = typeof v.requestId === 'string' ? { requestId: v.requestId.toLowerCase() } : {}
  return { version: 1, question: (v.question as string).trim(), history: history.map((h) => ({ role: h.role, text: h.text })) as ChatTurn[], context, ...requestId }
}
