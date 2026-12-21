/** Conversations, coaching memory and privacy settings. Pure state transitions. */
import { CONSENT_VERSION, type AiAction } from '../../supabase/functions/_shared/protocol'
import type { CoachAction } from '../engine/coach'
import type { WeeklyReport } from '../engine/report'
import { addDays, fromKey, todayKey } from '../lib/date'
import type { Data } from './useStore'

export interface ChatMessage {
  id: string
  role: 'user' | 'coach'
  text: string
  /** yyyy-mm-dd */
  date: string
  source?: 'rules' | 'ai'
  /** the model the gateway reports for an AI answer */
  model?: string
  /** the gateway declared this answer came from a stand-in, not an AI provider */
  simulated?: boolean
  /** the provider's own reference for this answer (the AI Gateway log ID), for checking it against Cloudflare's log */
  ref?: string
  /** why this isn't an AI answer, when one was expected */
  notice?: string
  /** buttons from the rule-based coach; only offered on the day they were made */
  actions?: CoachAction[]
  /** `stated`: equipment the user named in the question this answers, read from their words only */
  proposals?: { action: AiAction; preview?: string; decision?: 'accepted' | 'rejected'; stated?: import('../coach/statedEquipment').StatedEquipment }[]
  followUps?: string[]
}

export interface Conversation { id: string; title: string; startedOn: string; messages: ChatMessage[] }
export interface MemoryItem { id: string; text: string; date: string; expires?: string }

export function preferenceKind(text:string) {
  if (/travell?ing|this week|\b(?:today|tonight|tomorrow)\b|for (?:\d+|one|two|three|four|five|six|seven) days?/i.test(text)) return 'Temporary'
  if (/mornings?|evenings?|afternoons?/i.test(text)) return 'Time of day'
  if (/explanations?|answers?|replies/i.test(text)) return 'Coach style'
  if (/goals?|achieve/i.test(text)) return 'Goal'
  if (/tubes?|dumbbells?|equipment/i.test(text)) return 'Equipment note'
  if (/weekdays?|weekends?|minutes?/i.test(text)) return 'Schedule'
  return 'Preference'
}

export function expiry(text:string, date:string) {
  if (preferenceKind(text) !== 'Temporary') return undefined
  const days = text.match(/for (\d+|one|two|three|four|five|six|seven) days?/i)?.[1].toLowerCase()
  if (!days && /this week/i.test(text)) return addDays(date,7-(fromKey(date).getDay()+6)%7)
  // "today"/"tonight" lapse tomorrow; "tomorrow" lapses the day after.
  const n = days ? Number(days) || ['','one','two','three','four','five','six','seven'].indexOf(days) : /\btomorrow\b/i.test(text) ? 2 : 1
  return addDays(date,Math.max(1,Math.min(n,365)))
}

export const activeMemory = (items:MemoryItem[],today:string) => items.filter(m=>!m.expires || m.expires>today)
export function conflicts(items:MemoryItem[],text:string) {
  const kind = preferenceKind(text)
  return items.filter(m=>['Time of day','Coach style'].includes(kind) && preferenceKind(m.text)===kind && m.text!==text)
}
export interface ProposalRecord { id: string; date: string; type: AiAction['type']; title: string; decision: 'accepted' | 'rejected' }

export const COACH_TONES = ['friendly', 'motivational', 'professional', 'short', 'detailed'] as const
export type CoachTone = (typeof COACH_TONES)[number]
export const TONE_LABELS: Record<CoachTone, string> = { friendly: 'Friendly', motivational: 'Motivational', professional: 'Professional', short: 'Short and direct', detailed: 'Detailed explanations' }

export interface CoachData {
  conversations: Conversation[]
  memory: MemoryItem[]
  /** off = only safety limits are shared with an AI, no history */
  personalise: boolean
  /** which consent wording was agreed to; 0 = none */
  consentVersion: number
  history: ProposalRecord[]
  reports: WeeklyReport[]
  /** how replies are worded; kept on this device (not synced yet) */
  tone?: CoachTone
}

