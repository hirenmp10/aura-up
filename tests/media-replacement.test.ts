import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ExerciseVideoPlayer } from '../src/components/ExerciseVideoPlayer'
import { videoViews } from '../src/lib/media'
import { toMedia } from '../src/services/exerciseMedia'

it('rechecks only the replaced bw-squat side clip, including stale URL references', ({ onTestFinished }) => {
  const cwd = mkdtempSync(join(tmpdir(), 'aura-media-'))
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
  for (const path of ['scripts', 'src/data', 'package.json', 'EXERCISE_MEDIA_MANIFEST.json']) {
    cpSync(path, join(cwd, path), { recursive: true })
  }
  symlinkSync(resolve('node_modules'), join(cwd, 'node_modules'), 'dir')
  const run = (...args: string[]) => execFileSync(process.execPath, ['scripts/media.mjs', ...args], { cwd })
  const read = (path: string) => JSON.parse(readFileSync(join(cwd, path), 'utf8'))
  const id = 'bw-squat'
  const manifest = 'EXERCISE_MEDIA_MANIFEST.json'
  const index = () => read('src/data/mediaIndex.json')[id]
  const approve = (...views: string[]) => {
    const data = read(manifest)
    const entry = data.exercises.find((e: { exerciseId: string }) => e.exerciseId === id)
    for (const view of views) entry.viewStatus[view] = 'verified'
    writeFileSync(join(cwd, manifest), JSON.stringify(data))
    run()
  }
  const upload = (view: string, marker: string) => {
    writeFileSync(join(cwd, 'clip.mp4'), '0000ftyp' + marker)
    run('import', id, view, 'clip.mp4', '--source', 'ai_generated', '--license', 'Fixture')
  }
  upload('front', 'original-front')
  upload('side', 'original-side')
  approve('front', 'side')
  const original = index()
  expect(videoViews(original)).toHaveLength(2)
  upload('side', 'replacement')
  run()
  const current = index()
  expect(readFileSync(join(cwd, 'public', original.frontViewUrl), 'utf8')).toBe('0000ftyporiginal-front')
  expect(readFileSync(join(cwd, 'public', original.sideViewUrl), 'utf8')).toBe('0000ftypreplacement')
  expect(videoViews(current)).toEqual([{ label: 'Front view', url: original.frontViewUrl }])
  const html = renderToStaticMarkup(createElement(ExerciseVideoPlayer, { title: 'Squat', media: current }))
  expect(html).toContain(original.frontViewUrl)
  expect(html).not.toContain('Side view')
  const stale = 'https://example.test' + original.sideViewUrl + '?old=1'
  expect(toMedia([{ exercises: { key: id }, view: 'side', verification_status: 'verified',
    source: 'professional', video_url: stale, thumbnail_url: null }])).toEqual({})
  expect(videoViews({ verification: 'verified', videoUrl: original.sideViewUrl })).toEqual([])
  approve('side')
  expect(videoViews(index())).toEqual(videoViews(original))
}, 20_000)
