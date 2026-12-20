import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { preview } from 'vite'
import { expect, it, onTestFinished, vi } from 'vitest'
import { ExerciseVideoPlayer } from '../src/components/ExerciseVideoPlayer'
import { verifiedVideo, videoViews } from '../src/lib/media'
import { toMedia } from '../src/services/exerciseMedia'
import type { ExerciseMedia } from '../src/types'

const id = 'bw-squat'
const sha = (data: string) => createHash('sha256').update(data).digest('hex')
const render = (media: ExerciseMedia) => renderToStaticMarkup(createElement(ExerciseVideoPlayer, { title: 'Squat', media }))
const row = {
  exercises: { key: id }, view: 'side', source: 'professional', license: 'Test licence',
  verification_status: 'verified', asset_sha256: sha('approved'), video_url: 'https://example.test/side.mp4',
} as const

function mediaSandbox() {
  const cwd = mkdtempSync(join(tmpdir(), 'aura-media-'))
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
  for (const path of ['scripts', 'src', 'supabase/functions/_shared', 'package.json', 'vite.config.ts', 'index.html']) {
    cpSync(path, join(cwd, path), { recursive: true })
  }
  // A junction needs no Developer Mode or admin rights on Windows; elsewhere it is an ordinary directory link.
  symlinkSync(resolve('node_modules'), join(cwd, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir')
  const run = (...args: string[]) => execFileSync(process.execPath, ['scripts/media.mjs', ...args], { cwd, stdio: 'pipe' })
  const index = (): ExerciseMedia => JSON.parse(readFileSync(join(cwd, 'src/data/mediaIndex.json'), 'utf8'))[id]
  const approve = (view: string, hash: string, exercise = id) => run('approve', exercise, view, '--sha256', hash)
  const upload = (view: string, bytes: string, source: string, license: string, exercise = id) => {
    writeFileSync(join(cwd, 'clip.mp4'), bytes)
    run('import', exercise, view, 'clip.mp4', '--source', source, '--license', license)
    return sha(bytes)
  }
  run() // Generate a clean manifest independent of real media.
  return { cwd, run, index, approve, upload }
}

it('maintains a fresh checkout without private files but still requires the reviewed candidate to approve', () => {
  const { cwd, run, index, approve, upload } = mediaSandbox()
  approve('front', upload('front', '0000ftypfront', 'ai_generated', 'Front licence'))
  const approved = index()
  const hash = upload('side', '0000ftypside', 'community', 'Side licence')
  const views = (exercise: string) => JSON.parse(readFileSync(join(cwd, 'EXERCISE_MEDIA_MANIFEST.json'), 'utf8'))
    .exercises.find((e: { exerciseId: string }) => e.exerciseId === exercise).views
  const original = views(id)
  expect(original.side).toMatchObject({ sha256: hash, verification: 'pending' })
  // Only the tracked metadata, generated index and published view travel to the new checkout.
  rmSync(join(cwd, '.media-candidates'), { recursive: true })
  run()
  expect(views(id)).toEqual(original)
  expect(index()).toEqual(approved)
  const unrelated = upload('side', '0000ftypplank', 'professional', 'Plank licence', 'plank')
  expect(views('plank').side).toMatchObject({ sha256: unrelated, verification: 'pending' })
  expect(() => approve('side', hash)).toThrow(/missing or changed/)
  const dir = join(cwd, '.media-candidates', id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `side.${hash}.mp4`), '0000ftypdifferent')
  expect(() => approve('side', hash)).toThrow(/missing or changed/)
  expect(existsSync(join(cwd, 'public/media/exercises', id, `side.${hash}.mp4`))).toBe(false)
  expect(views(id)).toEqual(original)
  expect(index()).toEqual(approved)
  rmSync(join(cwd, '.media-candidates'), { recursive: true })
  rmSync(join(cwd, 'public', approved.clips!.front!.url))
  expect(() => run()).toThrow(/bw-squat front: missing file/)
}, 30_000)

it('excludes only the bundled squat from the disposable Stage 7 build and preserves production playback', () => {
  const { cwd, approve, upload, index } = mediaSandbox()
  const front = upload('front', '0000ftypbundled-squat', 'ai_generated', 'Front licence')
  approve('front', front)
  const plank = upload('side', '0000ftypbundled-plank', 'professional', 'Plank licence', 'plank')
  approve('side', plank, 'plank')
  const source = join(cwd, 'src/data/mediaIndex.json')
  const before = readFileSync(source, 'utf8')
  const build = (...args: string[]) => {
    execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', ...args], { cwd, stdio: 'pipe' })
    const assets = join(cwd, 'dist/assets')
    return readdirSync(assets).filter((name) => name.endsWith('.js'))
      .map((name) => readFileSync(join(assets, name), 'utf8')).join('\n')
  }
  const integration = build('--config', 'scripts/integration/vite.config.mjs')
  expect(integration).not.toContain(front)
  expect(integration).toContain(plank)
  expect(readFileSync(source, 'utf8')).toBe(before)
  const production = build()
  expect(production).toContain(front)
  expect(production).toContain(plank)
  expect(videoViews(index())).toMatchObject([{ view: 'front', source: 'ai_generated', license: 'Front licence' }])
}, 60_000)

it('keeps a stale workout on the original bytes and keeps candidates out of the build', async () => {
  const { cwd, run, index, approve, upload } = mediaSandbox()
  const front = '0000ftyporiginal-front'
  const side = '0000ftyporiginal-side'
  const replacement = '0000ftypnew-candidate-marker'
  approve('front', upload('front', front, 'ai_generated', 'Front licence'))
  approve('side', upload('side', side, 'professional', 'Side licence'))
  const retained = index()
  const [originalFront, originalSide] = videoViews(retained)
  expect(originalSide.url).toContain(sha(side))
  expect(render(retained)).toContain('AI-generated demonstration')
  expect(render(retained)).toContain('Front licence')
  const onlySide = render({ exerciseId: id, clips: { side: retained.clips!.side } })
  expect(onlySide).toContain('Side licence')
  expect(onlySide).not.toContain('AI-generated')
  const hash = upload('side', replacement, 'community', 'Replacement licence')
  expect(videoViews(index())).toEqual([originalFront])
  run()
  expect(videoViews(index())).toEqual([originalFront])
  expect(render(index())).toContain('Front licence')
  expect(render(index())).not.toContain('Side view')
  expect(videoViews(retained)).toEqual([originalFront, originalSide])
  expect(render(retained)).toContain('Side view')

  const file = join(cwd, '.media-candidates', id, `side.${hash}.mp4`)
  writeFileSync(file, '0000ftypmodified-between-review-and-approval')
  expect(() => approve('side', hash)).toThrow(/changed since review/)
  expect(() => run()).toThrow(/digest mismatch/)
  expect(videoViews(index())).toEqual([originalFront])
  writeFileSync(file, replacement)
  expect(() => approve('side', sha(side))).toThrow(/reviewed pending/)
  run()
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], { cwd, stdio: 'pipe' })
  for (const dir of ['public', 'dist']) {
    const files = readdirSync(join(cwd, dir), { recursive: true, withFileTypes: true })
    for (const item of files.filter((f) => f.isFile())) {
      expect(item.name).not.toContain(hash)
      expect(readFileSync(join(item.parentPath, item.name)).includes(replacement)).toBe(false)
    }
  }
  const server = await preview({ root: cwd, configFile: false, logLevel: 'silent', preview: { host: '127.0.0.1', port: 0 } })
  try {
    const base = server.resolvedUrls!.local[0]
    const response = await fetch(new URL(originalSide.url, base))
    expect(response.status).toBe(200)
    expect(await response.text()).toBe(side)
  } finally {
    await server.close()
  }

  approve('side', hash)
  run()
  const [unchanged, published] = videoViews(index())
  expect(unchanged).toEqual(originalFront)
  expect(published).toMatchObject({ source: 'community', license: 'Replacement licence', sha256: hash })
  expect(published.url).not.toBe(originalSide.url)
  expect(readFileSync(join(cwd, 'public', originalSide.url), 'utf8')).toBe(side)
  expect(readFileSync(join(cwd, 'public', published.url), 'utf8')).toBe(replacement)
  writeFileSync(join(cwd, 'public', published.url), side)
  expect(() => run()).toThrow(/digest mismatch/)
  expect(() => execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], { cwd, stdio: 'pipe' }))
    .toThrow(/digest mismatch/)
}, 60_000)

