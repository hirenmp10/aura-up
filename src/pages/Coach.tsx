import { Reading } from '../components/Reading'
import { useConnection, connection } from '../services/connection'
import { useAuth } from '../auth/useAuth'
import { statedEquipment } from '../coach/statedEquipment'
import { supabase } from '../services/supabase'
import { motion } from 'framer-motion'
import { History, Plus, RotateCcw, Send, Shield, Square, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { CoachOverview } from '../components/coach/CoachOverview'
import { PrivacySheet } from '../components/coach/PrivacySheet'
import { ProposalCard } from '../components/coach/ProposalCard'
import { useTraining } from '../components/training/useTraining'
import { Button, DemoBanner, PageHeader, Sheet, cx, inputClass } from '../components/ui'
import { QUICK_QUESTIONS, type CoachAction } from '../engine/coach'
import { dayLabel, todayKey } from '../lib/date'
import { NUTRITION_QUESTIONS } from '../nutrition/coach'
import { estimateNutrition } from '../nutrition/estimate'
import { askCoach, MAX_QUESTION } from '../services/ai'
import { gatewayProvider, gatewayStatus, type GatewayStatus } from '../services/aiGateway'
import { CLOUDFLARE, useCloudAccount } from '../services/cloudflareGateway'
import { followUp } from '../services/coachInsights'
import { previewKey, propose } from '../services/coachActions'
import { buildContext } from '../services/coachContext'
import { addMessage, deleteConversation, editMessage, hasAiConsent, removeMessage, type ChatMessage, type Conversation } from '../store/coach'
import { planContext } from '../store/nutrition'
import { uid, useStore } from '../store/useStore'

/** Proposals whose preview is pinned: if the data changes before confirming, the user is asked to refresh it. */
const PREVIEWED: string[] = ['plan_week','ease_recent','tube_session','generate_workout','replace_exercise','modify_today','adjust_duration','reschedule','custom_workout','replace_last','avoid_exercise','set_modes','set_days']

const SUGGESTIONS = ['Give me my weekly report', 'Suggest a recovery session', ...QUICK_QUESTIONS, ...NUTRITION_QUESTIONS, 'I had 2 idli and sambar for breakfast']

const lastId = (c: Conversation) => c.messages.at(-1)?.id ?? c.id

export default function Coach() {
  const t = useTraining()
  const conversations = useStore((s) => s.coach.conversations)
  const consent = useStore(hasAiConsent)
  const recent = [...conversations].sort((a, b) => lastId(b).localeCompare(lastId(a)))
  const [activeId, setActiveId] = useState(() => recent[0]?.id ?? uid())
  const signedIn = useAuth(s => !!s.user)
  const abort = useRef<AbortController | null>(null)
  const [diagnostic, setDiagnostic] = useState('')
  const personalise = useStore(s => s.coach.personalise)
  const cloudProblem = useCloudAccount((s) => (CLOUDFLARE ? s.problem : null))
  useEffect(() => {
    return () => abort.current?.abort()
  }, [consent, personalise])
  const [params] = useSearchParams()
  const [draft, setDraft] = useState(params.get('review') === 'last' ? 'Review my last workout and suggest my next step' : (params.get('ask') ?? '').slice(0, 300))
  const [busy, setBusy] = useState(false)
  /** why the last question has no answer */
  const [failed, setFailed] = useState('')
  const [status, setStatus] = useState<GatewayStatus | null>(null)
  const [sheet, setSheet] = useState<'history' | 'privacy' | null>(() => (params.get('settings') === 'privacy' ? 'privacy' : null))
  const navigate = useNavigate()
  const end = useRef<HTMLDivElement>(null)

  const messages = conversations.find((c) => c.id === activeId)?.messages ?? []
  const last = messages.at(-1)
  const today = todayKey()
  const link = useConnection()
  const online = link === 'online'
  const usingAi = online && status === 'connected' && consent

  // A question sent before the first status check finishes waits for it instead of going offline.
  const statusCheck = useRef<Promise<GatewayStatus> | null>(null)
  useEffect(() => {
    let live = true
    if (!online) {
      statusCheck.current = null
      setStatus('offline')
      return
    }
    setStatus(null)
    statusCheck.current = gatewayStatus()
    void statusCheck.current.then((s) => {
      if (live) { setStatus(s); statusCheck.current = null }
    })
    return () => { live = false; statusCheck.current = null }
  }, [online])
  useEffect(() => {
    if (messages.length) end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [messages.length, busy])

  const update = useStore.getState().update
  const post = (conversationId: string, m: Omit<ChatMessage, 'id' | 'date'>) =>
    update((d) => addMessage(d, conversationId, { ...m, id: uid(), date: todayKey() }))

  /** Answers the last question in a conversation. */
  const answer = async (conversationId: string, question: string) => {
    const started = performance.now()
    setBusy(true)
    setFailed('')
    const controller = new AbortController()
    abort.current = controller
    const s = useStore.getState()
    const ctx = planContext(s)
    const nutrition = ctx ? { today: todayKey(), food: s.food, water: s.water, menus: s.menus, ctx, showCalories: estimateNutrition(s.profile!, s.nutritionPrefs).showCalories } : undefined
    const earlier = s.coach.conversations.find((c) => c.id === conversationId)?.messages.slice(0, -1) ?? []
    // Read from the user's own words, never from the reply.
    const stated = statedEquipment(question)
    try {
      const gateway = connection() !== 'online' || !hasAiConsent(s) ? 'offline' : status === 'connected' ? status : await (statusCheck.current ?? gatewayStatus())
      if (!controller.signal.aborted && connection() === 'online' && hasAiConsent(s)) setStatus(gateway)
      const reply = await askCoach(question, { input: t.input, constraints: t.constraints, plan: t.plan, session: t.session, readiness: t.readiness, nutrition }, {
        consent: hasAiConsent(s),
        provider: connection() === 'online' && gateway === 'connected' ? gatewayProvider : null,
        getContext: () => buildContext(s,todayKey(),question),
        shareHistory: followUp.test(question),
        // Offline answers can mention sample data, so they are never sent to an AI.
        history: earlier.filter((m) => m.role === 'user' || m.source === 'ai').map((m) => ({ role: m.role, text: m.text })),
        signal: controller.signal,
        tone: s.coach.tone,
      })
      const now = useStore.getState()
      if (hasAiConsent(now) !== hasAiConsent(s) || now.coach.personalise !== s.coach.personalise) controller.abort()
      if (controller.signal.aborted) throw new DOMException('Stopped', 'AbortError')
      if (import.meta.env.DEV) setDiagnostic([
        reply.safety ? 'safety rule (nothing sent)' : reply.notice ? `provider failure → offline answer (${reply.notice})` : reply.source === 'ai'
          ? (reply.meta?.model ? `gateway reply${reply.meta.simulated ? ' (declared simulation)' : ''} · model ${reply.meta.model} · provider ${reply.meta.ms} ms` : 'gateway reply without model metadata (older gateway)')
          : 'offline rules',
        reply.planned ? `app-built plan: ${reply.planned}` : '',
        `${Math.round(performance.now()-started)} ms total`,
      ].filter(Boolean).join(' · '))
      // The conversation may have been deleted while waiting.
      if (useStore.getState().coach.conversations.some((c) => c.id === conversationId)) {
        post(conversationId, {
          role: 'coach', text: reply.text, source: reply.source, notice: reply.notice, actions: reply.actions, ...(reply.meta?.model && { model: reply.meta.model }), ...(reply.meta?.simulated && { simulated: true }), ...(reply.meta?.ref && { ref: reply.meta.ref }),
          proposals: reply.proposals.map((action) => ({
            action, ...(stated.tube && { stated }),
            ...(PREVIEWED.includes(action.type) && { preview: previewKey(propose(action, s, todayKey(), stated)) }),
          })), followUps: reply.followUps,
        })
      }
    } catch (e) {
      if (controller !== abort.current) return
      setDiagnostic(controller.signal.aborted ? 'stopped' : 'failed')
      setFailed((e as Error).name === 'AbortError' ? 'Stopped.' : 'Something went wrong.')
    } finally {
      if (abort.current === controller) { abort.current = null; setBusy(false) }
    }
  }

  const send = (question: string) => {
    const q = question.trim().slice(0, MAX_QUESTION)
    if (!q || busy || abort.current) return
    setDraft('')
    post(activeId, { role: 'user', text: q })
    void answer(activeId, q)
  }

  const retry = () => {
    const question = [...messages].reverse().find((m) => m.role === 'user')?.text
    if (!question || busy || abort.current) return
    if (last?.role === 'coach') update((d) => removeMessage(d, activeId, last.id))
    void answer(activeId, question)
  }

  const open = (id: string) => {
    abort.current?.abort()
    abort.current = null
    setBusy(false)
    setDiagnostic('')
    setActiveId(id)
    setFailed('')
    setSheet(null)
  }

  const run = (a: CoachAction, messageId: string) => {
    const store = useStore.getState()
    // One-off actions disappear once used.
    const done = (text: string, actions?: CoachAction[]) => {
      update((d) => editMessage(d, activeId, messageId, { actions: [] }))
      post(activeId, { role: 'coach', text, actions, source: 'rules' })
    }
    if (a.type === 'ask') send(a.question)
    else if (a.type === 'open') navigate(a.path)
    else if (a.type === 'start') {
      if (!store.session) store.startPlanned(a.session)
      navigate('/session')
    } else if (a.type === 'save-session') {
      store.setDaySession(a.date, a.session)
      done('Done. Today’s workout is updated.', [{ type: 'open', label: 'View on Home', path: '/' }])
    } else if (a.type === 'save-menus') {
      a.menus.forEach(store.saveMenu)
      done('Done. Your meal plan is updated.', [{ type: 'open', label: 'View meal plan', path: '/nutrition?tab=plan' }])
    } else {
      done(store.reschedule(a.from, a.to) ?? 'Done. Your week is updated.')
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader eyebrow={usingAi ? 'AI gateway ready' : link === 'offline' ? 'Offline · on device' : 'On-device Coach'} title="Coach" />
      <DemoBanner />
      {import.meta.env.DEV && <details className="text-xs text-fog"><summary>Coach diagnostics</summary>
        Supabase {supabase ? 'configured' : 'absent'} · signed in {signedIn ? 'yes' : 'no'} · gateway {status === 'connected' ? 'configured' : 'unconfirmed'} · consent {consent ? 'on' : 'off'} · personalisation {personalise ? 'on' : 'off'} · {busy ? 'pending' : diagnostic || 'no recent request'}. A model name appears only when the gateway reports one; it is the configured model, not proof of a paid call.
      </details>}
      <p className="mb-3 rounded-2xl border border-line bg-panel p-3 text-sm text-fog" data-testid="coach-mode">
        {link === 'offline' ? 'Offline · using your device. AI resumes automatically when you reconnect.'
          : link === 'unreachable' ? 'Can’t reach Aura-Up. Using local answers while we reconnect.'
          : usingAi ? 'Connected · AI handles open questions. Logs and safety checks stay on this device.'
          : cloudProblem === 'signed_out' ? 'Your session ended. Local answers are available.'
          : status === 'offline' ? 'Online · AI unavailable. Using local answers.'
          : status === null ? 'Online · checking AI availability. Local answers are available.'
          : !consent ? 'Online · local answers. An AI is available if you allow it under Privacy.'
          : 'Online · checking AI availability. Local answers are available.'}
        {' This isn’t medical advice.'}
        {cloudProblem === 'signed_out' && <button type="button" className="ml-1 font-bold text-lime underline" onClick={() => location.reload()}>Sign in again</button>}
      </p>
      <div className="mb-4 flex flex-wrap gap-2">
        <Button variant="ghost" onClick={() => open(uid())} disabled={!messages.length}><Plus size={16} /> New chat</Button>
        <Button variant="ghost" onClick={() => setSheet('history')}><History size={16} /> History</Button>
        <Button variant="ghost" onClick={() => setSheet('privacy')}><Shield size={16} /> Privacy</Button>
      </div>

      {!messages.length && <CoachOverview t={t} fill={setDraft} />}
      <div className="space-y-3" aria-live="polite">
        {messages.map((m, index) => (
          <motion.div key={m.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cx('flex', m.role === 'user' && 'justify-end')}>
            <div className={cx('max-w-[88%] rounded-3xl px-4 py-3 text-sm', m.role === 'user' ? 'bg-lime font-bold text-ink' : 'border border-line bg-panel')}>
              <p className="whitespace-pre-line [overflow-wrap:anywhere]">{m.text}</p>
              {m.role === 'coach' && messages[index-1]?.role === 'user' && <Reading question={messages[index-1].text} />}
              {m.source === 'rules' && <p className="mt-1 text-xs text-fog">Local answer</p>}
              {m.source === 'ai' && <p className="mt-1 text-xs text-fog">{m.simulated ? 'Simulated AI answer (test stand-in)' : 'AI answer'}{m.model ? ` · ${m.model}` : ''}{m.ref ? ` · ref …${m.ref.slice(-8)}` : ''}</p>}
              {m.notice && <p className="mt-1 text-xs text-ember">{m.notice}</p>}
              {m.proposals?.map((_, i) => <ProposalCard key={i} conversationId={activeId} message={m} index={i} />)}
              {!!m.actions?.length && m.date === today && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {m.actions.map((a) => <Button key={a.label} variant="ghost" className="!min-h-9 !px-4" onClick={() => run(a, m.id)}>{a.label}</Button>)}
                </div>
              )}
              {m === last && m.role === 'coach' && !!m.followUps?.length && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {m.followUps.map((q) => <Button key={q} variant="ghost" className="!min-h-9 !px-4" onClick={() => send(q)}>{q}</Button>)}
                </div>
              )}
            </div>
          </motion.div>
        ))}
        {busy && (
          <div className="flex items-center gap-3 text-sm text-fog" role="status">
            <span className="animate-pulse">Thinking…</span>
            <Button variant="ghost" className="!min-h-9 !px-4" onClick={() => abort.current?.abort()}><Square size={13} /> Stop</Button>
          </div>
        )}
        {!busy && failed && <p role="alert" className="text-sm text-ember">{failed}</p>}
        {!busy && last && (failed || last.role === 'user' || last.source) && (
          <Button variant="ghost" className="!min-h-9 !px-4" onClick={retry}><RotateCcw size={14} /> Retry</Button>
        )}
        <div ref={end} />
      </div>

      <div className="no-scrollbar my-4 flex gap-2 overflow-x-auto py-1">
        {SUGGESTIONS.map((q) => <Button key={q} variant="ghost" className="shrink-0" disabled={busy} onClick={() => send(q)}>{q}</Button>)}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(draft) }}>
        <input aria-label="Ask the coach" placeholder="Ask about training or food…" maxLength={MAX_QUESTION} value={draft} onChange={(e) => setDraft(e.target.value)} className={cx(inputClass, "min-w-0")} />
        <Button type="submit" aria-label="Send" disabled={!draft.trim() || busy}><Send size={17} /></Button>
      </form>

      <Sheet open={sheet === 'history'} onClose={() => setSheet(null)} title="Conversations">
        {!recent.length && <p className="text-sm text-fog">No saved conversations yet.</p>}
        <ul className="space-y-2">
          {recent.map((c) => (
            <li key={c.id} className={cx('flex items-center gap-2 rounded-2xl bg-raised px-3 py-2', c.id === activeId && 'ring-1 ring-lime')}>
              <button type="button" className="min-w-0 flex-1 text-left text-sm" onClick={() => open(c.id)}>
                <span className="block truncate font-bold">{c.title}</span>
                <span className="text-xs text-fog">{dayLabel(c.startedOn)} · {c.messages.length} messages</span>
              </button>
              <button type="button" aria-label={`Delete conversation: ${c.title}`} className="grid size-10 shrink-0 place-items-center text-fog"
                onClick={() => {
                  if (!window.confirm('Delete this conversation?')) return
                  update((d) => deleteConversation(d, c.id))
                  if (c.id === activeId) open(uid())
                }}>
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
      <PrivacySheet open={sheet === 'privacy'} onClose={() => setSheet(null)} status={status ?? 'offline'} />
    </div>
  )
}
