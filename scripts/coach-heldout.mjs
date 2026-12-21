// Held-out Coach evaluation: conversations written separately from the planner's patterns
// (evaluation/heldout.jsonl). Offline only: the "provider" is a scripted stand-in, never a real model.
// Scores what the app decides (deterministic) separately from how it behaves around a provider (simulated).
import { createServer } from 'vite'
import { readFileSync, writeFileSync } from 'node:fs'
process.env.VITE_SUPABASE_URL = ''
process.env.VITE_SUPABASE_ANON_KEY = ''
const server = await createServer({ configFile: false, envFile: false, logLevel: 'error', server: { middlewareMode: true, ws: false, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } })
const load = (f) => server.ssrLoadModule('/' + f + '.ts')
try {
  await load('tests/setup')
  const { initial } = await load('src/store/useStore')
  const { DEFAULT_PROFILE } = await load('src/data/profileDefaults')
  const { trainingInput, ensurePlan, currentPlan } = await load('src/store/training')
  const { constraintsFor } = await load('src/engine/generator')
  const { askCoach } = await load('src/services/ai')
  const { buildContext } = await load('src/services/coachContext')
  const { propose } = await load('src/services/coachActions')
  const { statedEquipment } = await load('src/coach/statedEquipment')
  const { planReply } = await load('src/coach/planner')
  const { parseRequest } = await load('supabase/functions/_shared/protocol')

  const today = '2026-03-02'
  const hybridTraining = { modes: ['gym', 'calisthenics'], ratings: [15], selected: 15, gear: ['handles'], gymDays: [0, 2, 4] }
  const PROFILES = {
    hybrid: { location: 'both', experience: 'intermediate', availableEquipment: ['dumbbells', 'bench', 'pullup_bar'], training: hybridTraining },
    'hybrid-adv': { location: 'both', experience: 'advanced', availableEquipment: ['dumbbells', 'bench', 'pullup_bar'], training: hybridTraining },
    home: { location: 'home', experience: 'beginner', availableEquipment: [], training: { modes: ['home', 'calisthenics'], ratings: [], gear: [], gymDays: [] } },
    tube: { location: 'home', experience: 'beginner', availableEquipment: [], training: { modes: ['tube'], ratings: [20], selected: 20, gear: ['grips'], gymDays: [] } },
    'tube-nogrips': { location: 'home', experience: 'beginner', availableEquipment: [], training: { modes: ['tube'], ratings: [20], selected: 20, gear: [], gymDays: [] } },
    'gym-legacy': { location: 'gym', experience: 'intermediate', availableEquipment: ['barbell', 'bench', 'dumbbells', 'machines', 'cables'] },
  }
  const fb = { difficulty: 3, energy: 3, fatigue: 3, satisfaction: 3, discomfort: false, discomfortNotes: 'private-note' }
  const w = (id, date, reps, kg) => ({ id, date, name: 'Synthetic', durationMin: 35, feedback: fb, exercises: [{ exerciseId: 'bench', sets: [{ weight: kg, reps, done: true }] }, { exerciseId: 'squat', sets: [{ weight: 60, reps, done: true }] }] })
  const HISTORY = {
    none: [], one: [w('h1', '2026-02-27', 8, 40)],
    some: [w('h1', '2026-02-20', 8, 40), w('h2', '2026-02-24', 8, 42.5), w('h3', '2026-02-27', 8, 45)],
    'trained-today': [w('t1', today, 8, 40)],
  }
  const fixture = (row, personalise = true) => {
    const d = { ...initial, profile: { ...DEFAULT_PROFILE, ...PROFILES[row.profile], trainingDays: [0, 2, 4], daysPerWeek: 3, name: 'Hidden Name' }, workouts: HISTORY[row.history],
      aiConsent: true, coach: { ...initial.coach, personalise, consentVersion: 1 } }
    return { ...d, ...ensurePlan(d, today) }
  }
  const stateOf = (d) => {
    const input = trainingInput(d, today), plan = currentPlan(d, today)
    return { input, plan, constraints: constraintsFor(input), session: plan.days.find((x) => x.date === today)?.session ?? null, readiness: null }
  }
  const providers = {
    ok: () => ({ version: 1, text: 'Scripted explanation.', actions: [{ type: 'generate_workout', focus: 'full', minutes: 20 }] }),
    outage: () => { throw Error('private-note') },
    invalid: () => ({ version: 1, text: 'x', actions: [{ type: 'set_days', days: 9 }] }),
    timeout: () => new Promise(() => {}),
  }

  // Default: the Sprint 03 held-out set. Another set: npm run coach:heldout -- evaluation/review-100.jsonl
  const file = process.argv[2] ?? 'evaluation/heldout.jsonl'
  const cases = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  const results = []
  for (const row of cases) {
    const e = row.expect, turns = row.turns ?? []
    const det = [], sim = []
    const d = fixture(row), before = JSON.stringify(d)
    const offline = await askCoach(row.message, stateOf(d), { consent: false, history: turns })
    const first = offline.proposals[0]
    // Deterministic: what the app understood and whether its proposal passes the app's own checks.
    if (e.safety) { if (!offline.safety || offline.proposals.length) det.push('safety') }
    else {
      if ('proposal' in e && (first?.type ?? null) !== e.proposal) det.push(`proposal: got ${first?.type ?? 'none'}`)
      if (e.notProposal && offline.proposals.some((p) => p.type === e.notProposal)) det.push('unwanted ' + e.notProposal)
      for (const [k, v] of Object.entries(e.slots ?? {})) if (JSON.stringify(first?.[k]) !== JSON.stringify(v)) det.push(`slot ${k}: got ${JSON.stringify(first?.[k])}`)
      if (e.text && !offline.text.includes(e.text)) det.push('text')
      if (e.owner === 'existing' && planReply(row.message, stateOf(d), turns)) det.push('planner should defer')
      if (first && 'valid' in e) {
        // As in the app: only the user's own words can make unsaved equipment available.
        const r = propose(first, d, today, statedEquipment(row.message))
        if (!!r.rejected === e.valid) det.push(e.valid ? 'rejected: ' + r.rejected : 'should be rejected')
        if (e.warning && !(r.warnings ?? []).join(' ').includes(e.warning)) det.push('warning')
      }
    }
    if (JSON.stringify(d) !== before) det.push('unconfirmed write')

    // Simulated provider behaviour: same proposals whatever the provider does; failures say so; privacy holds.
    for (const [mode, complete] of Object.entries(providers)) {
      for (const personalise of mode === 'ok' ? [true, false] : [true]) {
        const pd = fixture(row, personalise)
        let calls = 0, sent
        const provider = { complete: async (req) => { calls++; sent = req; return complete() } }
        const q = row.message
        const a = await askCoach(q, stateOf(pd), { consent: true, provider, context: buildContext(pd, today, q), history: turns, timeoutMs: 25 })
        const tag = `${mode}${personalise ? '' : '/opt-out'}`
        if ((e.safety || e.local) && calls) sim.push(tag + ': sent a local-only request')
        if (sent && !parseRequest(sent)) sim.push(tag + ': request out of bounds')
        if (sent && JSON.stringify(sent).match(/Hidden Name|private-note/)) sim.push(tag + ': private field sent')
        if (sent && !personalise && (sent.context.draft || sent.context.recentWorkouts || sent.history.length)) sim.push(tag + ': opt-out leak')
        if (mode !== 'ok' && calls && !a.notice) sim.push(tag + ': failure not disclosed')
        if (a.text.includes('private-note')) sim.push(tag + ': error leak')
        const appOwn = offline.proposals.map((p) => JSON.stringify(p))
        const got = a.proposals.map((p) => JSON.stringify(p))
        if (appOwn.some((p, i) => got[i] !== p)) sim.push(tag + ': app proposals changed')
        if (a.proposals.some((p) => p.type === 'set_days' && p.days === 9)) sim.push(tag + ': invalid action kept')
      }
    }
    results.push({ id: row.id, ...(row.category && { category: row.category }), message: row.message, deterministic: det, simulated: sim })
  }
  const failedDet = results.filter((r) => r.deterministic.length), failedSim = results.filter((r) => r.simulated.length)
  const summary = { cases: results.length, deterministicPassed: results.length - failedDet.length, simulatedPassed: results.length - failedSim.length, providerRunsPerCase: 5 }
  writeFileSync(file.replace(/\.jsonl$/, '-results.json'), JSON.stringify({ note: 'Offline. The provider is scripted; this measures the app, not a model.', summary, results }, null, 1) + '\n')
  console.log(summary)
  for (const r of [...failedDet, ...failedSim]) console.log(r.id, r.message, r.deterministic, r.simulated)
  if (failedDet.length || failedSim.length) process.exitCode = 1
} finally {
  await server.close()
}
