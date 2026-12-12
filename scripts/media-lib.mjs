// Pure manifest building and validation, shared by scripts/media.mjs and the tests.

export const VIEWS = { front: 'frontVideo', side: 'sideVideo', thumbnail: 'thumbnail' }
export const SOURCES = ['ai_generated', 'professional', 'community']
export const STATUSES = ['unverified', 'pending', 'verified', 'rejected']
const EXTENSIONS = { front: ['mp4', 'webm'], side: ['mp4', 'webm'], thumbnail: ['jpg', 'png', 'webp'] }
const MAX_BYTES = { front: 20e6, side: 20e6, thumbnail: 1e6 }
const NAMES = { front: 'front', side: 'side', thumbnail: 'thumbnail' }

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

/** Where a file for this exercise and view belongs, relative to public/. */
export const mediaPath = (id, view, extension) => `media/exercises/${id}/${NAMES[view]}.${extension}`

/**
 * Builds the manifest from the exercise catalogue and the files that really exist.
 * `files` maps exercise id → { front|side|thumbnail: { extension, bytes } }.
 * Hand-edited fields (source, licence, verification) are kept from `previous`.
 */
export function buildManifest(exercises, poses, files = {}, previous = null) {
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
      frontVideo: null,
      sideVideo: null,
      thumbnail: null,
      verificationStatus: STATUSES.includes(old.verificationStatus) ? old.verificationStatus : 'unverified',
      mediaSource: old.mediaSource ?? null,
      license: old.license ?? null,
    }
    for (const [view, field] of Object.entries(VIEWS)) {
      const file = files[e.id]?.[view]
      if (!file) continue
      const error = checkFile(view, file.extension, file.bytes)
      if (error) problems.push(`${e.id} ${view}: ${error}`)
      else entry[field] = mediaPath(e.id, view, file.extension)
    }
    // Single clips use the original status. Once views have separate reviews,
    // a missing or invalid review never inherits approval from the other view.
    if (old.viewStatus || (entry.frontVideo && entry.sideVideo)) {
      entry.viewStatus = {}
      for (const view of ['front', 'side']) {
        const field = VIEWS[view]
        if (!entry[field]) continue
        const status = old.viewStatus ? old.viewStatus[view] : old[field] === entry[field] && old.verificationStatus
        entry.viewStatus[view] = STATUSES.includes(status) ? status : 'unverified'
      }
    }
    if (entry.frontVideo || entry.sideVideo) {
      if (!SOURCES.includes(entry.mediaSource)) problems.push(`${e.id}: set mediaSource (${SOURCES.join(', ')})`)
      if (!entry.license) problems.push(`${e.id}: record the licence before the video can be shown`)
    }
    return entry
  })
  for (const id of Object.keys(files)) {
    if (!exercises.some((e) => e.id === id)) problems.push(`${id}: folder does not match any exercise`)
  }
  return { manifest: { version: 1, mediaRoot: 'public/', exercises: entries }, problems }
}

/** What the app may play: real files with a known source and licence and explicit approval. */
export function appIndex(manifest) {
  const out = {}
  for (const e of manifest.exercises) {
    if (!e.license || !SOURCES.includes(e.mediaSource)) continue
    const approved = (view) => (e.viewStatus ? e.viewStatus[view] : e.verificationStatus) === 'verified'
    const front = approved('front') && e.frontVideo
    const side = approved('side') && e.sideVideo
    if (!front && !side) continue
    const url = (p) => (p ? `/${p}` : undefined)
    out[e.exerciseId] = {
      frontViewUrl: url(front), sideViewUrl: url(side), thumbnailUrl: url(e.thumbnail),
      source: e.mediaSource, verification: 'verified',
    }
  }
  return out
}

export const missingMedia = (manifest) =>
  manifest.exercises.map((e) => ({ id: e.exerciseId, missing: Object.entries(VIEWS).filter(([, f]) => !e[f]).map(([v]) => v) })).filter((x) => x.missing.length)
