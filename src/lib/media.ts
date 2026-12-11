import type { ExerciseMedia } from '../types'

/** Playable views for an exercise. Empty when there is no media or it was rejected. */
export function videoViews(media?: ExerciseMedia) {
  if (!media || media.verification === 'rejected') return []
  return [
    { label: 'Demo', url: media.videoUrl },
    { label: 'Front view', url: media.frontViewUrl },
    { label: 'Side view', url: media.sideViewUrl },
  ].filter((v): v is { label: string; url: string } => !!v.url)
}
