import {needsReview,reviewMessage} from "../science/safety"
/**
 * The coach: safety rules first, then the offline rule-based coach, then (only when a provider
 * is connected and the user consented) an external AI for questions the rules don't cover.
 * Any failure falls back to the offline answer and says so.
 */
import { CONSENT_VERSION, MAX_ACTIONS, MAX_ANSWER, MAX_CONTEXT_CHARS, MAX_HISTORY, MAX_QUESTION, parseResponse, type AiAction, type ChatTurn, type CoachRequest } from '../../supabase/functions/_shared/protocol'
import { isUnsafeAnswer, redact, screenQuestion, shareableHistory } from '../../supabase/functions/_shared/safety'
import { coachReply, detectIntent, type CoachReply, type CoachState } from '../engine/coach'
import { insight, reviewQuestion } from './coachInsights'
import { doneSets } from '../lib/calc'
import { muscleFrequency } from '../engine/analytics'
import { nutritionIntent } from '../nutrition/coach'
import { planReply, type PlannedReply } from '../coach/planner'
import { styleReply } from '../coach/tone'
import type { CoachTone } from '../store/coach'
import { understand } from '../coach/understand'
import { readModes } from '../engine/modes'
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
  safety?: boolean
  /** which deterministic reply the AI explained, if any; shown in diagnostics */
  planned?: string
  /** provider model and timing for AI answers; `simulated` when the server declared a stand-in provider */
  meta?: { model?: string; ms: number; simulated?: boolean; ref?: string }
}

export interface AskOptions {
  consent: boolean
  provider?: CoachProvider | null
  timeoutMs?: number
  /** from buildContext; a minimal one is derived from `state` if absent */
  shareHistory?: boolean
  getContext?: () => Record<string, unknown>
  context?: Record<string, unknown>
  history?: ChatTurn[]
  /** coaching style for the app's own replies (the AI gets it in context.profile.tone) */
  tone?: CoachTone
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
  const again = q.match(/^(?:and |what about |how about )?(?:the |my )?(?:last|previous) (two|three|four|five|[2-5])(?: workouts?| sessions?)?\??$/)?.[1]
  if (again && /\bcompare\b/i.test(previous)) return `Compare my last ${again} workouts`
  if (/^why( that| this)?( one)?\??$/.test(q)) return 'Why was this exercise selected?'
  return question
}

/** Requests the offline coach answers with a confirmable proposal. */
function offlineProposal(question: string): { text: string; proposals: AiAction[] } | null {
  const q = question.trim()
  if (/^(forget|delete .*memory|what preferences do you remember|what do you remember|show .*memory)/i.test(q)) return { text: 'Open Privacy → Coaching memory to review or delete preferences. Chat history is separate.', proposals: [] }
  if (/^(please )?remember that[.!?]*$/i.test(q)) return { text: 'Which preference should I remember? Try “Remember that I prefer mornings”.', proposals: [] }
  const memory = q.match(/^(.{3,200}?)[.,!]\s*(?:please )?remember that[.!]?$/i)?.[1] ?? q.match(/^(?:please )?remember (?:that )?(.{3,200})$/i)?.[1]
  if (memory) return { text: 'I can save that to your coaching memory.', proposals: [{ type: 'remember', text: memory }] }
  if (isFoodLog(q)) {
    const log = parseFoodLog(q)
    const missed = log.unknown.length ? ` I didn’t recognise: ${log.unknown.join(', ')}.` : ''
    const notes = log.notes.length ? ` ${log.notes.join(' ')}` : ''
    return log.items.length
      ? { text: `Here’s what I read. Check it before adding.${missed}${notes} Values are estimates.`, proposals: [{ type: 'log_food', meal: log.meal, items: log.items }] }
      : { text: `I couldn’t match any foods.${missed}${notes} Search for them on the Nutrition screen, or add your own food there.`, proposals: [] }
  }
  if (/weekly report|report (for|of) (this|the|my) week/i.test(q)) return { text: 'Here’s your week, calculated from what you recorded.', proposals: [{ type: 'weekly_report' }] }
  if (/recovery (session|workout|day)|active recovery/i.test(q)) return { text: 'Here’s a gentle recovery option.', proposals: [{ type: 'recovery_session', minutes: 20 }] }
  return null
}

