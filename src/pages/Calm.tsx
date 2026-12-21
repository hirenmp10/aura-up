import { Check, ChevronLeft, Pause, Play, SkipBack, SkipForward, Volume2, VolumeX, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { PhotoBg } from '../components/PhotoBg'
import { Button, cx } from '../components/ui'
import { CALM_SAFETY, CALM_SOURCES, flowById, meditationById, poseById } from '../data/calm'
import { breathAt, flowTimeline, logCalm, meditationTimeline, segmentAt, type Length, type Timeline } from '../engine/calm'
import { SOUNDS, Soundscape, loadSound, saveSound, type Sound, type SoundSettings } from '../engine/soundscape'
import { loadVoice, saveVoice } from '../vision/speech'

const LENGTHS: Length[] = ['short', 'standard', 'long']

/** A slower, softer voice than the workout coach; prefers a natural-sounding English voice where the device has one. */
function calmSay(text: string) {
  try {
    const s = window.speechSynthesis
    if (!s || !text) return
    s.cancel()
    const u = new SpeechSynthesisUtterance(text)
    const voices = s.getVoices?.() ?? []
    const en = voices.filter((v) => /^en/i.test(v.lang))
    u.voice = en.find((v) => /natural|neural|enhanced|premium|samantha|serena|google uk english female|libby|sonia/i.test(v.name)) ?? en[0] ?? null
    u.rate = 0.85
    u.pitch = 0.95
    s.speak(u)
  } catch {
    // speech unavailable: the words are on screen as well
  }
}
const hush = () => { try { window.speechSynthesis?.cancel() } catch { /* speech unavailable */ } }

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** /calm/flow/:id and /calm/meditation/:id: choose length and sound, then a full-screen guided session. */
export default function CalmSession() {
  const { kind, id = '' } = useParams()
  const navigate = useNavigate()
  const flow = kind === 'flow' ? flowById(id) : undefined
  const med = kind === 'meditation' ? meditationById(id) : undefined
  const [length, setLength] = useState<Length>('standard')
  const [minutes, setMinutes] = useState(med?.minutes[0] ?? 5)
  const [sound, setSound] = useState<SoundSettings>(loadSound)
  const [voice, setVoice] = useState(() => !loadVoice().muted)
  const [started, setStarted] = useState(false)
  const scape = useRef<Soundscape | null>(null)
  const timeline = useMemo<Timeline | null>(() => (flow ? flowTimeline(flow, length) : med ? meditationTimeline(med, minutes) : null), [flow, med, length, minutes])

  useEffect(() => () => { void scape.current?.close(); hush() }, [])
  if (!timeline || (!flow && !med)) return <Navigate to="/workouts?tab=calm" replace />

  const engine = () => (scape.current ??= new Soundscape(sound))
  const chooseSound = async (s: Sound) => {
    const next = { ...sound, sound: s }
    setSound(next)
    saveSound(next)
    // Choosing plays it straight away, so you hear what you picked.
    if (await engine().unlock()) engine().play(s, 1.5)
  }
  const setVolume = (v: number) => {
    const next = { ...sound, volume: v }
    setSound(next)
    saveSound(next)
    scape.current?.setVolume(v)
  }
  const toggleVoice = () => {
    const next = !voice
    setVoice(next)
    saveVoice({ ...loadVoice(), muted: !next })
    if (!next) hush()
  }
  const leave = () => { void scape.current?.close(); scape.current = null; hush(); navigate('/workouts?tab=calm') }
  const begin = async () => {
    const e = engine()
    if (await e.unlock()) {
      if (e.playing !== sound.sound) e.play(sound.sound)
      e.bell(0.6)
    }
    setStarted(true)
  }

  const title = flow?.name ?? med!.name
  const photo = flow?.photo ?? med!.photo
  const source = med?.source ? CALM_SOURCES[med.source] : null

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-ink" data-testid="calm-session">
      {!started ? (
        <div className="mx-auto max-w-xl pb-10">
          <div className="relative isolate h-56 overflow-hidden">
            <PhotoBg name={photo} fade="top" />
            <button type="button" onClick={leave} aria-label="Back" className="absolute left-4 top-[max(1rem,env(safe-area-inset-top))] rounded-full bg-ink/60 p-2"><ChevronLeft size={20} /></button>
            <div className="absolute inset-x-5 bottom-4">
              <p className="text-xs font-extrabold uppercase tracking-widest text-lime">{flow ? `Yoga · ${flow.level}` : med!.kind === 'breath' ? 'Breathing' : 'Meditation'}</p>
              <h1 className="display text-4xl italic">{title}</h1>
            </div>
          </div>
          <div className="space-y-5 px-5">
            <p className="text-sm text-fog">{flow?.blurb ?? med!.blurb}</p>

            <div>
              <p className="mb-2 text-xs font-extrabold uppercase tracking-widest text-fog">Length · about {Math.round(timeline.total / 60)} min</p>
              <div className="flex flex-wrap gap-2">
                {flow ? LENGTHS.map((l) => <Chip key={l} on={l === length} onClick={() => setLength(l)}>{l[0].toUpperCase() + l.slice(1)}</Chip>)
                  : [...med!.minutes].sort((a, b) => a - b).map((m) => <Chip key={m} on={m === minutes} onClick={() => setMinutes(m)}>{m} min</Chip>)}
              </div>
            </div>

            <SoundPicker sound={sound} onSound={chooseSound} onVolume={setVolume} />

            <button type="button" aria-pressed={voice} onClick={toggleVoice} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-raised p-3 text-left">
              {voice ? <Volume2 size={20} className="shrink-0 text-lime" /> : <VolumeX size={20} className="shrink-0 text-fog" />}
              <span className="min-w-0 flex-1"><span className="block text-sm font-bold">Voice guidance {voice ? 'on' : 'off'}</span>
                <span className="block text-xs text-fog">{flow ? 'Talks you into each pose and gives cues while you hold it.' : 'Guides each breath and talks you through the practice.'}</span></span>
            </button>

            {flow && (
              <ol className="space-y-1 text-sm" data-testid="pose-list">
                {flow.poses.map(([pid, sec], i) => {
                  const p = poseById(pid)!
                  return <li key={i} className="flex justify-between gap-3 border-b border-line/50 py-1.5"><span>{i + 1}. {p.name}{p.sides ? ' (each side)' : ''}{p.inversion ? ' · head-down' : ''}</span><span className="text-fog">{sec}s</span></li>
                })}
              </ol>
            )}
            {source && <p className="text-xs text-fog">{source.text} <a className="underline" href={source.url} target="_blank" rel="noreferrer">{source.short}</a></p>}
            <p className="text-xs text-fog">{CALM_SAFETY}</p>
            <Button className="w-full" onClick={begin}><Play size={16} /> Begin</Button>
          </div>
        </div>
      ) : (
        <Runner timeline={timeline} title={title} photo={photo} voice={voice} onVoice={toggleVoice} engine={engine()} sound={sound} onSound={chooseSound} onVolume={setVolume} onLeave={leave} logId={id} />
      )}
    </div>
  )
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={cx('min-h-10 rounded-full border px-4 text-sm font-bold', on ? 'border-lime bg-lime text-ink' : 'border-line bg-raised text-chalk')}>{children}</button>
}

