// Exercise media tool.
//   npm run media                                      rescan, validate, report what is missing
//   npm run media -- import <id> <front|side|thumbnail> <file> [--source ai_generated] [--license "text"]
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { appIndex, buildManifest, checkFile, mediaPath, missingMedia, SOURCES, VIEWS } from './media-lib.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const folder = join(root, 'public/media/exercises')
const manifestFile = join(root, 'EXERCISE_MEDIA_MANIFEST.json')
const indexFile = join(root, 'src/data/mediaIndex.json')
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))

const server = await createServer({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } })
const { EXERCISES } = await server.ssrLoadModule('/src/data/exercises.ts')
const { musclesFor, MUSCLE_GROUPS } = await server.ssrLoadModule('/src/data/muscles.ts')
await server.close()

const catalogue = EXERCISES.map((e) => {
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

if (command === 'import') {
  if (!catalogue.some((e) => e.id === id)) fail(`Unknown exercise "${id}".`)
  if (!VIEWS[view]) fail('View must be front, side or thumbnail.')
  if (!source || !existsSync(source)) fail('File not found.')
  if (option('source') && !SOURCES.includes(option('source'))) fail(`--source must be one of: ${SOURCES.join(', ')}`)
  const extension = extname(source).slice(1).toLowerCase().replace('jpeg', 'jpg')
  const error = checkFile(view, extension, readFileSync(source))
  if (error) fail(`Not imported: ${error}.`)
  const target = join(root, 'public', mediaPath(id, view, extension))
  mkdirSync(join(folder, id), { recursive: true })
  copyFileSync(source, target)
  console.log(`Imported ${mediaPath(id, view, extension)}`)
  const entry = previous?.exercises.find((e) => e.exerciseId === id)
  if (entry) {
    if (option('source')) entry.mediaSource = option('source')
    if (option('license')) entry.license = option('license')
    // New footage has not been checked yet.
    if (view !== 'thumbnail') {
      const other = view === 'front' ? 'side' : 'front'
      if (entry.viewStatus || entry[VIEWS[other]]) {
        entry.viewStatus ??= { [other]: entry.verificationStatus }
        entry.viewStatus[view] = 'unverified'
      }
      entry.verificationStatus = 'unverified'
    }
  }
}

const files = {}
if (existsSync(folder)) {
  for (const dir of readdirSync(folder).filter((d) => statSync(join(folder, d)).isDirectory())) {
    for (const file of readdirSync(join(folder, dir))) {
      const extension = extname(file).slice(1)
      const name = file.slice(0, -(extension.length + 1))
      if (VIEWS[name]) (files[dir] ??= {})[name] = { extension, bytes: readFileSync(join(folder, dir, file)) }
      else console.warn(`Ignored ${dir}/${file}: expected front, side or thumbnail`)
    }
  }
}

const { manifest, problems } = buildManifest(catalogue, readJson(join(root, 'scripts/media-poses.json')), files, previous)
writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`)
writeFileSync(indexFile, `${JSON.stringify(appIndex(manifest), null, 2)}\n`)

const missing = missingMedia(manifest)
console.log(`${manifest.exercises.length} exercises · ${Object.keys(appIndex(manifest)).length} with playable video · ${missing.length} missing at least one file`)
if (problems.length) {
  console.error(`\nProblems:\n- ${problems.join('\n- ')}`)
  process.exit(1)
}
