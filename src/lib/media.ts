import type { ExerciseClip, ExerciseMedia, VideoView } from '../types'

const labels = { primary: 'Demo', front: 'Front view', side: 'Side view' }
const views = Object.keys(labels) as VideoView[]

// Only the generated index may name a bundled asset. Reject ambiguous external
// spellings (encoded separators, dot segments, repeated slashes, redirects).
export function eligibleClip(id: string, view: VideoView, clip: ExerciseClip) {
  if (!views.includes(view) || clip.verification !== 'verified' || !/^[a-f0-9]{64}$/.test(clip.sha256)
    || typeof clip.license !== 'string' || !clip.license.trim() || !['ai_generated', 'professional', 'community'].includes(clip.source)) return false
  const url = clip.url
  if (clip.bundled) {
    if (view === 'primary' || !/^[a-z0-9_-]+$/.test(id)) return false
    return ['mp4', 'webm'].some((ext) => url === `/media/exercises/${id}/${view}.${clip.sha256}.${ext}`)
  }
  try {
    const parsed = new URL(url)
    const path = parsed.pathname
    const normalized = decodeURIComponent(path).replace(/\/+/g, '/').toLowerCase()
    return parsed.protocol === 'https:' && url === parsed.origin + path
      && !normalized.startsWith('/media/exercises/') && !path.includes('//')
      && /^\/[a-zA-Z0-9._~/-]+\.(mp4|webm)$/.test(path)
  } catch {
    return false
  }
}

/** A legacy URL or an exercise-wide status carries no per-view approval. */
export function videoViews(media?: ExerciseMedia) {
  const id = media?.exerciseId
  if (!id) return []
  return views.flatMap((view) => {
    const clip = media.clips?.[view]
    return clip && eligibleClip(id, view, clip) ? [{ ...clip, id, view, label: labels[view] }] : []
  })
}

export type PlayableView = ReturnType<typeof videoViews>[number]

// A URL (even one containing a digest) is a locator. Give the video element
// only a Blob made from the exact bytes checked against the reviewed digest.
export async function verifiedVideo(clip: PlayableView, signal: AbortSignal): Promise<Blob> {
  if (!eligibleClip(clip.id, clip.view, clip)) throw new Error('Unapproved video')
  const response = await fetch(clip.url, { signal, credentials: 'omit', redirect: 'error' })
  if (!response.ok || !response.body || response.redirected) throw new Error('Video unavailable')
  const reader = response.body.getReader()
  const parts: BlobPart[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > 20_000_000) {
      await reader.cancel()
      throw new Error('Video too large')
    }
    parts.push(value)
  }
  const blob = new Blob(parts, { type: clip.url.endsWith('.mp4') ? 'video/mp4' : 'video/webm' })
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  const hex = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
  if (!size || hex !== clip.sha256) throw new Error('Video differs from approved content')
  return blob
}
