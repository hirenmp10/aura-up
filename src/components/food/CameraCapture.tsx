import { useConnection } from '../../services/connection'
/**
 * Live camera viewfinder with a framing guide drawn over the picture, or a file picker where the camera isn't
 * available (no permission, desktop without a camera, or an insecure page). Nothing is recorded or uploaded here;
 * the caller gets one still frame.
 */
import { Camera, ImagePlus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { groupFrame, type FoodBoxes } from '../../vision/food'
import { VISION_AVAILABLE } from '../../services/vision'
import { Button } from '../ui'

export function CameraCapture({ hint, onPhoto }: { hint: string; onPhoto: (photo: Blob, local?: FoodBoxes) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live: MediaStream | null = null
    let cancelled = false
    if (!navigator.mediaDevices?.getUserMedia) { setFailed(true); return }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false })
      .then((s) => {
        if (cancelled) { s.getTracks().forEach((t) => t.stop()); return }
        live = s
        setStream(s)
        if (video.current) { video.current.srcObject = s; void video.current.play().catch(() => {}) }
      })
      .catch(() => setFailed(true))
    return () => { cancelled = true; live?.getTracks().forEach((t) => t.stop()) }
  }, [])

  const online = useConnection() === 'online'
  const [labels, setLocal] = useState(false)
  const local = !online || labels
  const [boxes, setBoxes] = useState<FoodBoxes>([])
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const scanner = useRef<Awaited<ReturnType<typeof import('../../vision/food').createFoodScanner>> | null>(null)
  const frame = () => {
    const v = video.current
    if (!v || v.readyState < 2 || !v.videoWidth) return
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 800 / Math.max(v.videoWidth, v.videoHeight))
    canvas.width = Math.round(v.videoWidth * scale)
    canvas.height = Math.round(v.videoHeight * scale)
    canvas.getContext('2d')!.drawImage(v, 0, 0, canvas.width, canvas.height)
    return canvas
  }

  useEffect(() => {
    if (!local) return
    let cancelled = false
    let timer: number | undefined
    const fail = () => {
      if (cancelled) return
      setError('Live labels unavailable. Enter foods manually or retry when connected.')
      setStatus('')
      setBoxes([])
      scanner.current?.close()
      scanner.current = null
    }
    setError('')
    setStatus('Loading on-device scanner…')
    import('../../vision/food').then(m => m.createFoodScanner()).then(model => {
      if (cancelled) { model.close(); return }
      scanner.current = model
      const tick = () => {
        if (cancelled) return
        try {
          const image = !document.hidden && frame()
          const found = image ? model.scan(image) : []
          setBoxes(found)
          setStatus(found.length ? 'Check portions after capture.' : 'Scanning for supported foods…')
          timer = window.setTimeout(tick, 400)
        } catch { fail() }
      }
      tick()
    }).catch(fail)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      scanner.current?.close()
      scanner.current = null
    }
  }, [local])

  const snap = () => {
    const canvas = frame()
    if (!canvas) return
    // Detect on the exact captured frame, never a previous camera sample.
    let found: FoodBoxes | undefined
    try { if (local) found = scanner.current?.scan(canvas) ?? [] }
    catch { setError('Could not scan this frame. Try photo mode.'); return }
    canvas.toBlob(b => {
      if (b) onPhoto(b, found)
      else setError('Could not capture. Try again.')
    }, 'image/jpeg', 0.9)
  }

  const notice = online && VISION_AVAILABLE && <p className="text-xs text-fog">Photo mode sends one resized image to Cloudflare AI with your sharing permission. Keep faces and private details out of the frame.</p>
  const picker = (
    <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full border border-line px-4 text-sm font-bold">
      <ImagePlus size={16} /> {failed ? 'Take or choose a photo' : 'Choose a photo instead'}
      <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" data-testid="photo-input"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhoto(f) }} />
    </label>
  )

  if (failed) return <div className="space-y-3"><p className="text-sm text-fog">The camera isn’t available here, so pick a photo instead.</p>{notice}{picker}</div>
  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-3xl bg-ink">
        <video ref={video} playsInline muted className="block h-auto w-full" aria-label="Camera preview" />
        {local ? boxes.map((b,i) => (
          <div key={i} className="pointer-events-none absolute rounded-xl border-2 border-lime"
            style={{ left: b.x*100+'%', top: b.y*100+'%', width: b.w*100+'%', height: b.h*100+'%' }}>
            <span className="absolute left-0 top-0 w-max max-w-32 rounded-lg bg-ink/90 p-1 text-xs font-bold text-lime">{b.name} · ≈{b.kcal} kcal<br />{b.label} · {b.grams} g</span>
          </div>
        )) : <>
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="aspect-square h-3/4 max-w-full rounded-full border-2 border-dashed border-lime/80 shadow-[0_0_0_999px_rgba(15,17,18,0.35)]" />
        </div>
        <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-xs font-bold text-chalk drop-shadow">{hint}</p></>}
      </div>
      <button type="button" className="w-full rounded-2xl border border-line p-3 text-sm font-bold aria-pressed:bg-lime aria-pressed:text-ink"
        disabled={!online} aria-pressed={local} onClick={() => { setError(''); setBoxes([]); setLocal(!local) }}>Live labels · {local ? 'On' : 'Off'}</button>
      {local && <div className="space-y-1 text-xs text-fog">
        <p className="font-bold text-chalk">{status}</p>
        <p>On this device only · apple, banana, orange, carrot, broccoli and pizza. Each box assumes one standard serving. The camera cannot weigh food.</p>
        {groupFrame(boxes).map(b => <p key={b.name}>{b.name} × {b.count} · ≈{b.grams} g total</p>)}
      </div>}
      {error && <p role="alert">{error}</p>}
      {!local && notice}
      <Button className="w-full" disabled={!stream || (local && !scanner.current)} onClick={snap}><Camera size={16} /> Capture</Button>
      {!local && picker}
    </div>
  )
}