export const DEFAULT_COACH: CoachData = { conversations: [], memory: [], personalise: true, consentVersion: 0, history: [], reports: [] }

/** Retention limits. */
export const KEEP = { conversations: 20, messages: 60, days: 180, memory: 20, history: 100, reports: 26 }

export const hasAiConsent = (d: Pick<Data, 'aiConsent' | 'coach'>) => d.aiConsent && d.coach.consentVersion === CONSENT_VERSION

type Patch = Pick<Data, 'coach'>
const patch = (d: Data, p: Partial<CoachData>): Patch => ({ coach: { ...d.coach, ...p } })

export const setConsent = (d: Data, granted: boolean): Pick<Data, 'coach' | 'aiConsent'> => ({
  aiConsent: granted,
  ...patch(d, { consentVersion: granted ? CONSENT_VERSION : 0 }),
})

/** Adds a message, creating the conversation if needed, and applies the retention limits. */
export function addMessage(d: Data, conversationId: string, message: ChatMessage, today = todayKey()): Patch {
  const existing = d.coach.conversations.find((c) => c.id === conversationId)
  const conversation: Conversation = existing
    ? { ...existing, messages: [...existing.messages, message].slice(-KEEP.messages) }
    : { id: conversationId, title: message.text.slice(0, 40), startedOn: today, messages: [message] }
  const cutoff = addDays(today, -KEEP.days)
  const others = d.coach.conversations.filter((c) => c.id !== conversationId && (c.messages.at(-1)?.date ?? c.startedOn) >= cutoff)
  return patch(d, { conversations: [...others, conversation].slice(-KEEP.conversations) })
}

export const removeMessage = (d: Data, conversationId: string, messageId: string): Patch =>
  patch(d, { conversations: d.coach.conversations.map((c) => (c.id === conversationId ? { ...c, messages: c.messages.filter((m) => m.id !== messageId) } : c)) })

export const editMessage = (d: Data, conversationId: string, messageId: string, change: Partial<ChatMessage>): Patch =>
  patch(d, { conversations: d.coach.conversations.map((c) => (c.id === conversationId ? { ...c, messages: c.messages.map((m) => (m.id === messageId ? { ...m, ...change } : m)) } : c)) })

export const deleteConversation = (d: Data, id: string): Patch => patch(d, { conversations: d.coach.conversations.filter((c) => c.id !== id) })
export const clearConversations = (d: Data): Patch => patch(d, { conversations: [] })

/** Contact details are stripped before anything is remembered. */
export const scrub = (text: string) =>
  text.replace(/\S+@\S+\.\S+/g, '[removed]').replace(/\+?\d[\d\s-]{7,}\d/g, '[removed]').trim().slice(0, 200)

export function addMemory(d: Data, text: string, id: string, today = todayKey()): Patch {
  const clean = scrub(text)
  if (!clean || activeMemory(d.coach.memory,today).some((m) => m.text === clean)) return patch(d, {})
  const remove = conflicts(d.coach.memory,clean)
  const expires = expiry(clean,today)
  const retained = d.coach.memory.filter(m=>!remove.includes(m) && m.text!==clean && m.id!==id)
  return patch(d, { memory: [...retained, { id, text: clean, date: today, ...(expires && {expires}) }].slice(-KEEP.memory) })
}

export const deleteMemory = (d: Data, id: string): Patch => patch(d, { memory: d.coach.memory.filter((m) => m.id !== id) })
export const clearMemory = (d: Data): Patch => patch(d, { memory: [] })
export const setPersonalise = (d: Data, personalise: boolean): Patch => patch(d, { personalise })
export const setTone = (d: Data, tone: CoachTone): Patch => patch(d, { tone })

export const saveReport = (d: Data, report: WeeklyReport): Patch =>
  patch(d, { reports: [...d.coach.reports.filter((r) => r.weekStart !== report.weekStart), report].sort((a, b) => a.weekStart.localeCompare(b.weekStart)).slice(-KEEP.reports) })
