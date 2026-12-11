/**
 * The coach: safety rules first, then the offline rule-based coach, then (only when a provider
 * is connected and the user consented) an external AI for questions the rules don't cover.
 * Any failure falls back to the offline answer and says so.
 */
import { CONSENT_VERSION, MAX_ANSWER, MAX_HISTORY, MAX_QUESTION, parseResponse, type AiAction, type ChatTurn, type CoachRequest } from '../../supabase/functions/_shared/protocol'
import { isUnsafeAnswer, redact, screenQuestion, shareableHistory } from '../../supabase/functions/_shared/safety'
import { coachReply, detectIntent, type CoachReply, type CoachState } from '../engine/coach'
import { muscleFrequency } from '../engine/analytics'
import { nutritionIntent } from '../nutrition/coach'
import { isFoodLog, parseFoodLog } from '../nutrition/parseLog'

export { CONSENT_VERSION, MAX_QUESTION, parseResponse }

export interface CoachProvider {
  complete(request: CoachRequest, signal: AbortSignal): Promise<unknown>
}

/** An expected failure with a message that can be shown to the user. */
export class CoachUnavailable extends Error {}

export type CoachAnswer = CoachReply & {
  source: 'rules' | 'ai'
  proposals: AiAction[]
  followUps: string[]
  notice?: string
}

export interface AskOptions {
  consent: boolean
  provider?: CoachProvider | null
  timeoutMs?: number
  /** from buildContext; a minimal one is derived from `state` if absent */
  context?: Record<string, unknown>
  history?: ChatTurn[]
  signal?: AbortSignal
}

export function buildRequest(question: string, s: CoachState, options: Pick<AskOptions, 'context' | 'history'> = {}): CoachRequest {
  const q = question.trim()
  if (!q || q.length > MAX_QUESTION) throw new Error('Question must be 1–500 characters.')
  return {
    version: 1,
    question: redact(q),
    history: shareableHistory(options.history ?? []).slice(-MAX_HISTORY).map((h) => ({ role: h.role, text: redact(h.text).slice(0, MAX_ANSWER) })),
    context: options.context ?? {
      profile: { goal: s.input.profile.goal, experience: s.constraints.level },
      todaySession: s.session?.exercises.map((p) => p.exerciseId) ?? [],
      performance: muscleFrequency(s.input.workouts, s.input.today).map(({ muscle, sets }) => ({ muscle, sets })),
      limits: { avoidAreas: [...s.constraints.areas] },
    },
  }
}

/** Turns a short follow-up into a full question using what was asked before. */
export function resolveFollowUp(question: string, history: ChatTurn[]) {
  const previous = [...history].reverse().find((h) => h.role === 'user')?.text
  if (!previous) return question
  const q = question.trim().toLowerCase()
  const slot = q.match(/^(?:and |what about |how about )(?:my )?(breakfast|lunch|dinner|snack)\??$/)?.[1]
  if (slot && nutritionIntent(previous)) {
    return /breakfast|lunch|dinner|snack/i.test(previous) ? previous.replace(/breakfast|lunch|dinner|snack/i, slot) : `${previous} for ${slot}`
  }
  if (/^(make it |even )?shorter\??$/.test(q)) return 'I only have 15 minutes'
  if (/^why( that| this)?( one)?\??$/.test(q)) return 'Why was this exercise selected?'
  return question
}

/** Requests the offline coach answers with a confirmable proposal. */
function offlineProposal(question: string): { text: string; proposals: AiAction[] } | null {
  const q = question.trim()
  const memory = q.match(/^(?:please )?remember (?:that )?(.{3,200})$/i)?.[1]
  if (memory) return { text: 'I can save that to your coaching memory.', proposals: [{ type: 'remember', text: memory }] }
  if (isFoodLog(q)) {
    const log = parseFoodLog(q)
    const missed = log.unknown.length ? ` I didn’t recognise: ${log.unknown.join(', ')}.` : ''
    return log.items.length
      ? { text: `Here’s what I read. Check it before adding.${missed}`, proposals: [{ type: 'log_food', meal: log.meal, items: log.items }] }
      : { text: `I couldn’t match any foods.${missed} Search for them on the Nutrition screen.`, proposals: [] }
  }
  if (/weekly report|report (for|of) (this|the|my) week/i.test(q)) return { text: 'Here’s your week, calculated from what you recorded.', proposals: [{ type: 'weekly_report' }] }
  if (/recovery (session|workout|day)|active recovery/i.test(q)) return { text: 'Here’s a gentle recovery option.', proposals: [{ type: 'recovery_session', minutes: 20 }] }
  return null
}

export async function askCoach(question: string, state: CoachState, options: AskOptions): Promise<CoachAnswer> {
  const asked = question.slice(0, MAX_QUESTION)
  const answer = (a: Partial<CoachAnswer> & { text: string }): CoachAnswer => ({ actions: [], proposals: [], followUps: [], source: 'rules', ...a })
  const minor = !(state.input.profile.age >= 18)

  const hit = screenQuestion(asked, minor)
  // Pain gets the rule coach's reply, which links to the check-in.
  if (hit && hit.category !== 'pain') return answer({ text: hit.reply })
  if (hit || detectIntent(asked) === 'safety') return answer({ ...coachReply('pain', state), text: coachReply(asked.match(/pain|hurt|injur|dizz/i) ? asked : 'pain', state).text })

  const history = options.history ?? []
  const effective = resolveFollowUp(asked, history)
  const offline = () => {
    const proposal = offlineProposal(effective)
    return proposal ? answer(proposal) : answer(coachReply(effective, state))
  }

  const ai = options.provider
  // The rules handle what they know for free; the AI gets open questions and follow-ups they can't resolve.
  const open = !offlineProposal(effective) && !nutritionIntent(effective) && detectIntent(effective) === 'help'
  if (!ai || !options.consent || !open) return offline()

  const controller = new AbortController()
  const stop = () => controller.abort()
  options.signal?.addEventListener('abort', stop)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const interrupted = new Promise<never>((_, reject) => {
      const fail = () => reject(options.signal?.aborted ? new DOMException('Stopped', 'AbortError') : new CoachUnavailable('The AI took too long.'))
      controller.signal.addEventListener('abort', fail)
      if (options.signal?.aborted) stop()
      timer = setTimeout(stop, options.timeoutMs ?? 35_000)
    })
    const response = parseResponse(await Promise.race([ai.complete(buildRequest(asked, state, { context: options.context, history: options.context?.personalised === false ? [] : history }), controller.signal), interrupted]))
    if (!response || isUnsafeAnswer(response.text)) throw new CoachUnavailable('The AI’s answer didn’t pass the app’s checks.')
    return answer({ text: response.text, proposals: response.actions, followUps: response.followUps, source: 'ai' })
  } catch (e) {
    if (options.signal?.aborted) throw new DOMException('Stopped', 'AbortError')
    // Not logged: errors may echo the user's question.
    const why = e instanceof CoachUnavailable ? e.message : 'The AI service couldn’t be reached.'
    return { ...offline(), notice: `${why} This is an offline answer.` }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', stop)
  }
}
