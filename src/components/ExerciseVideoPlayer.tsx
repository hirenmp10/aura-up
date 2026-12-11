import { Maximize, Pause, Play, VideoOff } from 'lucide-react'
import { useRef, useState } from 'react'
import { videoViews } from '../lib/media'
import type { ExerciseMedia } from '../types'
import { Chip, cx } from './ui'

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5]

/**
 * Demonstration player. Shows an honest placeholder when there is no video. Nothing plays or
 * downloads until the user presses play, which also respects reduced-motion preferences.
 */
export function ExerciseVideoPlayer({ media, title }: { media?: ExerciseMedia; title: string }) {
  const views = videoViews(media)
  const [view, setView] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [failed, setFailed] = useState(false)
  const [loop, setLoop] = useState(true)
  const video = useRef<HTMLVideoElement>(null)
  const current = views[Math.min(view, views.length - 1)]

  if (!current) {
    return (
      <p className="flex items-center gap-2 rounded-2xl border border-dashed border-line px-4 py-3 text-sm text-fog">
        <VideoOff size={18} /> No demonstration video yet. Follow the written steps.
      </p>
    )
  }

  const toggle = () => {
    const v = video.current!
    if (v.paused) void v.play().catch(() => setFailed(true))
    else v.pause()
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
    <figure>
      {views.length > 1 && (
        <div className="mb-2 flex gap-2">
          {views.map((v, i) => <Chip key={v.label} active={i === view} onClick={() => { setView(i); setPlaying(false); setFailed(false) }}>{v.label}</Chip>)}
        </div>
      )}
      {failed ? (
        <p role="alert" className="rounded-2xl border border-line p-4 text-sm text-fog">The video couldn’t be loaded. Follow the written steps.</p>
      ) : (
        <video
          key={current.url} ref={video} src={current.url} poster={media?.thumbnailUrl} loop={loop} muted playsInline preload={media?.thumbnailUrl ? 'none' : 'metadata'}
          aria-label={`${title} demonstration, ${current.label}`} className="aspect-video w-full rounded-2xl bg-black object-contain"
          onClick={toggle} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setFailed(true)}
          onLoadedMetadata={(e) => { e.currentTarget.playbackRate = speed }}
        />
      )}
      {!failed && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" className={cx(btn, '!bg-lime text-ink')} aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>{playing ? <Pause size={17} /> : <Play size={17} />}</button>
          <select aria-label="Playback speed" value={speed} className="h-10 rounded-full bg-raised px-3 text-sm font-bold"
            onChange={(e) => changeSpeed(Number(e.target.value))}>
            {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
          </select>
          <Chip active={speed < 1} onClick={() => changeSpeed(speed < 1 ? 1 : 0.5)}>Slow motion</Chip>
          <Chip active={loop} onClick={() => setLoop(!loop)}>Loop</Chip>
          <button type="button" className={cx(btn, 'ml-auto')} aria-label="Fullscreen" onClick={fullscreen}><Maximize size={17} /></button>
        </div>
      )}
      <figcaption className="mt-1 text-xs text-fog">
        {media?.source === 'ai_generated' ? 'AI-generated demonstration' : 'Demonstration video'} · {media?.verification === 'verified' ? 'Professionally verified' : 'Not yet verified'}
      </figcaption>
    </figure>
  )
}