/** Safety is checked before this policy. Match explicit tasks before broad topic keywords. */
export function coachRoute(q: string) {
  if (/^(?:please )?(?:remember |forget|delete .*memory|what preferences do you remember|what do you remember|show .*memory)|[.,!]\s*(?:please )?remember that[.!]?$/i.test(q) || isFoodLog(q)) return 'local'
  const reasoning = /\b(analy[sz]e|reason|plateau|modify|combine|customi[sz]e|recommend|compare|explain|adapt|rearrange|improved?|simpler|difference|create|design|strategy|routine)\b/i
  const contextual = /\b(second day|last exercise|handstand|first pull-up|instead|without|based on|previous|last month|no gym|beast mode|calisthenics|tubes?)\b/i
  const multipart = /\?\s*\w|\band (?:why|what|how|then|suggest|replace|give|plan|adjust)\b/i
  if (reasoning.test(q) || contextual.test(q) || multipart.test(q) || /\b(why did|how (can|do|should))\b/i.test(q)) return 'reasoning'
  if (reviewQuestion.test(q) || /same as yesterday|replace them|what should i do tomorrow|no gym today/i.test(q)) return 'reasoning'
  if (offlineProposal(q) || nutritionIntent(q)) return 'local'
  const intent = detectIntent(q)
  if (intent === 'today' && !/\btoday\b|what (?:should|do) i train|show (?:me )?my workout/i.test(q)) return 'open'
  if (intent === 'why' && !/selected|chosen|picked/i.test(q)) return 'reasoning'
  if (intent !== 'help') return 'local'
  return 'open'
}

