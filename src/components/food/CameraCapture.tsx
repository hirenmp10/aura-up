/**
 * Live camera viewfinder with a framing guide drawn over the picture, or a file picker where the camera isn't
 * available (no permission, desktop without a camera, or an insecure page). Nothing is recorded or uploaded here;
 * the caller gets one still frame.
 */
import { Camera, ImagePlus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../ui'

export function CameraCapture({ hint, onPhoto }: { hint: string; onPhoto: (photo: Blob) => void }) {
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

  const snap = () => {
    const v = video.current
    if (!v || !v.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = v.videoWidth
    canvas.height = v.videoHeight
    canvas.getContext('2d')!.drawImage(v, 0, 0)
    canvas.toBlob((b) => { if (b) { stream?.getTracks().forEach((t) => t.stop()); onPhoto(b) } }, 'image/jpeg', 0.9)
  }

  const picker = (
    <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full border border-line px-4 text-sm font-bold">
      <ImagePlus size={16} /> {failed ? 'Take or choose a photo' : 'Choose a photo instead'}
      <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" data-testid="photo-input"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhoto(f) }} />
    </label>
  )

  if (failed) return <div className="space-y-3"><p className="text-sm text-fog">The camera isn’t available here, so pick a photo instead.</p>{picker}</div>
  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-3xl bg-ink">
        <video ref={video} playsInline muted className="aspect-[3/4] w-full object-cover" aria-label="Camera preview" />
        {/* The framing guide: an overlay on the live picture, not a measurement. */}
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="aspect-square w-3/4 rounded-full border-2 border-dashed border-lime/80 shadow-[0_0_0_999px_rgba(15,17,18,0.35)]" />
        </div>
        <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-xs font-bold text-chalk drop-shadow">{hint}</p>
      </div>
      <Button className="w-full" disabled={!stream} onClick={snap}><Camera size={16} /> Capture</Button>
      {picker}
    </div>
  )
}
