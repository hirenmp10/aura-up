import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const VIEWS = ['front', 'side', 'thumbnail']
export const SOURCES = ['ai_generated', 'professional', 'community']
export const STATUSES = ['unverified', 'pending', 'verified', 'rejected']
const EXTENSIONS = { front: ['mp4', 'webm'], side: ['mp4', 'webm'], thumbnail: ['jpg', 'png', 'webp'] }
const MAX_BYTES = { front: 20e6, side: 20e6, thumbnail: 1e6 }

const starts = (bytes, offset, ...values) => values.every((v, i) => bytes[offset + i] === v)
const ascii = (bytes, offset, text) => starts(bytes, offset, ...[...text].map((c) => c.charCodeAt(0)))

/** Checks the file's first bytes match its extension, so a renamed or broken file is caught. */
export function checkFile(view, extension, bytes) {
  if (!EXTENSIONS[view]?.includes(extension)) return `${view} must be ${EXTENSIONS[view]?.join(' or ')}`
  if (!bytes.length) return 'file is empty'
  if (bytes.length > MAX_BYTES[view]) return `file is over ${MAX_BYTES[view] / 1e6} MB`
  const ok = {
    mp4: () => ascii(bytes, 4, 'ftyp'),
    webm: () => starts(bytes, 0, 0x1a, 0x45, 0xdf, 0xa3),
    jpg: () => starts(bytes, 0, 0xff, 0xd8, 0xff),
    png: () => starts(bytes, 0, 0x89, 0x50, 0x4e, 0x47),
    webp: () => ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP'),
  }[extension]()
  return ok ? null : `contents are not a ${extension} file`
}

export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
export const assetName = (view, asset) => `${view}.${asset.sha256}.${asset.extension}`
const publicUrl = (id, view, asset) => `/media/exercises/${id}/${assetName(view, asset)}`

export function validAsset(view, asset) {
  return asset && EXTENSIONS[view].includes(asset.extension) && /^[a-f0-9]{64}$/.test(asset.sha256)
    && SOURCES.includes(asset.source) && typeof asset.license === 'string' && !!asset.license.trim()
    && STATUSES.includes(asset.verification)
}

// Old publications may still be referenced by open workouts. Check even files
// outside the current index before Vite copies public/ into the production build.
export function checkPublished(folder) {
  const problems = []
  if (!existsSync(folder)) return problems
  for (const dir of readdirSync(folder, { withFileTypes: true })) {
    if (dir.name === 'README.md' && dir.isFile()) continue
    if (!dir.isDirectory()) {
      problems.push(`Unexpected public media: ${dir.name}`)
      continue
    }
    for (const file of readdirSync(join(folder, dir.name), { withFileTypes: true })) {
      const path = join(dir.name, file.name)
      const match = /^(front|side|thumbnail)\.([a-f0-9]{64})\.([a-z0-9]+)$/.exec(file.name)
      if (!file.isFile() || !match) {
        problems.push(`${path}: unexpected publication, import and review outside public/`)
        continue
      }
      const [, view, sha256, extension] = match
      const bytes = readFileSync(join(folder, path))
      const error = checkFile(view, extension, bytes)
      if (error || sha256 !== digest(bytes)) problems.push(`${path}: ${error ?? 'published digest mismatch'}`)
    }
  }
  return problems
}

// Never infer a review from a filename or a legacy exercise-wide flag.
export function buildManifest(exercises, poses, previous, readAsset) {
  const kept = new Map((previous?.exercises ?? []).map((e) => [e.exerciseId, e]))
  const problems = []
  const entries = exercises.map((e) => {
    const pose = poses[e.id]
    if (!pose) problems.push(`${e.id}: no pose description in src/data/exercisePoses.json`)
    const old = kept.get(e.id) ?? {}
    const entry = {
      exerciseId: e.id,
      exerciseName: e.name,
      primaryMuscles: e.primaryMuscles,
      secondaryMuscles: e.secondaryMuscles,
      requiredEquipment: e.requiredEquipment,
      cameraAngle: pose?.[0] ?? null,
      startPosition: pose?.[1] ?? null,
      endPosition: pose?.[2] ?? null,
      expectedMovement: pose?.[3] ?? null,
      demonstrationInstructions: e.instructions,
      views: {},
    }
    for (const view of VIEWS) {
      const asset = old.views?.[view]
      if (!asset) continue
      if (!validAsset(view, asset)) {
        problems.push(`${e.id} ${view}: invalid digest, format, source, licence or review status`)
        continue
      }
      const bytes = readAsset(e.id, view, asset)
      // Private files are ignored by Git. Retain their metadata in a fresh checkout
      // without relaxing validation of present candidates or published files.
      if (bytes == null && asset.verification !== 'verified') {
        entry.views[view] = asset
        continue
      }
      const error = !bytes ? 'missing file' : checkFile(view, asset.extension, bytes)
      if (error || digest(bytes) !== asset.sha256) {
        problems.push(`${e.id} ${view}: ${error || 'digest mismatch'}. Reimport and review the file.`)
        continue
      }
      entry.views[view] = asset
    }
    return entry
  })
  return { manifest: { version: 2, mediaRoot: 'public/', exercises: entries }, problems }
}

