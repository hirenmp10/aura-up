// Exercise media tool.
//   npm run media                                      rescan, validate, report what is missing
//   npm run media -- import <id> <front|side|thumbnail> <file> --source ai_generated --license "text"
//   npm run media -- review <id> <view>                writes a blank technique review for the pending candidate
//   npm run media -- approve <id> <view> --sha256 <reviewed-digest>   needs that review completed, every check passed
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { appIndex, assetName, buildManifest, checkFile, checkPublished, checkReview, digest, missingMedia, reviewPath, reviewTemplate, SOURCES, validAsset, VIEWS } from './media-lib.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const folder = join(root, 'public/media/exercises')
const candidates = join(root, '.media-candidates')
const manifestFile = join(root, 'EXERCISE_MEDIA_MANIFEST.json')
const indexFile = join(root, 'src/data/mediaIndex.json')
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))

const server = await createServer({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } })
const { EXERCISES } = await server.ssrLoadModule('/src/data/exercises.ts')
// Calisthenics progressions are written-only in the database, but can still get bundled demonstration files.
const { CALISTHENICS } = await server.ssrLoadModule('/src/data/calisthenics.ts')
const { musclesFor, MUSCLE_GROUPS } = await server.ssrLoadModule('/src/data/muscles.ts')
await server.close()

const catalogue = [...EXERCISES, ...CALISTHENICS].map((e) => {
  const m = musclesFor(e.id)
  return {
    id: e.id, name: e.name, instructions: e.cues, requiredEquipment: e.needs,
    primaryMuscles: m.primary.map((g) => MUSCLE_GROUPS[g]), secondaryMuscles: m.secondary.map((g) => MUSCLE_GROUPS[g]),
  }
})
const previous = existsSync(manifestFile) ? readJson(manifestFile) : null

const [command, id, view, source] = process.argv.slice(2)
const option = (name) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : undefined
}
const fail = (message) => {
  console.error(message)
  process.exit(1)
}

const candidatePath = (id, view, asset) => join(candidates, id, assetName(view, asset))
const publishedPath = (id, view, asset) => join(folder, id, assetName(view, asset))
const readAsset = (id, view, asset) => {
  const path = asset.verification === 'verified' ? publishedPath(id, view, asset) : candidatePath(id, view, asset)
  return existsSync(path) ? readFileSync(path) : null
}

if (command) {
  if (!['import', 'review', 'approve'].includes(command)) fail('Expected import, review, approve or no command to rescan.')
  const entry = previous?.exercises.find((e) => e.exerciseId === id)
  if (!entry || !catalogue.some((e) => e.id === id)) fail(`Unknown exercise "${id}".`)
  if (!VIEWS.includes(view)) fail('View must be front, side or thumbnail.')
  entry.views ??= {}
  if (command === 'import') {
    if (!source || !existsSync(source)) fail('File not found.')
    const mediaSource = option('source')
    const license = option('license')?.trim()
    if (!SOURCES.includes(mediaSource) || !license) fail(`Supply --source (${SOURCES.join(', ')}) and --license.`)
    const extension = extname(source).slice(1).toLowerCase().replace('jpeg', 'jpg')
    const bytes = readFileSync(source)
    const error = checkFile(view, extension, bytes)
    if (error) fail(`Not imported: ${error}.`)
    const asset = { extension, sha256: digest(bytes), source: mediaSource, license, verification: 'pending' }
    mkdirSync(join(candidates, id), { recursive: true })
    const path = candidatePath(id, view, asset)
    writeFileSync(path, bytes)
    entry.views[view] = asset
    console.log(`Pending review: ${path}\nSHA-256: ${asset.sha256}`)
  } else if (command === 'review') {
    const asset = entry.views[view]
    if (asset?.verification !== 'pending') fail('Import a candidate for this view first.')
    const path = reviewPath(root, id, view, asset.sha256)
    if (existsSync(path)) fail(`A review already exists: ${path}`)
    mkdirSync(join(root, 'media-reviews'), { recursive: true })
    writeFileSync(path, `${JSON.stringify(reviewTemplate(entry, view, asset), null, 2)}\n`, { flag: 'wx' })
    console.log(`Give this to a qualified reviewer, then approve: ${path}`)
    process.exit(0)
  } else {
    const asset = entry.views[view]
    const expected = option('sha256')
    if (asset?.verification !== 'pending' || !/^[a-f0-9]{64}$/.test(expected) || expected !== asset.sha256) {
      fail('Supply the reviewed pending candidate’s SHA-256 with --sha256.')
    }
    if (!validAsset(view, asset)) fail('Invalid format, source or licence. Reimport the candidate.')
    const bytes = readAsset(id, view, asset)
    if (!bytes || digest(bytes) !== expected || checkFile(view, asset.extension, bytes)) {
      fail('Candidate missing or changed since review. Reimport and review again.')
    }
    const reviewFile = reviewPath(root, id, view, asset.sha256)
    const issues = checkReview(existsSync(reviewFile) ? readJson(reviewFile) : null, { id, view, sha256: asset.sha256, license: asset.license })
    if (issues.length) fail(`Not approved. Technique review ${reviewFile}:\n- ${issues.join('\n- ')}`)
    // Publish the checked buffer without reopening the candidate. Never replace a published file.
    mkdirSync(join(folder, id), { recursive: true })
    const path = publishedPath(id, view, asset)
    if (!existsSync(path)) writeFileSync(path, bytes, { flag: 'wx' })
    else if (!readFileSync(path).equals(bytes)) fail('Published file differs from the reviewed bytes.')
    asset.verification = 'verified'
  }
}

const { manifest, problems } = buildManifest(catalogue, readJson(join(root, 'src/data/exercisePoses.json')), previous, readAsset)
problems.push(...checkPublished(folder))
if (problems.length) fail(problems.join('\n'))
writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`)
writeFileSync(indexFile, `${JSON.stringify(appIndex(manifest), null, 2)}\n`)

const missing = missingMedia(manifest)
console.log(`${manifest.exercises.length} exercises · ${Object.keys(appIndex(manifest)).length} with playable video · ${missing.length} missing at least one file`)
