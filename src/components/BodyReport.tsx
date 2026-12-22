import { importScaleCSV } from '../science/manufacturer'
import { needsReview } from '../science/safety'
import { enabled, stopSync, status, supported, syncReports } from '../science/sync'
import { useEffect, useState } from 'react'
import { Button, Card, Field, inputClass } from './ui'
import { Reading } from './Reading'
import { fields, compareReports, parseReport, confirmReport, errors, bmi, type Draft, type Report } from '../science/report'
import { seal, unseal, migrateVault, vaultName, forgetReports } from '../science/vault'
import { useStore } from '../store/useStore'
import { todayKey } from '../lib/date'
import { saveMeasurement } from '../engine/measurements'
import { preview } from '../science/plan'
import { SUGGESTION_LABELS } from '../engine/readiness'
import { exerciseById } from '../data/exercises'

const active = () => useStore.persist.getOptions().name!
const records = (owner: string) => migrateVault(localStorage.getItem(vaultName(owner)))
function Archive({ owner, report, open }: { owner: string; report?: Report; open: (r: Report) => void }) {
  const [comparison, compare] = useState<{ current: Report; past: Report }>()
  const [, tick] = useState(0)
  useEffect(() => {
    const changed = () => {
      compare(undefined)
      tick((n) => n + 1)
    }
    window.addEventListener('report-change', changed)
    return () => window.removeEventListener('report-change', changed)
  }, [])
  const [password, setPassword] = useState('')
  const [message, tell] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async (save: boolean, diff = false) => {
    compare(undefined)
    setBusy(true)
    try {
      const list = records(owner)
      if (save && report) {
        const encrypted = await seal(owner, password, report)
        if (active() !== owner) return
        localStorage.setItem(vaultName(owner), JSON.stringify({ version: 1, records: [encrypted, ...records(owner)] }))
        tell('Encrypted copy saved.')
        if (enabled(owner)) void syncReports(owner)
      } else {
        const loaded = await unseal(owner, password, list[Number(selected)])
        if (active() !== owner || !records(owner).includes(list[Number(selected)])) return
        if (diff && report) {
          if (!compareReports(report, loaded, todayKey()).length) {
            tell('Choose another date with matching readings. Estimates require the same named device.')
            return
          }
          compare({ current: report, past: loaded })
          tell('Changes are shown from earlier to later. Estimates require the same named device.')
          return
        }
        open(loaded)
        tell('Opened for review.')
      }
    } catch {
      tell('Could not save or unlock. Check your passphrase, selected record and browser storage.')
    } finally {
      setPassword('')
      setBusy(false)
    }
  }
  const [selected, select] = useState('0')
  let count = 0
  try {
    count = records(owner).length
  } catch {
    count = -1
  }
  return (
    <details className="border-t border-line pt-3">
      <summary className="cursor-pointer font-bold">
        Encrypted copies on this device ({count < 0 ? 'unavailable' : count})
      </summary>
      <div className="mt-3 space-y-3">
        <p>
          Optional. Stores the readings, original matched lines and device details locally. No password recovery. Losing
          browser storage loses these copies.
        </p>
        <input
          className={inputClass}
          aria-label="Report passphrase"
          autoComplete="new-password"
          type="password"
          placeholder="Passphrase · 12+ characters"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {report && (
          <Button disabled={busy || password.trim().length < 12} onClick={() => run(true)}>
            Save encrypted copy
          </Button>
        )}
        {count > 0 && (
          <>
            <select
              className={inputClass}
              aria-label="Saved report"
              value={selected}
              onChange={(e) => {
                compare(undefined)
                select(e.target.value)
              }}
            >
              {Array.from({ length: count }, (_, i) => (
                <option key={i} value={i}>
                  Copy {i + 1}
                  {i === 0 ? ' · newest saved' : ''}
                </option>
              ))}
            </select>
            <Button disabled={busy || password.trim().length < 12} onClick={() => run(false)}>
              Unlock
            </Button>
            {report && (
              <Button disabled={busy || password.trim().length < 12} onClick={() => run(false, true)}>
                Compare with saved report
              </Button>
            )}
            {report && comparison?.current === report && (
              <section>
                <strong>{[report.date, comparison.past.date].sort().join(' → ')}</strong>
                {compareReports(report, comparison.past, todayKey()).map((row) => (
                  <p key={row}>{row}</p>
                ))}
              </section>
            )}
          </>
        )}
        {count !== 0 && (
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              if (confirm('Delete local copies and pause sync? Cloud copies and applied measurements will remain.')) {
                stopSync(owner)
                forgetReports(owner)
                select('0')
                tell('Copies deleted.')
                setPassword('')
              }
            }}
          >
            Delete encrypted copies
          </Button>
        )}
        <p role="status">{message}</p>
        {supported(owner) && (
          <div className="space-y-2 border-t border-line pt-3">
            <p>
              Cloud sync stores encrypted report copies in Cloudflare D1. All existing and new copies will merge with this
              account on sign-in, save or reconnect. Keep your passphrase to open them on another device.
            </p>
            {enabled(owner) ? (
              <Button variant="ghost" onClick={() => stopSync(owner)}>
                Pause report sync
              </Button>
            ) : (
              <Button onClick={() => void syncReports(owner, 'enable')}>Enable encrypted report sync</Button>
            )}
            {enabled(owner) && (
              <Button variant="ghost" onClick={() => void syncReports(owner)}>
                Sync now
              </Button>
            )}
            <Button
              variant="danger"
              onClick={() => {
                if (
                  confirm(
                    'Erase this account’s cloud report archive and local copies here? Applied progress and other devices’ local copies remain.',
                  )
                )
                  void syncReports(owner, 'erase')
              }}
            >
              Erase cloud archive
            </Button>
            <p role="status">{status(owner)}</p>
          </div>
        )}
      </div>
    </details>
  )
}
export function BodyReport({ owner }: { owner: string }) {
  const state = useStore()
  const { profile, nutritionPrefs, weights, update, logWeight } = state
  const [imports, chooseRows] = useState<Draft[]>([])
  const [draft, set] = useState<Draft>(() => parseReport())
  const [text, paste] = useState('')
  const [busy, wait] = useState(false)
  const [reviewed, check] = useState(false)
  const [report, show] = useState<Report>()
  const [archiveId, clearArchive] = useState(0)
  const [note, tell] = useState('')
  const [eligible, screen] = useState(false)
  const [targets, replace] = useState(false)
  const [applied, done] = useState(false)
  const today = todayKey()
  const issues = errors(draft, today)
  function edit(next: Draft) {
    set(next)
    show(undefined)
    check(false)
    tell('')
    screen(false)
    replace(false)
    done(false)
  }
  async function read(file: File) {
    chooseRows([])
    wait(true)
    edit(parseReport())
    paste('')
    try {
      if (file.name.toLowerCase().endsWith('.csv')) {
        if (file.size > 1000000) throw Error('Large CSV')
        const choices = importScaleCSV(await file.text())
        chooseRows(choices)
        tell('Select one measurement. Check that it belongs to you.')
        return
      }
      const result = await (await import('../science/readFile')).readFile(file)
      edit(result)
      if (!result.originals.length) tell('No supported readings found. Enter them below.')
    } catch {
      tell(
        'Unable to read this file. Check CSV headers and dates, use a clear English image, an unlocked PDF up to five pages, or manual entry.',
      )
    } finally {
      wait(false)
    }
  }
  const v = report?.values
  const current = report?.date === today
  const kg = Number(v?.Weight) || profile!.weightKg
  const cm = Number(v?.Height) || profile!.heightCm
  const allowed =
    !state.checkIns.some((x) => x.date === today && x.redFlag) &&
    profile!.age >= 19 &&
    !needsReview(profile!, nutritionPrefs.conditions) &&
    kg >= 25 &&
    kg <= 300 &&
    cm >= 100 &&
    cm <= 250
  const changesProfile = current && !!(v?.Weight || v?.Height)
  const plan = report && allowed ? preview(state, report, today, eligible) : null
  const estimate = plan?.estimate
  const apply = () => {
    if (!report || active() !== owner || applied) return
    if (errors(report, todayKey()).length || (report.date === todayKey()) !== current) {
      edit(report)
      tell('Review the measurement date again.')
      return
    }
    if (changesProfile && !estimate) return
    if (v?.Weight) logWeight(report.date, kg)
    update((d) => ({
      ...(v?.Waist && { measurements: saveMeasurement(d.measurements, report.date, { waist: Number(v.Waist) }) }),
      ...(current && v?.Height && d.profile && { profile: { ...d.profile, heightCm: cm } }),
      ...(targets &&
        estimate && {
          targets: {
            ...d.targets,
            kcal: estimate.kcal,
            protein: estimate.protein,
            carbs: estimate.carbs,
            fat: estimate.fat,
            waterMl: estimate.waterMl,
          },
        }),
    }))
    done(true)
    tell('Applied to this profile. Check the saved progress below.')
  }
  return (
    <Card>
      <details className="text-sm">
        <summary className="cursor-pointer font-bold text-lime text-lg">Smart scale · import or enter readings</summary>
        <div className="mt-4 space-y-4">
          <p className="text-fog">
            For best results use English labels, one reading per line with units, and YYYY-MM-DD dates. Enter anything missed
            by hand.
          </p>
          <p>
            Processed on this device. Files stay out of Coach and cloud storage. Check every field against the original.
            Scale estimates cannot diagnose illness.
          </p>
          {!report ? (
            <fieldset disabled={busy} className="space-y-4">
              <Field label="PDF or image up to 10 MB · scale CSV up to 1 MB">
                <input
                  className={inputClass}
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/webp,.csv"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) void read(file)
                  }}
                />
              </Field>
              <p>
                Withings-style CSV needs Date (YYYY-MM-DD) and columns such as Weight (kg). English OCR only. Text also
                supports selected Hindi and Kannada labels.
              </p>
              {!!imports.length && (
                <select
                  aria-label="Choose scale reading"
                  className={inputClass}
                  defaultValue=""
                  onChange={(e) => {
                    edit(imports[+e.target.value])
                    chooseRows([])
                  }}
                >
                  <option value="" disabled>
                    Pick your reading
                  </option>
                  {imports.map((r, i) => (
                    <option key={i} value={i}>
                      {r.date} · row {i + 1} · {r.values.Weight ? r.values.Weight + ' kg' : r.originals.length + ' readings'}
                    </option>
                  ))}
                </select>
              )}
              {busy && <p role="status">Reading locally…</p>}
              <details>
                <summary className="cursor-pointer">Paste report text</summary>
                <textarea
                  className={inputClass}
                  maxLength={50000}
                  value={text}
                  placeholder="One line per reading, e.g. Weight 72 kg"
                  onChange={(e) => paste(e.target.value)}
                />
                <Button
                  disabled={!text}
                  onClick={() => {
                    edit(parseReport(text, 'text'))
                    paste('')
                  }}
                >
                  Read lines
                </Button>
              </details>
              <p>
                {draft.source} · {draft.originals.length} matched lines. Only matching lines are shown. Missing or
                conflicting units and values need manual review. Blank fields will be excluded. Confidence describes
                extraction only.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Measurement date">
                  <input
                    type="date"
                    max={today}
                    className={inputClass}
                    value={draft.date}
                    onChange={(e) => edit({ ...draft, date: e.target.value })}
                  />
                  {draft.originalDate}
                </Field>
                <Field label="Scale model (optional)">
                  <input
                    className={inputClass}
                    maxLength={40}
                    value={draft.device}
                    onChange={(e) => edit({ ...draft, device: e.target.value })}
                  />
                  {draft.originalDevice}
                </Field>
                {fields.map(([key, unit, , , kind]) => (
                  <div key={key}>
                    <Field label={key + (unit ? ' · ' + unit : '')}>
                      <input
                        aria-label={key}
                        className={inputClass}
                        inputMode="decimal"
                        maxLength={9}
                        value={draft.values[key] ?? ''}
                        onChange={(e) => edit({ ...draft, values: { ...draft.values, [key]: e.target.value } })}
                      />
                    </Field>
                    <p className="text-xs text-fog">{kind}</p>
                    {draft.originals
                      .filter((o) => o.key === key)
                      .map((o, i) => (
                        <p className="text-xs break-words" key={i}>
                          {o.raw} · {o.confidence} confidence
                        </p>
                      ))}
                  </div>
                ))}
              </div>
              {issues.map((issue) => (
                <p key={issue} className="text-ember">
                  {issue}
                </p>
              ))}
              <label className="block">
                <input type="checkbox" checked={reviewed} onChange={(e) => check(e.target.checked)} /> I checked the date,
                units, missing readings and corrections.
              </label>
              <Button disabled={!!issues.length || !reviewed} onClick={() => show(confirmReport(draft, reviewed, today))}>
                Confirm and preview
              </Button>
            </fieldset>
          ) : (
            <>
              <h3 className="font-bold">
                {report.date} · {report.device || 'Device unspecified'}
              </h3>
              {fields.map(
                ([key, unit, , , kind]) =>
                  v?.[key] && (
                    <p key={key}>
                      {key} · {v[key]} {unit} · {kind}
                    </p>
                  ),
              )}
              <p>
                Only weight and waist enter progress. Today’s weight and height also affect future workout personalization.
                Other readings remain in this report.
              </p>
              {weights.some((w) => w.date === report.date) && v?.Weight && (
                <p className="text-ember">This replaces the weight recorded for this date.</p>
              )}
              {changesProfile &&
                (allowed ? (
                  <label className="block">
                    <input
                      type="checkbox"
                      checked={eligible}
                      disabled={applied}
                      onChange={(e) => {
                        screen(e.target.checked)
                        replace(false)
                      }}
                    />{' '}
                    I have no medical restrictions, pregnancy, eating disorder concerns or unexplained weight changes
                    requiring professional review.
                  </label>
                ) : (
                  <p>Record only in the encrypted archive. Review changes with a qualified professional.</p>
                ))}
              {estimate && (
                <>
                  <p>
                    Using {kg} kg and {cm} cm including existing profile fields where missing. Calculated BMI {bmi(kg, cm)}.
                    Daily estimate ≈ {estimate.kcal} kcal · {estimate.protein} g protein.
                  </p>
                  {[...estimate.assumptions, ...estimate.warnings].map((line, i) => (
                    <p key={i} className="text-fog">
                      {line}
                    </p>
                  ))}
                  {plan && (
                    <section className="space-y-2">
                      <strong>Today's preview · {profile!.goal}</strong>
                      <p>
                        {plan.recovery
                          ? [SUGGESTION_LABELS[plan.recovery.suggestion], ...plan.recovery.reasons, plan.recovery.care]
                              .filter(Boolean)
                              .join(' · ')
                          : 'Complete today’s training check-in for a recovery and session suggestion.'}
                      </p>
                      {plan.session ? (
                        <p>
                          {plan.session.title} · {plan.session.minutes} min ·{' '}
                          {plan.session.exercises
                            .map((x) => exerciseById(x.exerciseId).name + ' × ' + x.sets + ' sets')
                            .join(', ')}
                        </p>
                      ) : (
                        plan.recovery && <p>No further workout suggested today.</p>
                      )}
                      <p>Meal ideas using your food settings</p>
                      {plan.menu.meals.map((m) => (
                        <p key={m.slot}>
                          {m.slot} · {m.name}
                        </p>
                      ))}
                      {plan.menu.problems.map((m, i) => (
                        <p key={i}>{m}</p>
                      ))}
                      <p>
                        Check ingredients and portions before eating. This preview leaves saved sessions and menus unchanged.
                      </p>
                    </section>
                  )}
                  <label className="block">
                    <input
                      type="checkbox"
                      checked={targets}
                      disabled={applied}
                      onChange={(e) => replace(e.target.checked)}
                    />{' '}
                    Replace energy, macro and water targets for future planning. Keep saved menus.
                  </label>
                </>
              )}
              <p>
                Applied fields use ordinary, unencrypted app storage and may sync with your account. Existing waist readings
                for this date will be replaced if provided.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={applied || (!!changesProfile && !estimate) || !(v?.Weight || v?.Waist || changesProfile)}
                  onClick={apply}
                >
                  Apply to profile and progress
                </Button>
                <Button variant="ghost" onClick={() => edit(report)}>
                  Edit readings
                </Button>
              </div>
            </>
          )}
          <p role="status">{note}</p>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              edit(parseReport())
              paste('')
              chooseRows([])
              clearArchive(archiveId + 1)
            }}
          >
            Clear current report
          </Button>
          <Archive
            key={archiveId}
            owner={owner}
            report={report}
            open={(r) => {
              edit(r)
              paste('')
            }}
          />
          <Reading />
        </div>
      </details>
    </Card>
  )
}
