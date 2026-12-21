// Renders the prototype demonstrations to WebM clips (needs ffmpeg on PATH, or FFMPEG=...) and PNG stills, with a review sheet for each.
//   node scripts/demo-animation/render.mjs [id ...]        (CHROMIUM_PATH=... for another browser)
// Output: demo-prototypes/ (git-ignored). Every file is watermarked "PROTOTYPE · NOT REVIEWED".
// Nothing is added to the media manifest or the app: a clip reaches users only through
// `npm run media -- import/review/approve`, which needs a qualified reviewer to pass every check.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { checkCaptions, checkExercise, EXERCISES } from './exercises.mjs'
import { REVIEW_CHECKS } from '../media-lib.mjs'

const OUT = process.env.OUT_DIR ?? 'demo-prototypes'
const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(EXERCISES)
const W = 720, H = 540, FPS = 24
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg'

const kinematics = readFileSync(new URL('./kinematics.mjs', import.meta.url), 'utf8').replaceAll('export ', '')
const page = (id) => `<!doctype html><meta charset="utf-8"><style>
  html,body{margin:0;background:#f4f4f2;font:600 18px system-ui,sans-serif;color:#222}
  #cap{position:absolute;left:24px;top:20px} #wm{position:absolute;right:20px;bottom:16px;font-size:13px;color:#a33;letter-spacing:.04em}
  #name{position:absolute;left:24px;bottom:16px;font-size:14px;color:#555}
</style><svg id="s" width="${W}" height="${H}"></svg><div id="cap"></div><div id="name"></div><div id="wm">PROTOTYPE · NOT REVIEWED · NOT FOR USE</div>
<script type="module">
${kinematics}
const EX = ${JSON.stringify({ id, keyframes: EXERCISES[id].keyframes, pose: EXERCISES[id].pose.name, name: EXERCISES[id].name })}
const poseFn = { standingPose, pushupPose, plankPose, bridgePose }[EX.pose]
const svg = document.getElementById('s')
document.getElementById('name').textContent = EX.name + ' · side view · original animation'
const scale = 260, ox = EX.pose === 'standingPose' ? 330 : EX.pose === 'bridgePose' ? 180 : 110, oy = 470
const P = (p) => [ox + p.x * scale, oy - p.y * scale]
const line = (a, b, w, c) => { const [x1, y1] = P(a), [x2, y2] = P(b); return '<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" stroke="'+c+'" stroke-width="'+w+'" stroke-linecap="round"/>' }
function draw(t) {
  const prm = paramsAt(EX.keyframes, t), p = poseFn(prm)
  const body = '#3b4a5a', limb = '#56687a'
  let g = '<rect width="${W}" height="${H}" fill="#f4f4f2"/><line x1="0" y1="'+oy+'" x2="${W}" y2="'+oy+'" stroke="#999" stroke-width="2"/>'
  if (p.heel) g += line(p.heel, p.toe, 10, body)
  if (p.kind === 'prone') g += line(p.toe, p.ankle, 12, body)
  g += line(p.ankle, p.knee, 16, body) + line(p.knee, p.hip, 20, body) + line(p.hip, p.shoulder, 26, body)
  g += line(p.shoulder, p.neck, 12, body)
  const [cx, cy] = P({ x: (p.neck.x + p.crown.x) / 2, y: (p.neck.y + p.crown.y) / 2 })
  g += '<circle cx="'+cx+'" cy="'+cy+'" r="'+(BODY.head*scale*0.55)+'" fill="'+body+'"/>'
  g += line(p.shoulder, p.elbow, 12, limb) + line(p.elbow, p.hand, 10, limb)
  svg.innerHTML = g
  document.getElementById('cap').textContent = prm.label
}
window.draw = draw
const total = EX.keyframes.at(-1).at
window.total = total
let start = null
function loop(now) { if (start === null) start = now; draw(((now - start) / 1000) % total); requestAnimationFrame(loop) }
if (!location.hash.includes('still')) requestAnimationFrame(loop)
window.ready = true
</script>`

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const sheet = []
try {
  for (const id of ids) {
    const check = checkExercise(id)
    const captions = checkCaptions(id)
    const html = join(OUT, `${id}.html`)
    writeFileSync(html, page(id))
    // Stills: start and the hardest position, for the reviewer's side-by-side check.
    const still = await browser.newPage({ viewport: { width: W, height: H } })
    await still.goto(`${pathToFileURL(resolve(html)).href}#still`)
    await still.waitForFunction(() => window.ready)
    const hardest = EXERCISES[id].keyframes[2].at
    for (const [name, t] of [['start', 0], ['hardest', hardest]]) {
      await still.evaluate((t) => window.draw(t), t)
      await still.screenshot({ path: join(OUT, `${id}.${name}.png`) })
    }
    // Clip: two repetitions drawn frame by frame (deterministic timing), encoded with ffmpeg.
    const frames = join(OUT, `.frames-${id}`)
    mkdirSync(frames, { recursive: true })
    const total = EXERCISES[id].keyframes.at(-1).at
    const count = Math.round(total * 2 * FPS)
    for (let i = 0; i < count; i++) {
      await still.evaluate((t) => window.draw(t), (i / FPS) % total)
      await still.screenshot({ path: join(frames, `${String(i).padStart(5, '0')}.png`) })
    }
    await still.close()
    const clip = join(OUT, `${id}.side.webm`)
    const enc = spawnSync(FFMPEG, ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(frames, '%05d.png'),
      '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '34', '-pix_fmt', 'yuv420p', '-an', clip], { encoding: 'utf8' })
    rmSync(frames, { recursive: true, force: true })
    if (enc.status !== 0) throw new Error(`ffmpeg failed for ${id}: ${enc.stderr || enc.error}`)
    rmSync(html)
    const sha256 = createHash('sha256').update(readFileSync(clip)).digest('hex')
    sheet.push({ id, name: EXERCISES[id].name, clip, sha256, geometry: check, captions })
    console.log(`${check.problems.length || captions.length ? 'CHECK' : 'ok   '} ${id} · ${clip} · geometry problems: ${check.problems.length} · caption mismatches: ${captions.length}`)
  }
} finally {
  await browser.close()
}

// One review sheet for all prototypes: geometry results plus the same checks the media gate asks a reviewer to answer.
writeFileSync(join(OUT, 'REVIEW-SHEET.md'), [
  '# Demonstration prototypes — review sheet',
  '',
  'Original side-view animations generated from keyframes (scripts/demo-animation). **Not reviewed. Not published.**',
  'Automated checks catch impossible poses and captions the drawing does not show; technique accuracy needs a qualified reviewer.',
  '',
  ...sheet.flatMap((s) => [
    `## ${s.name} (\`${s.id}\`)`, '', `Clip: \`${s.clip}\` · SHA-256 \`${s.sha256}\``, '',
    `Geometry: ${s.geometry.problems.length ? s.geometry.problems.join('; ') : 'no problems found'}`, '',
    `Captions: ${s.captions.length ? s.captions.join('; ') : 'each caption matches the drawn pose at its keyframe (measured, not reviewed)'}`, '',
    ...Object.entries(s.geometry.extremes).map(([k, v]) => `- ${k}: ${v.min} to ${v.max}`), '',
    '| Check (answer pass or fail) | Result | Note |', '|---|---|---|', ...Object.values(REVIEW_CHECKS).map((c) => `| ${c} | | |`), '',
  ]),
].join('\n'))
console.log(`\nReview sheet: ${join(OUT, 'REVIEW-SHEET.md')}`)
