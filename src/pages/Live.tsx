import { Camera, CameraOff, Check, Maximize, Pause, Play, Plus, Minus, SwitchCamera, Volume2, VolumeX, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { FeedbackForm } from '../components/FeedbackForm'
import { usePoseCamera } from '../components/live/usePoseCamera'
import { useTraining } from '../components/training/useTraining'
import { Button, Chip, Field, NumberInput, Stepper, cx } from '../components/ui'
import { exerciseById } from '../data/exercises'
import { useStore } from '../store/useStore'
import type { LiveRecord } from '../store/live'
import { SPECS, specForExercise, type ExerciseSpec } from '../vision/exercises'
import type { PoseFrame } from '../vision/geometry'
import { browserSynth, createSpeaker, FREQUENCY_LABELS, loadVoice, saveVoice, type Frequency, type VoiceSettings } from '../vision/speech'
import { createTracker, type TrackerState } from '../vision/tracker'

type Phase = 'setup' | 'ready' | 'countdown' | 'active' | 'review' | 'rest' | 'summary'

interface Job {
  exerciseId: string
  sets: number
  target: number
  weight: number
  restSec: number
  fromPlan: boolean
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
const jobFor = (spec: ExerciseSpec, restSec: number): Job => ({
  exerciseId: spec.libraryIds[0], sets: 3, target: spec.kind === 'hold' ? 30 : 10, weight: 0, restSec, fromPlan: false,
})

export default function Live() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const t = useTraining()
  const restSeconds = useStore((s) => s.profile!.restSeconds)

  const planJobs: Job[] = (t.session?.exercises ?? [])
    .filter((p) => specForExercise(p.exerciseId))
    .map((p) => ({ exerciseId: p.exerciseId, sets: p.sets, target: p.reps, weight: p.weightKg, restSec: p.restSec, fromPlan: true }))

  const [job, setJob] = useState<Job>(() => {
    const wanted = params.get('exercise')
    const spec = (wanted ? specForExercise(wanted) : undefined) ?? SPECS[0]
    return planJobs.find((j) => (wanted ? j.exerciseId === wanted : true)) ?? { ...jobFor(spec, restSeconds), ...(wanted && specForExercise(wanted) && { exerciseId: wanted }) }
  })
  const spec = specForExercise(job.exerciseId)!
  const unit = spec.kind === 'hold' ? 'sec' : 'reps'

  const [phase, setPhase] = useState<Phase>('setup')
  const [manual, setManual] = useState(false)
  const [paused, setPaused] = useState(false)
  const [count, setCount] = useState(3)
  const [pose, setPose] = useState<TrackerState | null>(null)
  const [manualValue, setManualValue] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [reviewed, setReviewed] = useState(0)
  const [weight, setWeight] = useState(job.weight)
  const [setNumber, setSetNumber] = useState(1)
  const [restLeft, setRestLeft] = useState(0)
  const [done, setDone] = useState<{ exerciseId: string; reps: number; weight: number }[]>([])
  const [leaving, setLeaving] = useState(false)
  const record = useRef<LiveRecord>({ workoutId: null, startedAt: 0, name: 'Live workout' })
  const tracker = useRef(createTracker(spec))
  const root = useRef<HTMLDivElement>(null)

  const [voice, setVoice] = useState<VoiceSettings>(loadVoice)
  const voiceRef = useRef(voice)
  voiceRef.current = voice
  const [speaker] = useState(() => createSpeaker(browserSynth(), () => voiceRef.current))
  const changeVoice = (patch: Partial<VoiceSettings>) => {
    const next = { ...voice, ...patch }
    setVoice(next)
    saveVoice(next)
    if (next.muted) speaker.stop()
  }
  useEffect(() => () => speaker.stop(), [speaker])

  const onFrame = useCallback((frame: PoseFrame) => {
    const s = tracker.current.update(frame)
    setPose(s)
    if (s.event === 'rep') speaker.say(s.reps === job.target ? `${s.reps}. Target reached.` : String(s.reps), s.reps === job.target ? 'set' : 'rep', s.reps)
    else if (s.event === 'partial' || s.status === 'lost' || s.status === 'not-visible' || s.status === 'wrong-view') speaker.say(s.feedback, 'guidance')
  }, [speaker, job.target])

  const watching = !manual && !paused && (phase === 'ready' || phase === 'countdown' || phase === 'active')
  const camera = usePoseCamera(watching, onFrame)

  const value = manual ? manualValue : spec.kind === 'hold' ? Math.floor((pose?.holdMs ?? 0) / 1000) : (pose?.reps ?? 0)

  const freshTracker = (s: ExerciseSpec) => {
    tracker.current = createTracker(s)
    setPose(null)
  }

  // Countdown
  useEffect(() => {
    if (phase !== 'countdown') return
    if (count === 0) {
      freshTracker(spec)
      setManualValue(0)
      setElapsed(0)
      setPaused(false)
      setPhase('active')
      speaker.say('Go', 'countdown')
      return
    }
    speaker.say(String(count), 'countdown')
    const id = setTimeout(() => setCount(count - 1), 1000)
    return () => clearTimeout(id)
  }, [phase, count]) // eslint-disable-line react-hooks/exhaustive-deps

  // Set duration (and the manual hold timer)
  useEffect(() => {
    if (phase !== 'active' || paused) return
    const id = setInterval(() => {
      setElapsed((s) => s + 1)
      if (manual && spec.kind === 'hold') setManualValue((v) => v + 1)
    }, 1000)
    return () => clearInterval(id)
  }, [phase, paused, manual, spec.kind])

  // Rest countdown, based on the clock so it stays right in a background tab
  useEffect(() => {
    if (phase !== 'rest') return
    const endsAt = Date.now() + job.restSec * 1000
    setRestLeft(job.restSec)
    speaker.say(`Set saved. Rest ${job.restSec} seconds.`, 'rest')
    const id = setInterval(() => {
      const left = Math.max(0, Math.round((endsAt - Date.now()) / 1000))
      setRestLeft(left)
      if (!left) {
        clearInterval(id)
        speaker.say('Rest over.', 'rest')
        setPhase('ready')
      }
    }, 500)
    return () => clearInterval(id)
  }, [phase]) // eslint-disable-line react-hooks/exhaustive-deps

  const pause = useCallback(() => {
    tracker.current.pause()
    setPaused(true)
    speaker.stop()
  }, [speaker])

  const resume = () => {
    tracker.current.resume()
    setPaused(false)
  }

  // Switching away pauses; nothing is analysed while hidden.
  useEffect(() => {
    const onHide = () => {
      if (!document.hidden) return
      if (phase === 'active') pause()
      if (phase === 'countdown') setPhase('ready')
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [phase, pause])

  const choose = (next: Job) => {
    setJob(next)
    setWeight(next.weight)
    setSetNumber(1)
    freshTracker(specForExercise(next.exerciseId)!)
  }

  const finishSet = () => {
    setReviewed(value)
    setPaused(false)
    setPhase('review')
    speaker.say(`Set finished. ${value} ${spec.kind === 'hold' ? 'seconds' : 'reps'}. Check the count.`, 'set')
  }

  const accept = () => {
    if (!record.current.workoutId) {
      record.current = {
        workoutId: null,
        startedAt: record.current.startedAt || Date.now(),
        name: job.fromPlan && t.session ? t.session.title : 'Live workout',
        ...(job.fromPlan && t.session && { planId: `gen:${t.session.id}` }),
      }
    }
    record.current.workoutId = useStore.getState().recordLiveSet(record.current, { exerciseId: job.exerciseId, reps: reviewed, weight })
    setDone((list) => [...list, { exerciseId: job.exerciseId, reps: reviewed, weight }])
    setSetNumber((n) => n + 1)
    setPhase('rest')
  }

  const nextJob = planJobs[planJobs.findIndex((j) => j.exerciseId === job.exerciseId) + 1] as Job | undefined
  const setsComplete = setNumber > job.sets

  const finishWorkout = () => {
    camera.stop()
    speaker.stop()
    setPhase('summary')
  }

  const leave = () => {
    // An unsaved set needs a second tap.
    if ((phase === 'active' || phase === 'review') && (value > 0 || reviewed > 0) && !leaving) return setLeaving(true)
    if (document.fullscreenElement) void document.exitFullscreen()
    navigate('/workouts')
  }

  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void root.current?.requestFullscreen?.().catch(() => {})
  }

  const startCountdown = () => {
    record.current.startedAt ||= Date.now()
    setReviewed(0)
    setLeaving(false)
    setCount(3)
    setPhase('countdown')
  }

  const live = phase === 'ready' || phase === 'countdown' || phase === 'active'
  const cameraOn = camera.state === 'on'
  const icon = 'grid size-11 place-items-center rounded-full border border-line bg-ink/70 backdrop-blur'
  const confidence = Math.round((pose?.confidence ?? 0) * 100)

  return (
    <div ref={root} className="fixed inset-0 z-40 flex flex-col bg-ink text-chalk landscape:flex-row">
      {/* Stage: the video stays mounted so the stream can attach to it */}
      <div className={cx('relative min-h-0 flex-1 overflow-hidden bg-black', (phase === 'setup' || phase === 'summary') && 'hidden')}>
        <div className={cx('absolute inset-0', camera.facing === 'user' && '-scale-x-100', (!cameraOn || manual) && 'invisible')}>
          <video ref={camera.videoRef} muted playsInline className="absolute inset-0 size-full object-contain" />
          <canvas ref={camera.canvasRef} className="absolute inset-0 size-full object-contain" aria-hidden />
        </div>

        {!manual && !cameraOn && live && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 overflow-y-auto p-6 text-center">
            <Camera size={40} className="text-lime" />
            <p className="max-w-xs text-sm text-fog">{spec.setup}</p>
            <p className="max-w-xs text-xs text-fog">Video is analysed on this device. Nothing is recorded or uploaded.</p>
            {camera.error && <p role="alert" className="max-w-xs rounded-2xl border border-ember/40 bg-ember/10 p-3 text-sm">{camera.error}</p>}
            <Button disabled={camera.state === 'starting'} onClick={() => void camera.start(camera.facing)}>
              <Camera size={16} /> {camera.state === 'starting' ? 'Starting camera…' : 'Turn on camera'}
            </Button>
            <Button variant="ghost" onClick={() => { camera.stop(); setManual(true) }}>Count manually instead</Button>
          </div>
        )}

        {manual && live && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="text-sm text-fog">Manual counting. The camera is off.</p>
            {phase === 'active' && spec.kind === 'reps' && (
              <div className="flex items-center gap-4">
                <Button variant="ghost" aria-label="Remove a rep" disabled={paused} onClick={() => setManualValue((v) => Math.max(0, v - 1))}><Minus /></Button>
                <Button aria-label="Add a rep" disabled={paused} className="!size-32 !text-2xl" onClick={() => { setManualValue(manualValue + 1); speaker.say(String(manualValue + 1), 'rep', manualValue + 1) }}><Plus size={28} /> Rep</Button>
              </div>
            )}
            <Button variant="ghost" onClick={() => setManual(false)}><Camera size={16} /> Use the camera</Button>
          </div>
        )}

        {phase === 'countdown' && (
          <p aria-live="assertive" className="display pointer-events-none absolute inset-0 grid place-items-center text-[10rem] text-lime drop-shadow-lg">{count || 'Go'}</p>
        )}

        {phase === 'rest' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-ink/90">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-lime">Rest</p>
            <p role="timer" className="display text-8xl">{clock(restLeft)}</p>
          </div>
        )}

        {(phase === 'active' || phase === 'countdown') && (
          <div className="pointer-events-none absolute bottom-3 left-4">
            <p className="display text-8xl leading-none text-lime drop-shadow-lg" aria-label={`${value} ${unit}`}>{value}</p>
            <p className="text-sm font-bold drop-shadow">of {job.target} {unit}</p>
          </div>
        )}
      </div>

      {/* Top bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] landscape:right-80">
        <button type="button" aria-label="Close Live Trainer" onClick={leave} className={cx(icon, 'pointer-events-auto')}><X size={20} /></button>
        <div className="pointer-events-auto flex gap-2">
          <button type="button" aria-label={voice.muted ? 'Unmute voice' : 'Mute voice'} aria-pressed={!voice.muted} onClick={() => changeVoice({ muted: !voice.muted })} className={icon}>
            {voice.muted ? <VolumeX size={19} /> : <Volume2 size={19} className="text-lime" />}
          </button>
          {cameraOn && camera.canSwitch && (
            <button type="button" aria-label="Switch camera" onClick={() => void camera.start(camera.facing === 'user' ? 'environment' : 'user')} className={icon}><SwitchCamera size={19} /></button>
          )}
          {camera.state !== 'off' && (
            <button type="button" aria-label="Turn camera off" onClick={() => { if (phase === 'active') pause(); camera.stop() }} className={cx(icon, 'text-ember')}><CameraOff size={19} /></button>
          )}
          {'fullscreenEnabled' in document && document.fullscreenEnabled && (
            <button type="button" aria-label="Toggle fullscreen" onClick={fullscreen} className={icon}><Maximize size={18} /></button>
          )}
        </div>
      </div>

      {leaving && (
        <p role="alert" className="absolute inset-x-4 top-20 z-10 rounded-2xl border border-ember/50 bg-ink p-3 text-center text-sm">
          This set isn’t saved. Tap ✕ again to leave anyway.
        </p>
      )}

      {/* Panel */}
      <div className={cx('shrink-0 overflow-y-auto border-line p-4 pb-[max(1rem,env(safe-area-inset-bottom))]',
        phase === 'setup' || phase === 'summary' ? 'mx-auto w-full max-w-lg flex-1 pt-20' : 'max-h-[55%] border-t landscape:max-h-none landscape:w-80 landscape:border-l landscape:border-t-0')}>
        {phase === 'setup' && (
          <div className="space-y-5">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-lime">Camera coaching</p>
              <h1 className="display text-4xl">Live Trainer</h1>
            </div>
            {planJobs.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-fog">From today’s plan</p>
                <div className="flex flex-wrap gap-2">
                  {planJobs.map((j) => <Chip key={j.exerciseId} active={job.fromPlan && job.exerciseId === j.exerciseId} onClick={() => choose(j)}>{exerciseById(j.exerciseId).name}</Chip>)}
                </div>
              </div>
            )}
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-fog">All trackable exercises</p>
              <div className="flex flex-wrap gap-2">
                {SPECS.map((s) => <Chip key={s.id} active={!job.fromPlan && spec.id === s.id} onClick={() => choose(jobFor(s, restSeconds))}>{s.name}</Chip>)}
              </div>
            </div>
            {spec.libraryIds.length > 1 && !job.fromPlan && (
              <Field label="Variation">
                <select className="w-full rounded-xl border border-line bg-raised px-3 py-2.5 font-semibold" value={job.exerciseId} onChange={(e) => setJob({ ...job, exerciseId: e.target.value })}>
                  {spec.libraryIds.map((id) => <option key={id} value={id}>{exerciseById(id).name}</option>)}
                </select>
              </Field>
            )}
            <div className="flex items-center justify-between text-sm font-bold">Sets <Stepper label="sets" value={job.sets} min={1} max={10} onChange={(sets) => setJob({ ...job, sets })} /></div>
            <div className="flex items-center justify-between text-sm font-bold">{spec.kind === 'hold' ? 'Seconds' : 'Reps'} <Stepper label="target" value={job.target} min={1} max={300} step={spec.kind === 'hold' ? 5 : 1} onChange={(target) => setJob({ ...job, target })} /></div>
            <div className="rounded-2xl border border-line p-3 text-sm">
              <p><b>Camera: </b>{spec.setup}</p>
              <p className="mt-1"><b>Start: </b>{spec.start}</p>
              <p className="mt-1"><b>Counts when: </b>{spec.completion}</p>
            </div>
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-fog">Voice announcements</p>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(FREQUENCY_LABELS) as Frequency[]).map((f) => <Chip key={f} active={voice.frequency === f} onClick={() => changeVoice({ frequency: f })}>{FREQUENCY_LABELS[f]}</Chip>)}
              </div>
            </div>
            <p className="text-xs text-fog">Camera counting is an estimate and can’t tell you your form is safe. Stop if anything hurts.</p>
            <Button className="w-full" onClick={() => setPhase('ready')}>Continue</Button>
          </div>
        )}

        {live && (
          <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="display text-2xl">{exerciseById(job.exerciseId).name}</h2>
              <span className="shrink-0 text-sm font-bold text-fog">Set {setNumber} of {Math.max(job.sets, setNumber)}</span>
            </div>
            <div className="flex justify-between gap-2 text-xs font-bold text-fog">
              <span>{clock(elapsed)}</span>
              {!manual && <span>{paused ? 'Paused' : pose && cameraOn ? pose.phase : '—'}</span>}
              {!manual && <span className={cx(confidence >= 70 ? 'text-lime' : confidence >= 45 ? 'text-chalk' : 'text-ember')}>Visibility {cameraOn ? `${confidence}%` : 'off'}</span>}
            </div>
            <p role="status" className="min-h-10 rounded-2xl bg-raised px-3 py-2 text-sm font-bold">
              {paused ? 'Paused.' : manual ? (spec.kind === 'hold' ? 'The timer runs while the set is active.' : 'Tap after each rep.')
                : !cameraOn ? 'Camera is off.' : phase === 'ready' && pose?.status === 'tracking' ? 'You’re in view. Press Start set.' : (pose?.feedback ?? 'Move fully into frame.')}
            </p>
            {phase === 'ready' && (
              <>
                <Button className="w-full" disabled={!manual && !cameraOn} onClick={startCountdown}><Play size={16} /> Start set</Button>
                <div className="flex gap-2">
                  <Button variant="ghost" className="flex-1" onClick={() => setPhase('setup')}>Change exercise</Button>
                  {done.length > 0 && <Button variant="ghost" className="flex-1" onClick={finishWorkout}>Finish workout</Button>}
                </div>
              </>
            )}
            {phase === 'countdown' && <Button variant="ghost" className="w-full" onClick={() => setPhase('ready')}>Cancel</Button>}
            {phase === 'active' && (
              <div className="flex gap-2">
                <Button variant="ghost" className="flex-1" onClick={paused ? resume : pause}>
                  {paused ? <><Play size={16} /> Resume</> : <><Pause size={16} /> Pause</>}
                </Button>
                <Button className="flex-1" onClick={finishSet}><Check size={16} /> Finish set</Button>
              </div>
            )}
            <p className="text-xs text-fog">Stop if you feel pain or dizziness.</p>
          </div>
        )}

        {phase === 'review' && (
          <div className="space-y-4">
            <h2 className="display text-3xl">Check your set</h2>
            <p className="text-sm text-fog">
              {manual ? 'You counted' : 'The camera counted'} {value} {unit}
              {!manual && !!pose?.partials && `, plus ${pose.partials} incomplete`}. Correct it if needed.
            </p>
            <div className="flex items-center justify-between font-bold">{spec.kind === 'hold' ? 'Seconds' : 'Reps'} <Stepper label="counted" value={reviewed} min={0} max={600} onChange={setReviewed} /></div>
            {!['bodyweight','resistance tube'].includes(exerciseById(job.exerciseId).equipment) && (
              <Field label="Weight (kg)"><NumberInput label="Weight in kg" value={weight} max={500} onChange={setWeight} /></Field>
            )}
            <Button className="w-full" disabled={reviewed < 1} onClick={accept}><Check size={16} /> Save set</Button>
            <Button variant="danger" className="w-full" onClick={() => { setLeaving(false); setReviewed(0); freshTracker(spec); setPhase('ready') }}>Discard set</Button>
          </div>
        )}

        {phase === 'rest' && (
          <div className="space-y-3">
            <p className="text-sm font-bold">{setsComplete ? `All ${job.sets} sets of ${exerciseById(job.exerciseId).name} done.` : `Next: set ${setNumber} of ${job.sets}.`}</p>
            {!setsComplete && <Button className="w-full" onClick={() => { freshTracker(spec); setElapsed(0); setPhase('ready') }}>Skip rest</Button>}
            {setsComplete && nextJob && <Button className="w-full" onClick={() => { choose(nextJob); setElapsed(0); setPhase('ready') }}>Next: {exerciseById(nextJob.exerciseId).name}</Button>}
            {setsComplete && <Button variant="ghost" className="w-full" onClick={() => { freshTracker(spec); setElapsed(0); setPhase('ready') }}>Do another set</Button>}
            {setsComplete && !nextJob && <Button variant="ghost" className="w-full" onClick={() => { camera.stop(); setPhase('setup') }}>Choose another exercise</Button>}
            <Button variant={setsComplete && !nextJob ? 'primary' : 'ghost'} className="w-full" onClick={finishWorkout}>Finish workout</Button>
          </div>
        )}

        {phase === 'summary' && (
          <div className="space-y-4">
            <h1 className="display text-4xl">Workout saved</h1>
            <ul className="space-y-2">
              {done.map((s, i) => (
                <li key={i} className="flex justify-between gap-3 rounded-2xl border border-line px-4 py-3 text-sm">
                  <b>{exerciseById(s.exerciseId).name}</b>
                  <span className="text-fog">{s.reps} {exerciseById(s.exerciseId).measure === 'sec' ? 'sec' : 'reps'}{s.weight ? ` @ ${s.weight} kg` : ''}</span>
                </li>
              ))}
            </ul>
            {record.current.workoutId && <FeedbackForm workoutId={record.current.workoutId} />}
            <Button className="w-full" onClick={() => navigate('/')}>Done</Button>
          </div>
        )}
      </div>
    </div>
  )
}