export function appIndex(manifest) {
  const out = {}
  for (const { exerciseId, views } of manifest.exercises) {
    const clips = {}
    for (const view of ['front', 'side']) {
      const asset = views?.[view]
      if (!validAsset(view, asset) || asset.verification !== 'verified') continue
      const { source, license, sha256, verification } = asset
      clips[view] = { source, license, sha256, verification, url: publicUrl(exerciseId, view, asset), bundled: true }
    }
    if (!Object.keys(clips).length) continue
    const thumbnail = views.thumbnail
    out[exerciseId] = { exerciseId, clips }
    if (validAsset('thumbnail', thumbnail) && thumbnail.verification === 'verified') {
      out[exerciseId].thumbnailUrl = publicUrl(exerciseId, 'thumbnail', thumbnail)
    }
  }
  return out
}

export const missingMedia = (manifest) =>
  manifest.exercises.map((e) => ({ id: e.exerciseId, missing: VIEWS.filter((v) => e.views?.[v]?.verification !== 'verified') })).filter((x) => x.missing.length)

/**
 * What a technique reviewer confirms, watching the clip at 1× and 0.5×. Every item must be "pass";
 * one "fail" or a missing answer keeps the clip unpublished.
 */
export const REVIEW_CHECKS = {
  start_position: 'Start position matches the written start position',
  end_position: 'End position matches the written end position',
  movement_path: 'Movement path matches the written description, with no extra or missing phase',
  range_of_motion: 'Range of motion is appropriate for the listed level, not exaggerated',
  control: 'Tempo is controlled; no momentum, bouncing or locked-out joints that the cues warn against',
  alignment: 'Spine, knee and shoulder alignment would not teach an unsafe habit',
  equipment: 'Equipment shown is the equipment listed, set up safely (anchors, bench, collars, handles)',
  cues_agree: 'Nothing in the clip contradicts the app’s written cues',
  camera: 'The camera angle shows the joints the cues talk about',
  likeness_and_rights: 'No identifiable person without a signed release; no third-party logos, music or footage',
}

/** A still image shows one moment: only the checks a single frame can answer. */
const STILL_CHECKS = ['start_position', 'alignment', 'equipment', 'likeness_and_rights']
const checksFor = (view) => (view === 'thumbnail' ? STILL_CHECKS : Object.keys(REVIEW_CHECKS))

const iso = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)

/** Problems with a technique review, or [] when it approves exactly this file. */
export function checkReview(review, { id, view, sha256, license }) {
  if (!review || typeof review !== 'object') return ['no review file']
  const problems = []
  if (review.exerciseId !== id || review.view !== view) problems.push('review is for a different exercise or view')
  if (review.sha256 !== sha256) problems.push('review is for a different file (SHA-256 differs)')
  if (!review.reviewer?.name?.trim()) problems.push('reviewer name missing')
  if (!review.reviewer?.qualification?.trim()) problems.push('reviewer qualification missing (e.g. certified strength coach, physiotherapist)')
  if (!iso(review.reviewedOn)) problems.push('reviewedOn must be YYYY-MM-DD')
  if (view !== 'thumbnail' && !(review.watchedAt?.includes('1x') && review.watchedAt?.includes('0.5x'))) problems.push('the clip must be watched at 1x and 0.5x')
  if (review.license !== license) problems.push('licence in the review differs from the imported licence')
  for (const key of checksFor(view)) {
    const label = REVIEW_CHECKS[key]
    const answer = review.checks?.[key]
    if (answer !== 'pass') problems.push(`${label}: ${answer === 'fail' ? 'failed' : 'not answered'}${review.notes?.[key] ? ` (${review.notes[key]})` : ''}`)
  }
  return problems
}

export const reviewPath = (root, id, view, sha256) => join(root, 'media-reviews', `${id}.${view}.${sha256.slice(0, 16)}.json`)

/** A blank review for a pending candidate, with the written description to compare against. */
export const reviewTemplate = (entry, view, asset) => ({
  exerciseId: entry.exerciseId, view, sha256: asset.sha256, license: asset.license, source: asset.source,
  compareWith: {
    name: entry.exerciseName, startPosition: entry.startPosition, endPosition: entry.endPosition,
    expectedMovement: entry.expectedMovement, cues: entry.demonstrationInstructions, equipment: entry.requiredEquipment,
  },
  reviewer: { name: '', qualification: '' },
  reviewedOn: '',
  watchedAt: [],
  checks: Object.fromEntries(checksFor(view).map((k) => [k, ''])),
  notes: {},
})
