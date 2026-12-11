/** Reads demonstration media from the shared `exercise_media` table when a backend is configured. */
import { useEffect, useState } from 'react'
import type { ExerciseMedia, VerificationStatus } from '../types'
import localIndex from '../data/mediaIndex.json'
import { supabase } from './supabase'

/** Videos shipped with the app, written by `npm run media`. */
const LOCAL = localIndex as Record<string, ExerciseMedia>

export interface MediaRow {
  view: 'primary' | 'front' | 'side'
  video_url: string | null
  thumbnail_url: string | null
  source: NonNullable<ExerciseMedia['source']>
  verification_status: VerificationStatus
  exercises: { key: string } | null
}

const RANK: Record<string, number> = { verified: 3, pending: 2, unverified: 1 }
const secure = (url: string | null) => (url?.startsWith('https://') ? url : undefined)

/** One media record per exercise. Verified rows win; rejected and non-https ones are ignored. */
export function toMedia(rows: MediaRow[]): Record<string, ExerciseMedia> {
  const out: Record<string, ExerciseMedia> = {}
  const best = [...rows]
    .filter((r) => r.exercises && r.verification_status !== 'rejected' && secure(r.video_url))
    .sort((a, b) => RANK[b.verification_status] - RANK[a.verification_status] || Number(b.source === 'professional') - Number(a.source === 'professional'))
  const taken = new Set<string>()
  for (const r of best) {
    const key = r.exercises!.key
    if (taken.has(`${key}|${r.view}`)) continue
    taken.add(`${key}|${r.view}`)
    const media = (out[key] ??= { source: r.source, verification: r.verification_status })
    media[r.view === 'primary' ? 'videoUrl' : r.view === 'front' ? 'frontViewUrl' : 'sideViewUrl'] = r.video_url!
    media.thumbnailUrl ??= secure(r.thumbnail_url)
    // The label must not claim more than the least-checked video shown.
    if (RANK[r.verification_status] < RANK[media.verification!]) media.verification = r.verification_status
  }
  return out
}

let cache: Promise<Record<string, ExerciseMedia>> | null = null

function loadMedia() {
  if (!supabase) return Promise.resolve({})
  cache ??= Promise.resolve(
    supabase.from('exercise_media').select('view, video_url, thumbnail_url, source, verification_status, exercises(key)'),
  ).then(
    ({ data, error }) => {
      if (error) throw error
      return toMedia(data as unknown as MediaRow[])
    },
  ).catch(() => {
    cache = null // offline: try again next time
    return {}
  })
  return cache
}

export function useExerciseMedia(exerciseId: string, fallback?: ExerciseMedia) {
  const [found, setFound] = useState<{ id: string; media?: ExerciseMedia }>()
  useEffect(() => {
    let live = true
    void loadMedia().then((all: Record<string, ExerciseMedia>) => live && setFound({ id: exerciseId, media: all[exerciseId] }))
    return () => { live = false }
  }, [exerciseId])
  return (found?.id === exerciseId ? found.media : undefined) ?? LOCAL[exerciseId] ?? fallback
}
