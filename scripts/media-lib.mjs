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
    if (!pose) problems.push(`${e.id}: no pose description in scripts/media-poses.json`)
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