function SoundPicker({ sound, onSound, onVolume }: { sound: SoundSettings; onSound: (s: Sound) => void; onVolume: (v: number) => void }) {
  return (
    <div data-testid="sound-picker">
      <p className="mb-2 text-xs font-extrabold uppercase tracking-widest text-fog">Background sound</p>
      <div className="flex flex-wrap gap-2">
        {SOUNDS.map((s) => <Chip key={s.id} on={s.id === sound.sound} onClick={() => onSound(s.id)}>{s.name}</Chip>)}
      </div>
      <p className="mt-1.5 text-xs text-fog">{SOUNDS.find((s) => s.id === sound.sound)?.detail}. Made on your device, no recordings.</p>
      <label className="mt-2 flex items-center gap-3 text-xs text-fog">Volume
        <input type="range" min={0} max={1} step={0.05} value={sound.volume} onChange={(e) => onVolume(Number(e.target.value))} className="flex-1 accent-[var(--color-lime)]" aria-label="Background volume" />
      </label>
    </div>
  )
}

function Runner({ timeline, title, photo, voice, onVoice, engine, sound, onSound, onVolume, onLeave, logId }: {
  timeline: Timeline; title: string; photo: Parameters<typeof PhotoBg>[0]['name']; voice: boolean; onVoice: () => void; engine: Soundscape
  sound: SoundSettings; onSound: (s: Sound) => void; onVolume: (v: number) => void; onLeave: () => void; logId: string
}) {
  // Elapsed time = now - base, frozen while paused. Seeking moves base.
  const [base, setBase] = useState(() => Date.now())
  const [pausedAt, setPausedAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [caption, setCaption] = useState('')
  const [showSound, setShowSound] = useState(false)
  const nextCue = useRef(0)
  const lastSeg = useRef(-1)
  const lastBreath = useRef('')
  const logged = useRef(false)
  const voiceRef = useRef(voice)
  voiceRef.current = voice

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 200)
    let lock: { release(): Promise<void> } | null = null
    void (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen').then((l) => { lock = l }, () => undefined)
    return () => { clearInterval(t); void lock?.release().catch(() => undefined) }
  }, [])

  const t = Math.min(timeline.total, ((pausedAt ?? now) - base) / 1000)
  const done = t >= timeline.total
  const si = segmentAt(timeline, t)
  const seg = timeline.segments[si]
  const inSeg = t - seg.start

  // Speak each line as its moment comes; after a skip only the line for the new moment is said.
  useEffect(() => {
    if (pausedAt !== null) return
    let line: string | null = null
    while (nextCue.current < timeline.cues.length && timeline.cues[nextCue.current].at <= t) line = timeline.cues[nextCue.current++].text
    if (line) {
      setCaption(line)
      if (voiceRef.current) calmSay(line)
    }
  }, [t, pausedAt, timeline])

  // A bell as each pose begins; a sleep session lets the sound fade out across its last part.
  useEffect(() => {
    if (si === lastSeg.current) return
    const first = lastSeg.current === -1
    lastSeg.current = si
    if (!first && seg.kind === 'pose') engine.bell(0.35)
    if (seg.kind === 'close') {
      if (timeline.sleep) engine.fadeOut(seg.dur)
      else engine.bell(0.6)
    }
  }, [si]) // eslint-disable-line react-hooks/exhaustive-deps

  const breath = seg.breath ? breathAt(seg.breath, inSeg) : null
  useEffect(() => {
    if (!breath || pausedAt !== null) return
    const key = `${breath.cycle}:${breath.index}`
    if (key === lastBreath.current) return
    lastBreath.current = key
    if (breath.phase.kind === 'in' || breath.phase.kind === 'out') engine.tone(breath.phase.kind)
  })

  useEffect(() => {
    if (!done || logged.current) return
    logged.current = true
    logCalm({ id: logId, sec: Math.round(timeline.total), at: Date.now() })
    if (!timeline.sleep) engine.fadeOut(4)
  }, [done]) // eslint-disable-line react-hooks/exhaustive-deps

  const togglePause = () => {
    if (pausedAt === null) { setPausedAt(Date.now()); hush(); engine.pause() }
    else { setBase((b) => b + (Date.now() - pausedAt)); setPausedAt(null); engine.resume() }
  }
  const seek = (i: number) => {
    // Past the last part means finish now.
    const target = i >= timeline.segments.length ? timeline.total : timeline.segments[Math.max(0, i)].start
    const at = pausedAt ?? Date.now()
    setBase(at - target * 1000)
    setNow(Date.now())
    nextCue.current = timeline.cues.findIndex((c) => c.at >= target)
    if (nextCue.current < 0) nextCue.current = timeline.cues.length
    hush()
  }
  const leave = () => {
    // Anything over a minute counts, even if you stop early.
    if (!logged.current && t >= 60) logCalm({ id: logId, sec: Math.round(t), at: Date.now() })
    logged.current = true
    onLeave()
  }

  if (done) {
    return (
      <div className="relative isolate flex min-h-full flex-col items-center justify-center gap-4 p-8 text-center" data-testid="calm-done">
        <PhotoBg name={photo} fade="top" />
        <div className="relative grid size-16 place-items-center rounded-full bg-lime text-ink"><Check size={30} /></div>
        <h1 className="display relative text-4xl italic">{timeline.sleep ? 'Sleep well' : 'Well done'}</h1>
        <p className="relative text-sm text-fog">{Math.round(timeline.total / 60)} minutes of {title.toLowerCase()}.</p>
        <Button className="relative" onClick={onLeave}>Done</Button>
      </div>
    )
  }

  const segLeft = Math.max(0, Math.ceil(seg.dur - inSeg))
  const progress = Math.min(1, inSeg / seg.dur)
  return (
    <div className="relative isolate flex min-h-full flex-col">
      <img src={`/photos/${photo}.jpg`} alt="" aria-hidden className="pointer-events-none absolute inset-0 -z-10 size-full scale-110 object-cover opacity-30 blur-sm" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-ink/40 via-ink/70 to-ink" />
      <header className="flex items-center justify-between gap-2 px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <button type="button" onClick={leave} aria-label="End session" className="rounded-full bg-raised/70 p-2"><X size={20} /></button>
        <p className="min-w-0 truncate text-sm font-bold text-fog">{title}</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => setShowSound((v) => !v)} aria-label="Background sound" aria-pressed={showSound} className="rounded-full bg-raised/70 px-3 py-2 text-xs font-bold">{SOUNDS.find((s) => s.id === sound.sound)?.name}</button>
          <button type="button" onClick={onVoice} aria-label={voice ? 'Turn voice guidance off' : 'Turn voice guidance on'} className="rounded-full bg-raised/70 p-2">{voice ? <Volume2 size={18} className="text-lime" /> : <VolumeX size={18} />}</button>
        </div>
      </header>
      {showSound && <div className="mx-4 mt-3 rounded-3xl border border-line bg-panel/95 p-4"><SoundPicker sound={sound} onSound={onSound} onVolume={onVolume} /></div>}

      <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center" data-testid="calm-stage" data-segment={seg.kind} data-audio={engine.state}>
        {breath ? (
          <>
            <div className="relative grid size-64 place-items-center">
              <div aria-hidden className="absolute inset-0 rounded-full border border-lime/20" />
              <div
                key={`${breath.cycle}:${breath.index}`}
                aria-hidden
                className="absolute inset-0 rounded-full bg-lime/25 shadow-[0_0_80px_rgba(200,255,0,0.25)]"
                style={{ animation: pausedAt === null ? `calm-breath ${breath.left}s ease-in-out forwards` : 'none', transform: `scale(${breath.from})`, ['--to' as string]: breath.phase.scale }}
              />
              <div className="relative">
                <p className="display text-3xl" data-testid="breath-phase">{breath.phase.say}</p>
                <p className="mt-1 text-4xl font-extrabold tabular-nums">{Math.ceil(breath.left)}</p>
              </div>
            </div>
            <p className="text-sm text-fog">{fmt(segLeft)} left</p>
          </>
        ) : (
          <>
            {seg.kind === 'pose' && <p className="text-xs font-extrabold uppercase tracking-widest text-lime">Pose {seg.index} of {seg.count}{seg.side ? ` · ${seg.side} side` : ''}</p>}
            <div className="relative grid size-56 place-items-center">
              <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" aria-hidden>
                <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" strokeWidth="3" className="text-raised" />
                <circle cx="50" cy="50" r="46" fill="none" stroke="var(--color-lime)" strokeWidth="3" strokeLinecap="round" strokeDasharray={289} strokeDashoffset={289 * (1 - progress)} style={{ transition: 'stroke-dashoffset 0.25s linear' }} />
              </svg>
              <div className="px-6">
                <p className="display text-3xl leading-tight" data-testid="calm-title">{seg.kind === 'guide' || seg.kind === 'intro' ? title : seg.title}</p>
                <p className="mt-2 text-3xl font-extrabold tabular-nums">{fmt(segLeft)}</p>
              </div>
            </div>
            {seg.inversion && <p className="rounded-full border border-ember/40 px-3 py-1 text-xs font-bold text-ember">Head-down pose: skip it if you have been advised to</p>}
          </>
        )}
        <p className="min-h-16 max-w-md text-base leading-relaxed text-chalk/90" data-testid="calm-cue" aria-live="polite">{caption || seg.detail}</p>
      </main>

      <footer className="px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-raised"><div className="h-full bg-lime" style={{ width: `${(t / timeline.total) * 100}%` }} /></div>
        <div className="flex items-center justify-center gap-6">
          <button type="button" onClick={() => seek(si - (inSeg < 3 ? 1 : 0))} aria-label="Back" className="rounded-full bg-raised p-3"><SkipBack size={20} /></button>
          <button type="button" onClick={togglePause} aria-label={pausedAt === null ? 'Pause' : 'Resume'} className="grid size-16 place-items-center rounded-full bg-lime text-ink">{pausedAt === null ? <Pause size={26} /> : <Play size={26} />}</button>
          <button type="button" onClick={() => seek(si + 1)} aria-label="Next" className="rounded-full bg-raised p-3"><SkipForward size={20} /></button>
        </div>
        <p className="mt-3 text-center text-xs text-fog">{fmt(t)} / {fmt(timeline.total)}</p>
      </footer>
    </div>
  )
}
