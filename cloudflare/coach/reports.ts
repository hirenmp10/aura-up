import type { D1Database } from './types'
type Snapshot = { generation: string; revision: number; records: string }
export async function reports(db: D1Database, key: string, request: Request) {
  const result = (status: number, body: object) =>
    Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
  if (request.method !== 'POST') return result(405, { error: 'method' })
  if (!request.headers.get('content-type')?.startsWith('application/json')) return result(415, { error: 'content' })
  const reader = request.body?.getReader()
  if (!reader) return result(400, { error: 'invalid' })
  let size = 0,
    text = ''
  const decoder = new TextDecoder()
  while (true) {
    const part = await reader.read()
    if (part.done) break
    size += part.value.byteLength
    if (size > 510000) {
      await reader.cancel()
      return result(413, { error: 'full' })
    }
    text += decoder.decode(part.value, { stream: true })
  }
  const input = JSON.parse(text + decoder.decode()) as Record<string, unknown>
  if (!input || input.account !== key) return result(403, { error: 'account' })
  const read = () =>
    db.prepare('SELECT generation,revision,records FROM report_vaults WHERE owner=?').bind(key).first<Snapshot>()
  if (input.action === 'read') {
    const row = await read()
    return result(200, {
      account: key,
      generation: row?.generation ?? 'initial',
      revision: row?.revision ?? 0,
      records: JSON.parse(row?.records ?? '[]'),
    })
  }
  const { generation, revision, records, action } = input
  if (typeof generation !== 'string' || !Number.isSafeInteger(revision) || !['append', 'erase'].includes(String(action)))
    return result(400, { error: 'invalid' })
  const row = await read()
  if (generation !== (row?.generation ?? 'initial') || revision !== (row?.revision ?? 0))
    return result(409, { error: 'changed' })
  let next: string[] = []
  if (action === 'append') {
    if (
      !Array.isArray(records) ||
      !records.length ||
      records.some((s) => typeof s !== 'string' || s.length < 64 || s.length % 4 !== 0 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(s))
    )
      return result(400, { error: 'invalid' })
    next = [...new Set<string>([...records, ...JSON.parse(row?.records ?? '[]')])]
  } else if (action !== 'erase') return result(400, { error: 'invalid' })
  const json = JSON.stringify(next)
  if (json.length > 500000 || next.length > 200) return result(413, { error: 'full' })
  const epoch = action === 'erase' ? crypto.randomUUID() : generation
  const updated = row
    ? await db
        .prepare(
          'UPDATE report_vaults SET records=?, generation=?, revision=revision+1 WHERE owner=? AND generation=? AND revision=? RETURNING revision',
        )
        .bind(json, epoch, key, generation, revision)
        .first()
    : await db
        .prepare('INSERT OR IGNORE INTO report_vaults(owner,generation,revision,records) VALUES(?,?,1,?) RETURNING revision')
        .bind(key, epoch, json)
        .first()
  return updated
    ? result(200, { account: key, generation: epoch, revision: updated.revision, records: next })
    : result(409, { error: 'changed' })
}
