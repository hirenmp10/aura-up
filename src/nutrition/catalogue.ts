import usda from '../data/usda.json'
export type Row = [number | string, string, number, number, number, number, number | null]
export const records = usda as Row[]
export function amount(row: Row, g: number) {
  if (!Number.isFinite(g) || g <= 0 || g > 3000) throw Error('Check portion')
  const scale = (v: number) => Math.round((v * g) / 10) / 10
  return {
    kcal: Math.round((row[2] * g) / 100),
    protein: scale(row[3]),
    carbs: scale(row[4]),
    fat: scale(row[5]),
    ...(row[6] !== null && { fibre: scale(row[6]) }),
  }
}
export function lookup(rows: Row[], q: string) {
  const tokens = q.trim().toLowerCase().split(/\s+/)
  if (!tokens[0]) return []
  return rows
    .filter(([id, name]) => tokens.every((t) => String(id).toLowerCase() === t || name.toLowerCase().includes(t)))
    .slice(0, 50)
}
export async function importIndian(file: File) {
  if (file.size > 2_000_000) throw Error('Size')
  const data = await file.arrayBuffer()
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
  if (hash !== 'c39023890f45b86b7f68578a4f740c5772234402111054c28a7a867d8dda25d9') throw Error('Different edition')
  const { unzipSync, strFromU8 } = await import('fflate')
  const files = unzipSync(new Uint8Array(data), {
    filter: (f) => ['xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml'].includes(f.name),
  })
  const xml = (path: string) => new DOMParser().parseFromString(strFromU8(files[path]), 'application/xml')
  const strings = Array.from(xml('xl/sharedStrings.xml').getElementsByTagName('si'), (e) => e.textContent!)
  const sheet = xml('xl/worksheets/sheet1.xml')
  const rows = Array.from(sheet.getElementsByTagName('row'))
    .slice(1)
    .map((r) => {
      const cells: Record<string, string> = {}
      for (const c of Array.from(r.children).slice(0, 10)) {
        const v = c.getElementsByTagName('v')[0]?.textContent
        if (v) cells[c.getAttribute('r')!.replace(/\d+/g, '')] = c.getAttribute('t') === 's' ? strings[Number(v)] : v
      }
      if (!cells.A || !cells.B || !['E', 'G', 'F', 'H', 'J'].every((k) => Number.isFinite(Number(cells[k]))))
        throw Error('Invalid row')
      return [cells.A, cells.B, +cells.E, +cells.G, +cells.F, +cells.H, +cells.J] as Row
    })
  if (rows.length !== 1014) throw Error('Incomplete')
  return rows
}