export async function askCoach(question: string, state: CoachState, options: AskOptions): Promise<CoachAnswer> {
  const asked = question.trim().slice(0, MAX_QUESTION)
  const answer = (a: Partial<CoachAnswer> & { text: string }): CoachAnswer => ({ actions: [], proposals: [], followUps: [], source: 'rules', ...a })
  const minor = !(state.input.profile.age >= 18)

  const hit = screenQuestion(asked, minor)
  // Pain gets the rule coach's reply, which links to the check-in.
  if (hit && hit.category !== 'pain') return answer({ safety: true, text: hit.reply })
  if (hit || detectIntent(asked) === 'safety') return answer({ safety: true, ...coachReply('pain', state), text: coachReply(asked.match(/pain|hurt|injur|dizz/i) ? asked : 'pain', state).text })

  if (needsReview(state.input.profile,state.nutrition?.ctx.prefs.conditions ?? []) && !isFoodLog(asked)) return answer({safety:true,text:reviewMessage})
  const history = options.history ?? []
  const prior = [...history].reverse().find(h => h.role === 'user')?.text.trim()
  const effective = /^(please )?remember that[.!?]*$/i.test(asked.trim()) && prior && /^I (like|prefer|dislike|hate|avoid|don['’]t like|can['’]t stand) /i.test(prior) && prior.length <= 200 && !screenQuestion(prior, minor)
    ? 'Remember that ' + prior : resolveFollowUp(asked, history)
  // "Replace the last two exercises" means today's plan unless the conversation is reviewing a past workout.
  const swapToday = planReply(effective, state, history)?.kind === 'replace_last'
  const facts = swapToday ? null : insight(effective,state,history)
  const route = coachRoute(effective)
  if (facts && !reviewQuestion.test(effective) && !/replace them|explain|suggest|compare it/i.test(effective)) return answer(facts)
  // Requests the app understands get a reply built from recorded data and validated proposals.
  const memoryOnly = /^(?:please )?remember (?:that )?(?:my |i )(?!dislike|hate|don['’]?t like|can['’]?t stand)/i.test(effective)
  const planned: PlannedReply | null = facts || route === 'local' && (isFoodLog(effective) || memoryOnly || nutritionIntent(effective)) ? null : planReply(effective, state, history)
  // Memory commands and food logs never leave the device, even when the app also proposes a change.
  const keepLocal = /^(?:please )?(?:remember |forget|delete .*memory)|[.,!]\s*(?:please )?remember that[.!]?$/i.test(effective) || isFoodLog(effective)
  if (planned) {
    const memory = offlineProposal(effective)?.proposals.filter((a) => a.type === 'remember') ?? []
    planned.proposals = [...memory, ...planned.proposals].slice(0, MAX_ACTIONS)
  }
  const offline = () => {
    if (planned) return answer({ text: styleReply(planned.text, options.tone, planned), proposals: planned.proposals, planned: planned.kind })
    if (facts) return answer(facts)
    if (route === 'local') {
      const proposal = offlineProposal(effective)
      return proposal ? answer(proposal) : answer(coachReply(effective, state))
    }
    if (/compare.*last (?:three|3) (?:completed )?(?:workouts|sessions)/i.test(effective)) {
      const logs = state.input.workouts.filter(w => !w.demo && w.date <= state.input.today && doneSets(w))
        .sort((a,b) => a.date.localeCompare(b.date)).slice(-3)
      const lines = logs.map(w => `${w.date} · ${doneSets(w)} completed set${doneSets(w) === 1 ? '' : 's'} · ${w.durationMin} min`)
      return answer({
        text: logs.length ? ['Recorded sessions, oldest first', ...lines, 'Different exercises and loads can change these totals.'].join('\n')
          : 'On this device, I can show a comparison once you finish a workout. No completed sessions are recorded yet.',
        actions: [{type:'open',path:'/progress',label:'Review progress'}],
      })
    }
    if (/compare.*(?:last week|previous week)/i.test(effective)) return answer(coachReply('weekly progress',state))
    if (/calisthenics|beast mode|tubes?/i.test(effective)) return answer({
      text: 'In Workouts, open Build a session. Choose your modes, confirm the kit you have today and review the exercises. This leaves your weekly settings unchanged.',
      actions: [{ type: 'open', path: '/workouts', label: 'Build a session' }, { type: 'open', path: '/progress', label: 'Practice history' }],
    })
    if (route === 'reasoning') return answer({
      text: 'On this device, I can show your recorded progress or help you build a session with your available equipment. I can’t interpret all of those details here.',
      actions: [{ type: 'open', path: '/progress', label: 'Review progress' }, { type: 'open', path: '/workouts', label: 'Build a session' }],
    })
    return answer(coachReply('help', state))
  }

  const ai = options.provider
  if (options.signal?.aborted) throw new DOMException('Stopped', 'AbortError')
  if (!ai || !options.consent || keepLocal || (route === 'local' && !planned)) return offline()

  const controller = new AbortController()
  const stop = () => controller.abort()
  options.signal?.addEventListener('abort', stop)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const base = options.getContext?.() ?? options.context
    // The model explains the app's own numbers and changes; it doesn't replace them.
    let context = base
    if (planned && base) {
      // With personalisation off the draft (which can quote recorded workouts) stays on the device.
      context = base.personalised === false ? { ...base, request: planned.request } : { ...base, request: planned.request, draft: [...planned.draft] }
      while (JSON.stringify(context).length > MAX_CONTEXT_CHARS && Array.isArray(context.draft) && context.draft.length > 1) (context.draft as string[]).pop()
      if (JSON.stringify(context).length > MAX_CONTEXT_CHARS) context = base
    }
    const started = Date.now()
    const interrupted = new Promise<never>((_, reject) => {
      const fail = () => reject(options.signal?.aborted ? new DOMException('Stopped', 'AbortError') : new CoachUnavailable('The AI took too long.'))
      controller.signal.addEventListener('abort', fail)
      if (options.signal?.aborted) stop()
      timer = setTimeout(stop, options.timeoutMs ?? 35_000)
    })
    // Keep local memory commands and minor-only safety disclosures out of subsequent turns.
    const shared = options.shareHistory === false || context?.personalised === false ? [] : shareableHistory(history).filter(h =>
      !/\b(?:remember|forget|prefer|dislike|travell?ing|my preference)\b/i.test(h.text) && (h.role !== 'user' || !screenQuestion(h.text, minor)))
    const request = buildRequest(asked, state, { context, history: shared.slice(-4) })
    const raw = await Promise.race([ai.complete(request, controller.signal), interrupted])
    const response = parseResponse(raw)
    if (!response || isUnsafeAnswer(response.text)) throw new CoachUnavailable('The AI’s answer didn’t pass the app’s checks.')
    // A tube rating the model introduced is dropped unless the user owns it or stated it.
    const owned = readModes(state.input.profile.training)?.ratings ?? []
    const stated = understand(effective).pounds
    response.actions = response.actions.filter((a) => a.type !== 'custom_workout' || !a.pounds || owned.includes(a.pounds) || a.pounds === stated)
    const model = typeof (raw as { meta?: { model?: unknown } })?.meta?.model === 'string' ? (raw as { meta: { model: string } }).meta.model.slice(0, 60) : undefined
    // The server says whether a declared stand-in answered; that answer is labelled as simulated, never as AI.
    const simulated = (raw as { meta?: { simulated?: unknown } })?.meta?.simulated === true
    // The provider's own request ID (Cloudflare's AI Gateway log ID), so a hosted answer can be checked against its log.
    const id = (raw as { meta?: { evidence?: { requestId?: unknown } } })?.meta?.evidence?.requestId
    const ref = typeof id === 'string' && /^[A-Za-z0-9-]{8,80}$/.test(id) ? id : undefined
    const meta = { ms: Date.now() - started, ...(model && { model }), ...(simulated && { simulated }), ...(ref && !simulated && { ref }) }
    if (planned) {
      // The app's validated proposals come first; a model's extra suggestions are kept only if different.
      const seen = new Set(planned.proposals.map((a) => a.type))
      const proposals = [...planned.proposals, ...response.actions.filter((a) => !seen.has(a.type))].slice(0, MAX_ACTIONS)
      // Analyses keep the calculated lines; the model's words follow them.
      const text = !planned.proposals.length || ['compare', 'improving', 'explain'].includes(planned.kind) ? planned.text + '\n\nCoach · ' + response.text : response.text
      return answer({ text, proposals, followUps: response.followUps, source: 'ai', planned: planned.kind, meta })
    }
    // Keep the verified log summary visible even when the provider only offers prose.
    return answer({ text: facts ? facts.text+'\n\nCoach · '+response.text : response.text, proposals: facts?.proposals.length ? facts.proposals : response.actions, followUps: response.followUps, source: 'ai', meta })
  } catch (e) {
    if (options.signal?.aborted) throw new DOMException('Stopped', 'AbortError')
    // Not logged: errors may echo the user's question.
    const why = e instanceof CoachUnavailable ? e.message : 'The AI service couldn’t be reached.'
    return { ...offline(), notice: `${why} This answer came from your device.` }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', stop)
  }
}
