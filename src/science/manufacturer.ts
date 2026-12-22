import { parseReport, type Draft } from './report'

// Accept only known measurement columns. Never pass through names, notes, account IDs or serial numbers.
const names: Record<string, string> = {
  'weight (kg)': 'Weight kg',
  'weight (lb)': 'Weight lb',
  'weight (lbs)': 'Weight lb',
  'fat mass (kg)': 'Fat mass kg',
  'fat mass (%)': 'Body fat %',
  'body fat (%)': 'Body fat %',
  'bone mass (kg)': 'Bone mass kg',
  'height (cm)': 'Height cm',
  'waist (cm)': 'Waist cm',
  'fat free mass (kg)': 'Fat-free mass kg',
  'skeletal muscle mass (kg)': 'Skeletal muscle mass kg',
}
function columns(row: string, delimiter: string) {
  const cols: string[] = []
  let quoted = false,
    cell = ''
  for (const c of row) {
    if (c === '"') quoted = !quoted
    else if (!quoted && c === delimiter) {
      cols.push(cell.trim())
      cell = ''
    } else cell += c
  }
  if (quoted) throw Error('Malformed row')
  return [...cols, cell.trim()]
}
export function importScaleCSV(text: string): Draft[] {
  if (text.length > 1000000) throw Error('Too large')
  const [header, ...rows] = text.trim().split(/\r?\n/)
  const sep = header.includes(';') ? ';' : ','
  const keys = columns(header, sep).map((k) => k.toLowerCase())
  const index = keys.indexOf('date')
  if (index === -1 || rows.length > 3000) throw Error('Unsupported file')
  const drafts: Draft[] = []
  for (const row of rows) {
    const cells = columns(row, sep)
    if (cells.length !== keys.length) continue
    const date = cells[index].match(/^(\d{4}-\d\d-\d\d)(?:[T ]\d\d:\d\d(?::\d\d)?(?:Z|[+-]\d\d:\d\d)?)?$/)?.[1]
    if (!date) continue
    const lines = ['Date: ' + date]
    for (const [i, k] of keys.entries()) {
      if (!Object.hasOwn(names, k) || !/^\d+(?:[.,]\d{1,3})?$/.test(cells[i])) continue
      const label = names[k]
      const cut = label.lastIndexOf(' ')
      lines.push(label.slice(0, cut) + ' ' + cells[i] + label.slice(cut))
    }
    const d = parseReport(lines.join('\n'), 'CSV')
    if (d.originals.length) drafts.push(d)
  }
  if (!drafts.length) throw Error('No compatible readings')
  return drafts.sort((a, b) => b.date.localeCompare(a.date))
}
