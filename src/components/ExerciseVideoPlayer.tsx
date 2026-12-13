import { Maximize, Pause, Play, VideoOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { videoViews, verifiedVideo, type PlayableView } from '../lib/media'
import type { ExerciseMedia } from '../types'
import { Chip, cx } from './ui'

const SOURCE_LABELS = {
  ai_generated: 'AI-generated demonstration',
  professional: 'Professional demonstration',
  community: 'Community demonstration',
}

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5]

/**
 * Demonstration player. Shows an honest placeholder when there is no video. Nothing plays or
 * downloads until the user presses play, which also respects reduced-motion preferences.
 */
export function ExerciseVideoPlayer({ media, title }: { media?: ExerciseMedia; title: string }) {
  const views = videoViews(media)
  const [view, setView] = useState(0)
  const current = views[Math.min(view, views.length - 1)]

  if (!current) {
    return (
      <p className="flex items-center gap-2 rounded-2xl border border-dashed border-line px-4 py-3 text-sm text-fog">
        <VideoOff size={18} /> No demonstration video yet. Follow the written steps.
      </p>
    )
  }

  return (
    <figure>
      {views.length > 1 && (
        <div className="mb-2 flex gap-2">
          {views.map((v, i) => <Chip key={v.view} active={v === current} onClick={() => setView(i)}>{v.label}</Chip>)}
        </div>
      )}
      <ClipPlayer key={`${current.view}:${current.sha256}:${current.url}`} current={current} title={title}
        poster={current.bundled ? media?.thumbnailUrl : undefined} />
    </figure>
  )
}

function ClipPlayer({ current, title, poster }: { current: PlayableView; title: string; poster?: string }) {
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [failed, setFailed] = useState(false)
  const [loop, setLoop] = useState(true)
  const video = useRef<HTMLVideoElement>(null)
  const [loading, setLoading] = useState(false)
  const [checked, setChecked] = useState(false)
  const request = useRef<AbortController | null>(null)
  const objectUrl = useRef<string | null>(null)
  useEffect(() => () => {
    request.current?.abort()
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
  }, [])

  const toggle = async () => {
    const v = video.current
    if (!v || loading) return
    if (!v.paused) return v.pause()
    if (!objectUrl.current) {
      const controller = new AbortController()
      request.current = controller
      setLoading(true)
      try {
        const blob = await verifiedVideo(current, controller.signal)
        if (controller.signal.aborted) return
        objectUrl.current = URL.createObjectURL(blob)
        v.src = objectUrl.current
        setChecked(true)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
        return
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void v.play().catch(() => setFailed(true))
  }
  const changeSpeed = (s: number) => {
    setSpeed(s)
    if (video.current) video.current.playbackRate = s
  }
  const fullscreen = () => {
    const v = video.current as HTMLVideoElement & { webkitEnterFullscreen?: () => void }
    if (v.requestFullscreen) void v.requestFullscreen()
    else v.webkitEnterFullscreen?.() // iOS Safari
  }
  const btn = 'grid size-10 place-items-center rounded-full bg-raised'

  return (
    <>
      {failed ? (
        <p role="alert" className="rounded-2xl border border-line p-4 text-sm text-fog">The video couldn’t be loaded. Follow the written steps.</p>
      ) : (
        <video
          ref={video} poster={poster} loop={loop} muted playsInline preload="none"
          aria-label={`${title} demonstration, ${current.label}`} className="aspect-video w-full rounded-2xl bg-black object-contain"
          onClick={toggle} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setFailed(true)}
          onLoadedMetadata={(e) => { e.currentTarget.playbackRate = speed }}
        />
      )}
      {!failed && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" className={cx(btn, '!bg-lime text-ink')} disabled={loading} aria-label={loading ? 'Checking video' : playing ? 'Pause' : 'Play'} onClick={toggle}>{playing ? <Pause size={17} /> : <Play size={17} />}</button>
          <select aria-label="Playback speed" value={speed} className="h-10 rounded-full bg-raised px-3 text-sm font-bold"
            onChange={(e) => changeSpeed(Number(e.target.value))}>
            {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
          </select>
          <Chip active={speed < 1} onClick={() => changeSpeed(speed < 1 ? 1 : 0.5)}>Slow motion</Chip>
          <Chip active={loop} onClick={() => setLoop(!loop)}>Loop</Chip>
          <button type="button" className={cx(btn, 'ml-auto')} aria-label="Fullscreen" onClick={fullscreen}><Maximize size={17} /></button>
        </div>
      )}
      {!failed && (
        <figcaption className="mt-1 text-xs text-fog">
          {SOURCE_LABELS[current.source]} · Licence: {current.license}
          {loading ? ' · Checking video…' : checked ? ' · Professionally verified' : ''}
        </figcaption>
      )}
    </>
  )
}
