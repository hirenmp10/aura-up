/** Camera access. Nothing here runs until the user taps a button. */
export type Facing = 'user' | 'environment'

export const cameraSupported = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

export function cameraError(error: unknown) {
  const name = (error as { name?: string } | null)?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera permission was denied. Allow it in your browser’s site settings, or use manual counting.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No suitable camera was found. You can use manual counting.'
  if (name === 'NotReadableError' || name === 'AbortError') return 'The camera is busy in another app. Close it and try again, or use manual counting.'
  return 'The camera couldn’t start. You can use manual counting.'
}

export async function openCamera(facing: Facing): Promise<MediaStream> {
  if (!cameraSupported()) throw Object.assign(new Error('unsupported'), { name: 'Unsupported' })
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: facing }, width: { ideal: 640 }, height: { ideal: 480 } },
  })
}

export const closeCamera = (stream: MediaStream | null) => stream?.getTracks().forEach((t) => t.stop())

/** True when switching between front and rear is likely to work. Labels need permission first. */
export async function hasSeveralCameras() {
  try {
    return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').length > 1
  } catch {
    return false
  }
}
