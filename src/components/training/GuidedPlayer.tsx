/**
 * Timed follow-along player for a workout without the camera: a get-ready countdown, then each set, then rest,
 * one after another, with pause, skip, back and +20 s. Holds and cardio count down; rep sets count down only with
 * a tempo, otherwise they wait for Done. Finishing a work step ticks that set in the session.
 */
import { ChevronLeft, Pause, Play, Plus, SkipForward, Volume2, VolumeX, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { exerciseById } from '../../data/exercises'
import { coachLines, cueAt } from '../../engine/voiceCoach'
import { loadVoice, saveVoice } from '../../vision/speech'
import { buildSteps, GUIDED_DEFAULTS, nextWork, plannedSeconds, TEMPOS, type GuidedOptions, type Step } from '../../engine/guided'
import { clock } from '../../lib/date'
import { useStore } from '../../store/useStore'
import { useNow } from '../RestTimer'
import { Rings } from '../Rings'
import { Button, Card, Chip } from '../ui'

function beep(freq = 660, length = 0.15) {
  try {
    const ctx = new AudioContext()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0.12, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + length)
    osc.connect(gain).connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + length)
    osc.onended = () => void ctx.close()
  } catch { /* audio blocked */ }
}

/** `interrupt` cuts off whatever is being said (a new step); a form cue waits its turn instead. */
function say(text: string, interrupt = true) {
  try {
    if (!text || !('speechSynthesis' in window)) return false
    if (interrupt) window.speechSynthesis.cancel()
    else if (window.speechSynthesis.speaking || window.speechSynthesis.pending) return false
    const u = new SpeechSynthesisUtterance(text)
    u.rate = 0.95
    window.speechSynthesis.speak(u)
    return true
  } catch { return false /* speech unavailable */ }
}

const unitOf = (measure: 'reps' | 'sec' | 'min') => (measure === 'reps' ? 'reps' : measure === 'sec' ? 's' : 'min')

export function GuidedPlayer({ onExit, onFinish }: { onExit: () => void; onFinish: () => void }) {
  const session = useStore((s) => s.session)!
  const profile = useStore((s) => s.profile)!
  const [opts, setOpts] = useState<GuidedOptions>({ ...GUIDED_DEFAULTS, restSec: profile.restSeconds })
  const [steps, setSteps] = useState<Step[] | null>(null)

  if (!steps) {
    const preview = buildSteps(session, opts)
    return (
      <Card className="mb-4" data-testid="guided-setup">
        <h2 className="display text-2xl">Timed workout</h2>
        <p className="mt-1 text-sm text-fog">The app counts you through each set and rest. Holds and cardio always count down.</p>
        <h3 className="mb-2 mt-4 text-xs font-bold uppercase text-fog">Rep sets</h3>
        <div className="flex flex-wrap gap-2">
          {TEMPOS.map((t) => (
            <Chip key={String(t)} active={opts.tempo === t} onClick={() => setOpts({ ...opts, tempo: t })}>{t ? `Timed · ${t} s per rep` : 'Tap Done when finished'}</Chip>
          ))}
        </div>
        <h3 className="mb-2 mt-4 text-xs font-bold uppercase text-fog">Get ready</h3>
        <div className="flex flex-wrap gap-2">
          {[0, 5, 10, 15].map((s) => <Chip key={s} active={opts.readySec === s} onClick={() => setOpts({ ...opts, readySec: s })}>{s ? `${s} s` : 'Off'}</Chip>)}
        </div>
        <h3 className="mb-2 mt-4 text-xs font-bold uppercase text-fog">Rest between sets (when the plan sets none)</h3>
        <div className="flex flex-wrap gap-2">
          {[15, 30, 45, 60, 90].map((s) => <Chip key={s} active={opts.restSec === s} onClick={() => setOpts({ ...opts, restSec: s })}>{s} s</Chip>)}
        </div>
        <VoiceToggle className="mt-4" />
        <p className="mt-4 text-sm text-fog">{preview.filter((s) => s.kind === 'work').length} sets · about {Math.max(1, Math.round(plannedSeconds(preview) / 60))} min</p>
        <div className="mt-3 flex gap-2">
          <Button variant="ghost" className="flex-1" onClick={onExit}>Back to log</Button>
          <Button className="flex-1" disabled={!preview.length} onClick={() => setSteps(preview)}>Start</Button>
        </div>
      </Card>
    )
  }
  return <Runner steps={steps} sound={!!profile.sound} onExit={onExit} onFinish={onFinish} />
}

