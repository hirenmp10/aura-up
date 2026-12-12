import type { ExerciseMedia } from '../types'

// Imports replace files at stable paths. Only the generated index can approve
// those paths, even when a database row or legacy URL has an older approval.
export function externalVideo(url?: string | null) {
  if (!url) return undefined
  try {
    const path = new URL(url, 'https://local.invalid/').pathname
    return decodeURIComponent(path).startsWith('/media/exercises/') ? undefined : url
  } catch {
    return undefined // malformed URLs are ineligible too
  }
}

/** Playable views for an exercise. Require explicit approval even for direct URLs. */
export function videoViews(media?: ExerciseMedia) {
  if (media?.verification !== 'verified') return []
  return [
    { label: 'Demo', url: externalVideo(media.videoUrl) },
    { label: 'Front view', url: media.frontViewUrl },
    { label: 'Side view', url: media.sideViewUrl },
  ].filter((v): v is { label: string; url: string } => !!v.url)
}
