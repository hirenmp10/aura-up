/**
 * Words the app's own (non-AI) replies in the coaching style the user picked. It only trims or adds
 * framing; facts, numbers and proposals are never changed, and nothing here pretends to be a model.
 */
import type { AiAction } from '../../supabase/functions/_shared/protocol'
import type { CoachTone } from '../store/coach'

const CASUAL = /^(?:No gym today — no problem\. |Beast Mode it is\. |Thanks for telling me[^.]*\. |Great goal\. |Noted\. )/
const WORKOUT = new Set<AiAction['type']>(['custom_workout', 'modify_today', 'replace_last', 'recovery_session', 'generate_workout', 'tube_session', 'adjust_duration'])

const sentences = (s: string) => s.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g)?.map((x) => x.trim()) ?? [s]

function constraints(request: Record<string, unknown>) {
  const parts: string[] = []
  if (typeof request.minutes === 'number') parts.push(`${request.minutes} minutes`)
  if (request.venue) parts.push(request.venue === 'home' ? 'no gym' : 'gym')
  if (Array.isArray(request.modes) && request.modes.length) parts.push(`modes: ${request.modes.join(', ')}`)
  if (typeof request.pounds === 'number') parts.push(`${request.pounds} lb tube`)
  if (request.easier || request.tired) parts.push('lighter')
  if (request.harder) parts.push('harder')
  if (request.skipFocus) parts.push(`no ${request.skipFocus}`)
  else if (request.focus) parts.push(`focus: ${request.focus}`)
  return parts
}

export function styleReply(text: string, tone: CoachTone | undefined, reply: { proposals: AiAction[]; request?: Record<string, unknown> }) {
  if (!tone || tone === 'friendly') return text
  const workout = reply.proposals.some((p) => WORKOUT.has(p.type))
  const [first, ...rest] = text.split('\n')
  if (tone === 'professional') return [first.replace(CASUAL, ''), ...rest].join('\n')
  if (tone === 'short') {
    const lead = sentences(first.replace(CASUAL, '')).slice(0, 2).join(' ')
    return [lead, ...rest.slice(0, 3), ...(rest.length > 3 ? [`…and ${rest.length - 3} more`] : [])].join('\n')
  }
  if (tone === 'motivational') return workout ? `${text}\nShow up, do the work, one set at a time. You’ve got this.` : text
  // detailed
  const used = constraints(reply.request ?? {})
  return [
    text,
    ...(used.length ? [`What I used from your message: ${used.join('; ')}.`] : []),
    ...(workout ? ['The card lists every exercise with sets, reps and rest. It was checked against your equipment, level and limits, and nothing changes until you confirm.'] : []),
  ].join('\n')
}