function useVoice() {
  const [on, setOn] = useState(() => !loadVoice().muted)
  const toggle = () => {
    const next = !on
    setOn(next)
    saveVoice({ ...loadVoice(), muted: !next })
    if (!next) try { window.speechSynthesis?.cancel() } catch { /* speech unavailable */ }
  }
  return [on, toggle] as const
}

function VoiceToggle({ className = '' }: { className?: string }) {
  const [on, toggle] = useVoice()
  return (
    <button type="button" aria-pressed={on} onClick={toggle} className={`flex w-full items-center gap-3 rounded-2xl border border-line bg-raised p-3 text-left ${className}`}>
      {on ? <Volume2 size={20} className="shrink-0 text-lime" /> : <VolumeX size={20} className="shrink-0 text-fog" />}
      <span className="min-w-0 flex-1"><span className="block text-sm font-bold">Voice coach {on ? 'on' : 'off'}</span>
        <span className="block text-xs text-fog">Talks you into position and calls out form cues during each set.</span></span>
    </button>
  )
}

function Runner({ steps, sound, onExit, onFinish }: { steps: Step[]; sound: boolean; onExit: () => void; onFinish: () => void }) {
  const updateSet = useStore((s) => s.updateSet)
  const session = useStore((s) => s.session)!
  const [index, setIndex] = useState(0)
  const [endsAt, setEndsAt] = useState<number | null>(null)
  const [paused, setPaused] = useState<number | null>(null)
  const now = useNow(250)
  const step = steps[index] as Step | undefined
  const finished = !step
  const [voice, toggleVoice] = useVoice()
  const [startedAt, setStartedAt] = useState(Date.now())
  const [spoken, setSpoken] = useState('')
  const lastCue = useRef('')

  // Each step starts its own countdown when it comes up, and the coach says what comes next.
  useEffect(() => {
    if (!step) return
    setPaused(null)
    setStartedAt(Date.now())
    setEndsAt(step.seconds === null ? null : Date.now() + step.seconds * 1000)
    const target = step.kind === 'work' ? step : nextWork(steps, index) ?? step
    const ex = exerciseById(session.exercises[target.ex].exerciseId)
    const lines = coachLines(ex)
    const amount = `${target.target} ${ex.measure === 'reps' ? 'reps' : ex.measure === 'sec' ? 'seconds' : 'minutes'}`
    const text = step.kind === 'ready' ? `Get ready. ${ex.name}, ${amount}. ${lines.setup}`
      : step.kind === 'rest' ? `Rest. Breathe. Next: ${ex.name}, ${amount}. ${lines.setup}`
      : `${step.seconds === null ? `${ex.name}. ${amount}.` : 'Go.'} ${lines.go}`.trim()
    setSpoken(step.kind === 'work' ? lines.go : lines.setup)
    if (voice) say(text)
  }, [index]) // eslint-disable-line react-hooks/exhaustive-deps

  const left = endsAt === null ? null : Math.max(0, Math.ceil(((paused ?? now) < endsAt ? endsAt - (paused ?? now) : 0) / 1000))
  const lastBeep = useRef<number | null>(null)

  const advance = (completeWork: boolean) => {
    if (step?.kind === 'work' && completeWork) updateSet(step.ex, step.set, { done: true })
    setIndex((i) => i + 1)
  }

  useEffect(() => {
    if (left === null || paused) return
    if (left > 0 && left <= 3 && lastBeep.current !== left) {
      lastBeep.current = left
      if (sound) beep()
    }
    if (left === 0) {
      lastBeep.current = null
      if (sound) beep(880, 0.4)
      navigator.vibrate?.(200)
      advance(true)
    }
  }, [left, paused]) // eslint-disable-line react-hooks/exhaustive-deps

  // Form cues while you work, from the exercise's written guide.
  const elapsed = step?.kind === 'work' ? (step.seconds !== null && left !== null ? step.seconds - left : Math.floor((now - startedAt) / 1000)) : -1
  useEffect(() => {
    if (!step || step.kind !== 'work' || paused || elapsed < 0) return
    const line = cueAt(elapsed, step.seconds, coachLines(exerciseById(session.exercises[step.ex].exerciseId)))
    const key = `${index}:${elapsed}`
    if (!line || lastCue.current === key) return
    lastCue.current = key
    setSpoken(line)
    if (voice) say(line, false)
  }, [elapsed, paused]) // eslint-disable-line react-hooks/exhaustive-deps

  if (finished) {
    return (
      <Card className="mb-4 text-center" data-testid="guided-done">
        <h2 className="display text-3xl">All sets done</h2>
        <p className="mt-1 text-sm text-fog">Finish to save the workout, or go back to the log to adjust anything first.</p>
        <div className="mt-4 flex gap-2">
          <Button variant="ghost" className="flex-1" onClick={onExit}>Back to log</Button>
          <Button className="flex-1" onClick={onFinish}>Finish workout</Button>
        </div>
      </Card>
    )
  }

  const item = session.exercises[step.ex]
  const info = exerciseById(item.exerciseId)
  const upcoming = step.kind === 'work' ? null : nextWork(steps, index)
  const shown = upcoming ?? step
  const shownInfo = exerciseById(session.exercises[shown.ex].exerciseId)
  const label = step.kind === 'ready' ? 'Get ready' : step.kind === 'rest' ? 'Rest' : `Set ${step.set + 1} of ${item.sets.length}`
  const togglePause = () => {
    if (endsAt === null) return
    if (paused) { setEndsAt(endsAt + (Date.now() - paused)); setPaused(null) } else setPaused(Date.now())
  }
  const ctl = 'grid size-12 place-items-center rounded-full border border-line bg-panel disabled:opacity-30'

  return (
    <Card className="mb-4" data-testid="guided-player">
      <div className="flex items-center justify-between">
        <p className="text-xs font-extrabold uppercase tracking-widest text-lime" data-testid="guided-step">{label}</p>
        <div className="flex items-center gap-1">
          <button type="button" aria-label={voice ? 'Turn the voice coach off' : 'Turn the voice coach on'} aria-pressed={voice} className={`grid size-9 place-items-center ${voice ? 'text-lime' : 'text-fog'}`} onClick={toggleVoice}>{voice ? <Volume2 size={18} /> : <VolumeX size={18} />}</button>
          <button type="button" aria-label="Leave timed mode" className="grid size-9 place-items-center text-fog" onClick={onExit}><X size={18} /></button>
        </div>
      </div>
      <h2 className="display text-3xl">{step.kind === 'work' ? info.name : `Next: ${shownInfo.name}`}</h2>
      <p className="text-sm text-fog">
        {step.kind === 'work'
          ? `${step.target} ${unitOf(info.measure)}${step.seconds !== null && info.measure === 'reps' ? ` · ${clock(step.seconds)} at your tempo` : ''}`
          : `Set ${shown.set + 1} · ${shown.target} ${unitOf(shownInfo.measure)}`}
      </p>
      <div className="my-4 flex justify-center">
        {left !== null
          ? <Rings size={190} stroke={14} rings={[{ value: left, max: step.seconds ?? 1, color: step.kind === 'rest' ? '#8fd3ff' : step.kind === 'ready' ? '#f5c542' : '#c8f542', label: `${label} seconds` }]}>
              <p className="display text-5xl tabular-nums" role="timer">{clock(left)}</p>
            </Rings>
          : <p className="display py-12 text-6xl" data-testid="guided-reps">× {step.target}</p>}
      </div>
      <p className="mb-3 min-h-10 text-center text-sm font-semibold text-lime" data-testid="coach-cue" aria-live="polite">{spoken || (step.kind === 'work' ? info : shownInfo).cues[0]}</p>
      <div className="flex items-center justify-center gap-3">
        <button type="button" className={ctl} aria-label="Previous step" disabled={index === 0} onClick={() => setIndex((i) => Math.max(0, i - 1))}><ChevronLeft size={20} /></button>
        <button type="button" className={ctl} aria-label={paused ? 'Resume' : 'Pause'} disabled={endsAt === null} onClick={togglePause}>{paused ? <Play size={20} /> : <Pause size={20} />}</button>
        {step.kind !== 'work' && <button type="button" className={ctl} aria-label="Add 20 seconds" onClick={() => endsAt !== null && setEndsAt(endsAt + 20_000)}><Plus size={14} />20</button>}
        {step.kind === 'work'
          ? <Button onClick={() => advance(true)}>Done</Button>
          : <button type="button" className={ctl} aria-label="Skip" onClick={() => advance(false)}><SkipForward size={20} /></button>}
      </div>
      {step.kind === 'work' && <button type="button" className="mt-3 w-full text-center text-xs font-bold text-fog underline" onClick={() => advance(false)}>Skip this set without ticking it</button>}
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-raised"><div className="h-full bg-lime" style={{ width: `${(index / steps.length) * 100}%` }} /></div>
    </Card>
  )
}