it.each([
  '/media/exercises/', '/media//exercises/', '//media/exercises/', '/MEDIA/EXERCISES/', '/media%2fexercises/',
  '/media%252Fexercises/', '/media/./exercises/', '/x/../media/exercises/', '/media\\exercises/', '/%6dedia/exercises/',
])('rejects reserved or ambiguous %s paths for every playback source', (prefix) => {
  const path = prefix + id + '/side.' + row.asset_sha256 + '.mp4'
  const url = 'https://example.test' + path
  expect(toMedia([{ ...row, video_url: url }])).toEqual({})
  for (const candidate of [path, url, url + '?old=1']) {
    expect(videoViews({ videoUrl: candidate, frontViewUrl: candidate, sideViewUrl: candidate, verification: 'verified' })).toEqual([])
    const clip = { url: candidate, sha256: row.asset_sha256, source: row.source, verification: row.verification_status, license: row.license }
    expect(videoViews({ exerciseId: id, clips: { side: clip } })).toEqual([])
    if (prefix !== '/media/exercises/' || candidate !== path) {
      expect(videoViews({ exerciseId: id, clips: { side: { ...clip, bundled: true } } })).toEqual([])
    }
  }
})

it('pins external playback to reviewed bytes even when a server replaces content at the same URL', async () => {
  const url = 'https://example.test/side.' + row.asset_sha256 + '.mp4'
  expect(toMedia([{ ...row, asset_sha256: null, video_url: url }])).toEqual({})
  expect(toMedia([{ ...row, license: null }])).toEqual({})
  const media = toMedia([{ ...row, video_url: url }, { ...row, view: 'front', source: 'ai_generated', license: 'Front terms' }])[id]
  const [front, side] = videoViews(media)
  expect(front).toMatchObject({ source: 'ai_generated', license: 'Front terms' })
  expect(side).toMatchObject({ source: 'professional', license: 'Test licence' })
  expect(render(media)).not.toContain('https://example.test')
  expect(render(media)).not.toContain('Professionally verified')
  const signal = new AbortController().signal
  const get = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('approved')).mockResolvedValueOnce(new Response('changed'))
  try {
    expect(await (await verifiedVideo(side, signal)).text()).toBe('approved')
    expect(get).toHaveBeenCalledWith(url, expect.objectContaining({ redirect: 'error', credentials: 'omit' }))
    await expect(verifiedVideo(side, signal)).rejects.toThrow(/differs/)
  } finally {
    get.mockRestore()
  }
})
