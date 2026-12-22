// Sprint 11 screens in the real app: guest mode, no backend, nothing leaves the machine. A fake camera stands in
// for the real one. Checks the 30-day programme → timed player, the muscle map's recovery view, the meal photo
// screen (manual path, since photo recognition is only on the friends' site) and cooking with what you have.
// Screenshots: walkthrough-output/sprint11/.
//
//   node scripts/e2e/sprint11.mjs        (SKIP_BUILD=1 to reuse dist/, CHROMIUM_PATH=... for another browser)
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const OUT = 'walkthrough-output/sprint11'
const PORT = 4186
const ORIGIN = `http://127.0.0.1:${PORT}`
mkdirSync(OUT, { recursive: true })
const env = { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' }
if (!process.env.SKIP_BUILD) {
  const b = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'build', '--logLevel', 'error'], { stdio: 'inherit', env })
  if (b.status !== 0) process.exit(b.status ?? 1)
}
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { env, stdio: 'ignore' })
process.on('exit', () => server.kill())
for (let i = 0; i < 60; i++) {
  if (await fetch(ORIGIN).then((r) => r.ok, () => false)) break
  await new Promise((r) => setTimeout(r, 500))
}

const checks = []
const check = (name, ok, detail = '') => { checks.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`) }
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH && { executablePath: process.env.CHROMIUM_PATH }),
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', reducedMotion: 'reduce', permissions: ['camera'] })
const page = await context.newPage()
// Record what the voice coach says instead of playing it.
await page.addInitScript(() => {
  window.__said = []
  if (window.speechSynthesis) window.speechSynthesis.speak = (u) => { window.__said.push(u.text) }
})
const said = () => page.evaluate(() => window.__said)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
// Remote stock photos may be unreachable offline or in a sandbox; that is not an app error.
page.on('console', (m) => { if (m.type() === 'error' && m.text().trim() !== 'INFO: Created TensorFlow Lite XNNPACK delegate for CPU.' && !/Failed to load resource: net::ERR_/.test(m.text())) errors.push(m.text()) })
try {
  await page.goto(ORIGIN)
  await page.getByRole('button', { name: 'Get started' }).click()
  await page.getByPlaceholder('e.g. Priya').fill('Sam')
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Start training' }).click()
  await page.locator('h1').first().waitFor()

  // Training home: weekly goal, challenge card, body-focus workouts by level
  await page.goto(ORIGIN + '/workouts')
  await page.getByTestId('training-home').waitFor()
  check('Workouts opens on the training home with a weekly goal and a challenge card', await page.getByTestId('week-goal').count() === 1 && await page.getByTestId('challenge').count() === 1)
  check('six body-focus workouts are listed', await page.getByTestId('focus-list').locator('a').count() === 6)
  const photos = await page.getByTestId('training-home').locator('img[src*="/photos/"]').evaluateAll(nodes => nodes.map(node=>node.src))
  check('workout photos are unique', photos.length >= 7 && new Set(photos).size === photos.length)
  await page.getByRole('button', { name: 'intermediate' }).first().click()
  await page.screenshot({ path: `${OUT}/0-training.png`, fullPage: true })
  await page.getByTestId('focus-list').getByRole('link', { name: /Abs/ }).click()
  await page.getByTestId('focus-workout').waitFor()
  check('a body-focus workout lists its exercises at the chosen level', /intermediate/i.test(await page.locator('body').textContent()) && await page.getByTestId('focus-workout').locator('li').count() >= 6)
  check('the workout says how it is personalised and can switch to the standard plan', await page.getByTestId('personal-fit').count() === 1 && await page.getByRole('button', { name: 'Use the standard plan' }).count() === 1)
  check('a photo sits behind the workout and the screen', await page.getByTestId('backdrop').getAttribute('data-photo') .then((x) => ['situp', 'crunch', 'side-plank'].includes(x)))
  await page.screenshot({ path: `${OUT}/0b-focus.png`, fullPage: true })
  await page.getByRole('button', { name: 'Start' }).click()
  await page.waitForURL(/\/session\?mode=timed/)
  await page.getByTestId('guided-setup').waitFor()
  check('it starts in timed mode', true)
  await page.getByRole('button', { name: 'non-timed' }).click()
  await page.getByRole('button', { name: 'Discard workout' }).click()
  await page.getByRole('button', { name: 'Discard', exact: true }).click()

  // 30-day programmes
  await page.goto(ORIGIN + '/workouts?tab=30-day')
  await page.getByTestId('program-list').waitFor()
  check('four 30-day programmes and the combined plan are listed', await page.getByTestId('program-list').locator('a').count() === 5)
  await page.getByRole('link', { name: /Abs 30/ }).click()
  await page.getByTestId('program-day').waitFor()
  check('the face/abs programmes say honestly what they can do', /lower body fat/.test(await page.getByTestId('program-note').textContent()))
  check('day 4 is a rest day', await page.getByRole('button', { name: 'Day 4, rest day' }).count() === 1)
  await page.screenshot({ path: `${OUT}/1-program.png`, fullPage: true })
  await page.getByRole('button', { name: 'Start day 1' }).click()
  await page.waitForURL(/\/session\?mode=timed/)
  await page.getByTestId('guided-setup').waitFor()
  check('a programme day opens the timed workout', true)
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  check('timed mode starts with a get-ready countdown', (await page.getByTestId('guided-step').textContent()) === 'Get ready')
  check('the voice coach talks you into the starting position', (await said()).some((t) => /^Get ready\. Crunch, 10 reps\. Starting position: lying on your back/.test(t)), (await said()).at(-1))
  await page.screenshot({ path: `${OUT}/2-ready.png`, fullPage: true })
  await page.getByRole('button', { name: 'Skip' }).click()
  // The step label updates on the next render; wait for it rather than reading it straight away.
  await page.getByTestId('guided-step').filter({ hasText: /Set 1 of/ }).waitFor()
  await page.getByTestId('guided-reps').waitFor()
  check('a rep set waits for Done', /Set 1 of/.test(await page.getByTestId('guided-step').textContent()) && await page.getByTestId('guided-reps').count() === 1)
  await page.waitForTimeout(6500)
  const cues = await said()
  check('during the set it calls out form cues, shown on screen too', cues.length >= 3 && cues.at(-1) === (await page.getByTestId('coach-cue').textContent()), cues.slice(-2).join(' | '))
  await page.getByRole('button', { name: 'Turn the voice coach off' }).click()
  check('the voice coach can be turned off', await page.getByRole('button', { name: 'Turn the voice coach on' }).count() === 1)
  await page.getByRole('button', { name: 'Turn the voice coach on' }).click()
  await page.screenshot({ path: `${OUT}/3-work.png`, fullPage: true })
  await page.getByRole('button', { name: 'Done' }).click()
  check('Done moves on to rest', (await page.getByTestId('guided-step').textContent()) === 'Rest')
  const t1 = await page.getByRole('timer').textContent()
  await page.getByRole('button', { name: 'Add 20 seconds' }).click()
  const t2 = await page.getByRole('timer').textContent()
  check('+20 s lengthens the rest', t2 > t1, `${t1} → ${t2}`)
  await page.screenshot({ path: `${OUT}/4-rest.png`, fullPage: true })
  await page.getByRole('button', { name: 'non-timed' }).click()
  check('switching to non-timed shows the set that Done ticked', await page.getByRole('button', { name: /^Mark Crunch set 1 done$/ }).getAttribute('aria-pressed') === 'true')
  await page.getByRole('button', { name: 'Discard workout' }).click()
  await page.getByRole('button', { name: 'Discard', exact: true }).click()

  // Combined plan
  await page.goto(ORIGIN + '/workouts?tab=30-day')
  await page.getByTestId('combo-card').click()
  await page.getByTestId('combo-parts').waitFor()
  const before = await page.getByTestId('program-day').locator('li').count()
  await page.getByTestId('combo-parts').getByRole('button', { name: 'Face & Neck' }).click()
  const after = await page.getByTestId('program-day').locator('li').count()
  check('the combined plan mixes programmes and dropping one shortens the day', before > after && after > 0, `${before} → ${after}`)
  await page.screenshot({ path: `${OUT}/1b-combo.png`, fullPage: true })
  await page.getByRole('button', { name: 'Start day 1' }).click()
  await page.waitForURL(/\/session\?mode=timed/)
  await page.getByTestId('guided-setup').waitFor()
  check('a combined day opens the timed workout', /Combined 30/.test(await page.locator('body').textContent()))
  await page.getByRole('button', { name: 'non-timed' }).click()
  await page.getByRole('button', { name: 'Discard workout' }).click()
  await page.getByRole('button', { name: 'Discard', exact: true }).click()

  // Muscle map
  await page.goto(ORIGIN + '/muscles')
  await page.locator('[data-muscle="chest"]').first().waitFor()
  check('the anatomical chart shows the trapezius and calves on the front', await page.locator('[data-muscle="upper_back"]').count() === 1 && await page.locator('[data-muscle="calves"]').count() === 1)
  await page.getByRole('button', { name: 'recovery' }).click()
  await page.getByLabel('Recovery legend').waitFor()
  await page.locator('[data-muscle="quads"] path').first().click()
  check('a muscle shows its recovery estimate, labelled as an estimate', /Estimated recovery/.test(await page.getByTestId('recovery').textContent()))
  check('the detail links to the Coach with a question', await page.getByRole('link', { name: 'Ask the Coach' }).count() === 1)
  await page.screenshot({ path: `${OUT}/5-muscles.png`, fullPage: true })

  // Meal photo (manual path in guest mode)
  await page.goto(ORIGIN + '/nutrition')
  await page.getByRole('button', { name: 'Scan meal' }).click()
  await page.getByLabel('Camera preview').waitFor()
  await page.waitForTimeout(800)
  const labels = page.getByRole('button', { name: /Live labels/ })
  await labels.click()
  await page.getByText(/Scanning for supported foods|Check portions after capture/).waitFor({ timeout: 15000 })
  check('live detector loads and runs locally', await labels.getAttribute('aria-pressed') === 'true')
  await labels.click()
  await page.screenshot({ path: `${OUT}/6-camera.png` })
  await page.getByRole('button', { name: 'Capture' }).click()
  await page.getByTestId('photo-meal').waitFor()
  check('without the friends’ server the photo stays on the device and foods are added by hand', /only on the friends’ site/.test(await page.getByRole('status').textContent()))
  await page.getByLabel('Add a food').selectOption('rice')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByLabel('Add a food').selectOption('dal')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const total = await page.getByTestId('photo-total').textContent()
  check('the total is an estimate from the food table', /≈ \d+ kcal/.test(total) && /estimate/.test(total), total.slice(0, 30))
  check('the calorie and macro summary sits under the photo', /kcal/.test(await page.getByTestId('photo-summary').textContent()) && /Protein/.test(await page.getByTestId('photo-summary').textContent()))
  await page.screenshot({ path: `${OUT}/7-photo-meal.png`, fullPage: true })
  await page.getByRole('button', { name: /^Log 2 items to/ }).click()
  check('logging adds the items to the day', await page.getByText('Rice, cooked').count() > 0)

  // Cook with what you have
  await page.goto(ORIGIN + '/nutrition?tab=cook')
  await page.getByLabel('What’s in your kitchen?').fill('eggs, bread, banana')
  await page.getByRole('heading', { name: 'Eggs and bread' }).waitFor()
  check('typed ingredients give a meal you can make now', await page.getByText('You have it all').count() > 0)
  await page.screenshot({ path: `${OUT}/8-cook.png`, fullPage: true })

  await page.getByLabel('What’s in your kitchen?').fill('carrot, orange')
  await page.getByLabel('Only show meals with no missing ingredients').check()
  const salad = page.getByRole('listitem').filter({ hasText: 'Carrot and orange ribbons' })
  await salad.getByText('Portions & preparation').click()
  check('a pantry match includes preparation steps', await salad.getByText(/Toss the ribbons/).isVisible())
  // Yoga & calm: yoga flows, breathing and meditation with a voice and sound made in the browser
  await page.goto(ORIGIN + '/workouts?tab=calm')
  await page.getByTestId('calm-home').waitFor()
  check('the Yoga tab lists yoga flows, breathing and meditations, with a pick for today',
    await page.getByTestId('yoga-list').locator('a').count() === 5 && await page.getByTestId('breath-list').locator('a').count() === 4 && await page.getByTestId('meditation-list').locator('a').count() === 3 && await page.getByTestId('calm-pick').count() === 1)
  check('a calm photo sits behind the Yoga tab', ['sunrise-yoga', 'downdog', 'yoga', 'dusk-run'].includes(await page.getByTestId('backdrop').getAttribute('data-photo')))
  await page.screenshot({ path: `${OUT}/9-calm.png`, fullPage: true })

  await page.getByTestId('breath-list').getByRole('link', { name: /Box Breathing/ }).click()
  await page.getByTestId('sound-picker').waitFor()
  await page.getByTestId('sound-picker').getByRole('button', { name: 'Ocean' }).click()
  await page.getByRole('button', { name: '2 min' }).click()
  await page.screenshot({ path: `${OUT}/10-breath-setup.png` })
  const saidBefore = (await said()).length
  await page.getByRole('button', { name: 'Begin' }).click()
  await page.getByTestId('calm-stage').waitFor()
  await page.waitForTimeout(400)
  check('the voice explains the breathing before it starts', (await said()).slice(saidBefore).some((s) => /^This is box breathing/.test(s)))
  check('the chosen background sound is playing', await page.getByTestId('calm-stage').getAttribute('data-audio') === 'running')
  await page.getByRole('button', { name: 'Next' }).click()
  const phaseIs = (text) => page.waitForFunction((t) => document.querySelector('[data-testid="breath-phase"]')?.textContent === t, text, { timeout: 8000 }).then(() => true, () => false)
  await phaseIs('Breathe in')
  await page.waitForTimeout(300)
  check('the breathing circle shows the breath in and the voice says it', await page.getByTestId('calm-stage').getAttribute('data-segment') === 'breath' && await page.getByTestId('breath-phase').textContent() === 'Breathe in' && (await said()).at(-1) === 'Breathe in')
  check('after four seconds it moves on to the hold', await phaseIs('Hold') && await page.waitForFunction(() => window.__said.at(-1) === 'Hold', null, { timeout: 2000 }).then(() => true, () => false))
  await page.screenshot({ path: `${OUT}/11-breathing.png` })
  await page.getByRole('button', { name: 'Pause' }).click()
  const pausedText = await page.getByTestId('breath-phase').textContent()
  await page.waitForTimeout(4500)
  check('pausing holds the breath guide where it is', await page.getByTestId('breath-phase').textContent() === pausedText && await page.getByTestId('calm-stage').getAttribute('data-audio') === 'suspended')
  await page.getByRole('button', { name: 'Resume' }).click()
  await page.getByRole('button', { name: 'End session' }).click()
  await page.getByTestId('calm-home').waitFor()

  await page.getByTestId('yoga-list').getByRole('link', { name: /Chair Yoga/ }).click()
  await page.getByTestId('pose-list').waitFor()
  check('a yoga flow lists its poses before you begin', await page.getByTestId('pose-list').locator('li').count() === 9)
  await page.getByRole('button', { name: 'Begin' }).click()
  await page.getByTestId('calm-stage').waitFor()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.waitForTimeout(400)
  check('the voice names each pose and talks you into it', (await said()).at(-1).startsWith('Shoulder Rolls. Sitting tall') && await page.getByTestId('calm-title').textContent() === 'Shoulder Rolls')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.waitForTimeout(400)
  check('poses done on each side say which side', (await said()).at(-1).startsWith('Seated Neck Release, right side. Sitting tall, tip your right ear'))
  await page.screenshot({ path: `${OUT}/12-yoga.png` })
  await page.getByRole('button', { name: 'End session' }).click()
  await page.getByTestId('calm-home').waitFor()

  check('no page errors or CSP violations', !errors.length, errors.slice(0, 3).join(' | '))
} catch (e) {
  check('walkthrough completed', false, String(e).slice(0, 300))
  await page.screenshot({ path: `${OUT}/error.png`, fullPage: true }).catch(() => {})
} finally {
  await browser.close()
}
const failed = checks.filter((c) => !c.ok).length
console.log(`\n${checks.length - failed}/${checks.length} checks passed`)
process.exit(failed ? 1 : 0)
