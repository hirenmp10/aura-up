/** Owns the camera stream, the pose model and the inference loop, and releases all three. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { cameraError, closeCamera, hasSeveralCameras, openCamera, type Facing } from '../../vision/camera'
import type { PoseDetector } from '../../vision/detector'
import type { Landmark, PoseFrame } from '../../vision/geometry'
import { startLoop } from '../../vision/loop'

export type CameraState = 'off' | 'starting' | 'on'

const BONES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32],
]

function draw(canvas: HTMLCanvasElement, video: HTMLVideoElement, landmarks: Landmark[] | null) {
  const { videoWidth: w, videoHeight: h } = video
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h })
  const g = canvas.getContext('2d')
  if (!g) return
  g.clearRect(0, 0, w, h)
  if (!landmarks) return
  const seen = (i: number) => (landmarks[i]?.visibility ?? 0) > 0.5
  g.lineWidth = Math.max(3, w / 160)
  g.strokeStyle = '#c8f542'
  g.fillStyle = '#ffffff'
  for (const [a, b] of BONES) {
    if (!seen(a) || !seen(b)) continue
    g.beginPath()
    g.moveTo(landmarks[a].x * w, landmarks[a].y * h)
    g.lineTo(landmarks[b].x * w, landmarks[b].y * h)
    g.stroke()
  }
  for (const i of new Set(BONES.flat())) {
    if (!seen(i)) continue
    g.beginPath()
    g.arc(landmarks[i].x * w, landmarks[i].y * h, g.lineWidth, 0, Math.PI * 2)
    g.fill()
  }
}

/** `tracking` turns inference on and off; the camera itself only changes on request. */
export function usePoseCamera(tracking: boolean, onFrame: (frame: PoseFrame) => void) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const detector = useRef<PoseDetector | null>(null)
  /** bumped on every start and stop, so a slow start that was cancelled cleans up after itself */
  const generation = useRef(0)
  const frameHandler = useRef(onFrame)
  frameHandler.current = onFrame
  const [state, setState] = useState<CameraState>('off')
  const [error, setError] = useState<string | null>(null)
  const [facing, setFacing] = useState<Facing>('user')
  const [canSwitch, setCanSwitch] = useState(false)

  const release = useCallback(() => {
    generation.current++
    closeCamera(stream.current)
    stream.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    canvasRef.current?.getContext('2d')?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height)
  }, [])

  const stop = useCallback(() => {
    release()
    setState('off')
  }, [release])

  const start = useCallback(async (wanted: Facing) => {
    release()
    const mine = generation.current
    setError(null)
    setState('starting')
    setFacing(wanted)
    let opened: MediaStream
    try {
      opened = await openCamera(wanted)
    } catch (e) {
      if (mine === generation.current) {
        setError(cameraError(e))
        setState('off')
      }
      return
    }
    if (mine !== generation.current) return closeCamera(opened)
    stream.current = opened
    try {
      const video = videoRef.current!
      video.srcObject = opened
      await video.play()
      if (!detector.current) {
        const { createPoseDetector } = await import('../../vision/detector')
        const created = await createPoseDetector()
        if (mine !== generation.current) return created.close()
        detector.current = created
      }
      if (mine !== generation.current) return
      setState('on')
      void hasSeveralCameras().then(setCanSwitch)
    } catch (e) {
      if (mine !== generation.current) return
      release()
      setState('off')
      setError((e as Error).name === 'ModelMissingError' ? (e as Error).message : 'Pose detection couldn’t start on this device. You can use manual counting.')
    }
  }, [release])

  useEffect(() => {
    if (state !== 'on' || !tracking) return
    let lastVideoTime = -1
    return startLoop(
      (now) => {
        const video = videoRef.current
        if (!video || !detector.current || video.readyState < 2 || !video.videoWidth || video.currentTime === lastVideoTime || document.hidden) return
        lastVideoTime = video.currentTime
        const landmarks = detector.current.detect(video, now)
        if (canvasRef.current) draw(canvasRef.current, video, landmarks)
        frameHandler.current({ t: now, landmarks, aspect: video.videoWidth / video.videoHeight })
      },
      () => {
        stop()
        setError('Pose detection stopped unexpectedly. Turn the camera on again, or use manual counting.')
      },
    )
  }, [state, tracking, stop])

  // Leaving the screen releases the camera and the model.
  useEffect(() => () => {
    release()
    detector.current?.close()
    detector.current = null
  }, [release])

  return { videoRef, canvasRef, state, error, facing, canSwitch, start, stop }
}
