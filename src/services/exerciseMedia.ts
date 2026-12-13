import { useEffect, useState } from 'react'
import type { ExerciseClip, ExerciseMedia, VerificationStatus, VideoView } from '../types'
import { eligibleClip } from '../lib/media'
import localIndex from '../data/mediaIndex.json'
import { supabase } from './supabase'

const LOCAL = localIndex as Record<string, ExerciseMedia>

export interface MediaRow {
  view: VideoView
  video_url: string | null
  asset_sha256?: string | null
  license?: string | null
  source: ExerciseClip['source']
  verification_status?: VerificationStatus
  exercises: { key: string } | null
}

/** Filter before grouping so one row cannot transfer approval or attribution to another. */
export function toMedia(rows: MediaRow[]): Record<string, ExerciseMedia> {
  const out: Record<string, ExerciseMedia> = {}
  const best = [...rows].sort((a, b) => Number(b.source === 'professional') - Number(a.source === 'professional'))
  for (const row of best) {
    const id = row.exercises?.key
    if (!id || !row.video_url || !row.asset_sha256 || !row.license || row.verification_status !== 'verified') continue
    const clip: ExerciseClip = {
      url: row.video_url, sha256: row.asset_sha256, source: row.source,
      license: row.license, verification: row.verification_status,
    }
    if (!eligibleClip(id, row.view, clip)) continue
    const media = out[id] ??= { exerciseId: id }
    const clips = media.clips ??= {}
    clips[row.view] ??= clip
  }
  return out
}

let cache: Promise<Record<string, ExerciseMedia>> | null = null

function loadMedia() {
  if (!supabase) return Promise.resolve({})
  cache ??= Promise.resolve(
    supabase.from('exercise_media').select('view, video_url, asset_sha256, source, license, verification_status, exercises(key)'),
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

export function useExerciseMedia(exerciseId: string) {
  const [found, setFound] = useState<ExerciseMedia>()
  useEffect(() => {
    let live = true
    void loadMedia().then((all: Record<string, ExerciseMedia>) => live && setFound(all[exerciseId]))
    return () => { live = false }
  }, [exerciseId])
  // There is no content identity for legacy catalogue URL fields.
  const local = LOCAL[exerciseId]
  if (found?.exerciseId !== exerciseId) return local
  return { ...local, exerciseId, clips: { ...local?.clips, ...found.clips } }
}
