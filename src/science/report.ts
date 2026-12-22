const translations: Record<string, string> = {
  वजन: 'Weight',
  वज़न: 'Weight',
  ऊंचाई: 'Height',
  लंबाई: 'Height',
  कमर: 'Waist',
  'शरीर में वसा': 'Body fat',
  तारीख: 'Date',
  दिनांक: 'Date',
  ತೂಕ: 'Weight',
  ಎತ್ತರ: 'Height',
  ಸೊಂಟ: 'Waist',
  ದಿನಾಂಕ: 'Date',
  'ದೇಹದ ಕೊಬ್ಬು': 'Body fat',
}
function normalize(line: string) {
  let text = line
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[०-९೦-೯]/g, (d) => String(d.charCodeAt(0) - (d.charCodeAt(0) >= 0xce6 ? 0xce6 : 0x966)))
  for (const [local, en] of Object.entries(translations)) if (text.startsWith(local)) text = en + text.slice(local.length)
  return text.replace(/(किलो|किग्रा|ಕೆಜಿ)$/, 'kg').replace(/(सेमी|ಸೆಂಮೀ)$/, 'cm')
}
// Units and bounds are input validation rules, never clinical reference intervals.
export const fields = [
  ['Weight', 'kg', 20, 400, 'measured', 'body weight'],
  ['Height', 'cm', 80, 250, 'measured', 'stature'],
  ['Waist', 'cm', 10, 300, 'measured', 'waist circumference'],
  ['BMI', '', 1, 200, 'calculated', 'body mass index'],
  ['Body fat', '%', 0, 100, 'estimate', 'percent body fat', 'body fat percentage', 'fat percentage', 'pbf'],
  ['Fat mass', 'kg', 0, 400, 'estimate', 'body fat mass'],
  ['Fat-free mass', 'kg', 0, 400, 'estimate', 'fat free mass', 'ffm', 'fat-free body weight'],
  ['Skeletal muscle mass', 'kg', 0, 400, 'estimate', 'smm'],
  ['Subcutaneous fat', '%', 0, 100, 'estimate'],
  ['Visceral fat', 'rating', 0, 200, 'estimate', 'visceral fat rating', 'visceral fat level'],
  ['Body water', '%', 0, 100, 'estimate', 'total body water', 'water'],
  ['Bone mass', 'kg', 0, 100, 'estimate'],
  ['BMR', 'kcal', 1, 10000, 'estimate', 'basal metabolic rate'],
  ['Metabolic age', 'years', 1, 150, 'estimate', 'body age'],
  ['Protein', '%', 0, 100, 'estimate', 'protein rate'],
] as const
export type Key = (typeof fields)[number][0]
export type Values = Partial<Record<Key, string>>
export type Source = 'CSV' | 'manual' | 'text' | 'OCR' | 'PDF'
export interface Draft {
  source: Source
  date: string
  device: string
  originals: { key: Key; raw: string; confidence: 'low' | 'medium' }[]
  values: Values
  originalDate?: string
  originalDevice?: string
}
export interface Report extends Draft {
  confirmed: string
}
export function validDate(value: string, today: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || value > today || value < '1900-01-01') return false
  const d = new Date(value)
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === value
}
export function parseReport(text = '', source: Source = 'manual'): Draft {
  if (text.length > 50000) throw Error('Input too long')
  const draft: Draft = { source, date: '', device: '', originals: [], values: {} }
  for (const line of text.split(/\r?\n/)) {
    if (line.length > 120) continue
    const clean = normalize(line)
    const india = clean.match(/^(?:date|measurement date|test date)[: ]+(\d\d)[./-](\d\d)[./-](\d{4})$/i)
    if (india) {
      const normalized = india[3] + '-' + india[2] + '-' + india[1]
      draft.date =
        (+india[1] <= 12 && india[1] !== india[2]) || (draft.originalDate && draft.date !== normalized) ? '' : normalized
      draft.originalDate = line.trim()
      continue
    }
    const date = clean.match(/^(?:measurement date|date|test date)[: ]+(\d{4}[-/]\d\d[-/]\d\d)$/i)
    if (date) {
      const normalized = date[1].replaceAll('/', '-')
      draft.date = draft.originalDate && draft.date !== normalized ? '' : normalized
      draft.originalDate = date[1]
    }
    const model = clean.match(/^(?:device|model|scale)[: ]+([a-z0-9][a-z0-9 ._-]{0,39})$/i)
    if (model) {
      draft.device = model[1]
      draft.originalDevice = model[1]
    }
    const normalizedLine = clean.replace(/^([a-z -]+?)\s*\((kg|lb|cm|%|kcal)\)[: ]+(\d+(?:[.,]\d+)?)$/i, '$1 $3 $2')
    const m = normalizedLine.match(
      /^([a-z -]+?)\s*[:=]?\s*(\d{1,5}(?:[.,]\d{1,3})?)\s*(kg|lbs?|cm|m|in|%|kcal(?:\/day)?|years?|yrs?|rating|kg\/m²)?$/i,
    )
    if (!m) continue
    const field = fields.find(([name, , , , , ...aliases]) =>
      [name, ...aliases].some((alias) => alias.toLowerCase() === m[1].trim().toLowerCase()),
    )
    if (!field) continue
    const [key, unit] = field
    const given = m[3]?.toLowerCase() ?? ''
    const factor =
      given === unit ||
      (unit === 'years' && /^y/.test(given)) ||
      (key === 'BMI' && given === 'kg/m²') ||
      (key === 'BMR' && given === 'kcal/day') ||
      (!given && unit === 'rating')
        ? 1
        : unit === 'kg' && /^lb/.test(given)
          ? 0.45359237
          : unit === 'cm' && given === 'm'
            ? 100
            : unit === 'cm' && given === 'in'
              ? 2.54
              : 0
    const n = Number(m[2].replace(',', '.'))
    const value = factor ? String(Math.round(n * factor * 100) / 100) : ''
    draft.originals.push({
      key,
      raw: line.trim(),
      confidence: !factor || source === 'OCR' || m[2].includes(',') ? 'low' : 'medium',
    })
    draft.values[key] = key in draft.values && draft.values[key] !== value ? '' : value
  }
  return draft
}
export function errors(d: Draft, today: string) {
  const issues: string[] = []
  if (!validDate(d.date, today)) issues.push('Check the measurement date.')
  if (!Object.values(d.values).some(Boolean)) issues.push('Enter at least one reading.')
  for (const [key, , lo, hi] of fields) {
    const raw = d.values[key]
    if (raw && (!/^\d+(\.\d+)?$/.test(raw) || Number(raw) < lo || Number(raw) > hi)) issues.push('Check ' + key + '.')
  }
  const w = Number(d.values.Weight)
  if (w && ['Fat mass', 'Fat-free mass', 'Bone mass', 'Skeletal muscle mass'].some((k) => Number(d.values[k as Key]) > w))
    issues.push('A component exceeds total weight.')
  // Tolerances detect contradictory transcriptions, they do not describe a healthy range.
  if (
    w > 0 &&
    Number(d.values.Height) > 0 &&
    Number.isFinite(w + Number(d.values.Height)) &&
    d.values.BMI &&
    Math.abs(bmi(w, Number(d.values.Height)) - Number(d.values.BMI)) > 1
  )
    issues.push('BMI conflicts with height and weight. Check the inputs or clear the reported BMI.')
  if (w && Math.abs(Number(d.values['Fat mass']) - (Number(d.values['Body fat']) * w) / 100) > 1)
    issues.push('Fat percentage and fat mass conflict. Check or clear a reading.')
  if (w && Math.abs(Number(d.values['Fat mass']) + Number(d.values['Fat-free mass']) - w) > 1)
    issues.push('Fat and fat-free mass conflict with total weight. Check or clear a reading.')
  return issues
}
export function confirmReport(d: Draft, checked: boolean, today: string): Report {
  if (!checked || errors(d, today).length) throw Error('Review required')
  return { ...d, values: { ...d.values }, confirmed: new Date().toISOString() }
}
export function bmi(kg: number, cm: number) {
  if (!Number.isFinite(kg + cm) || kg <= 0 || cm <= 0) throw Error('Invalid dimensions')
  return Math.round((10 * kg) / (cm / 100) ** 2) / 10
}
