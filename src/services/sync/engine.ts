import type { Data } from '../../store/useStore'
import { DERIVED, fromRows, OPTIONAL, TABLES, toRows, type Row, type TableName, type Tables } from './rows'

export interface Op { op: 'upsert' | 'delete'; table: TableName; row: Row }

export interface Pull {
  /** server time to pull from next */
  cursor: string
  rows: Partial<Tables>
  deleted: { table: TableName; key: Row }[]
}

/** The only things sync needs from a backend. Every call is scoped to the signed-in user. */
export interface Remote {
  /** Everything, or only what changed after `since`. */
  pull(since: string | null): Promise<Pull>
  /** All or nothing. Rejects if any touched row changed on the server after `since`. */
  apply(ops: Op[], since: string): Promise<void>
}

/** "table|key" → canonical JSON of the row. */
export type Snapshot = Record<string, string>

export interface SyncState {
  /** what this device and the server last agreed on */
  rows: Snapshot
  cursor: string | null
  /** the server's version of each conflicting row (null: deleted there) */
  theirs: Record<string, string | null>
}

export const EMPTY_STATE: SyncState = { rows: {}, cursor: null, theirs: {} }

/** A record edited both here and elsewhere, waiting for the user to choose. */
export interface Conflict {
  key: string
  /** rows that are resolved together, e.g. a workout and its sets */
  keys: string[]
  table: TableName
  mine: Row | null
  theirs: Row | null
}

/** Deletion records are purged after 90 days, so older devices download everything again. */
const MAX_CURSOR_AGE = 80 * 86400000

const CHILDREN: Partial<Record<TableName, { parent: TableName; column: string }>> = {
  exercise_sets: { parent: 'workout_sessions', column: 'session_client_id' },
  user_feedback: { parent: 'workout_sessions', column: 'session_client_id' },
  coach_messages: { parent: 'coach_conversations', column: 'conversation_client_id' },
}

/** Postgres jsonb does not keep object key order, so compare with keys sorted. */
const sortKeys = (_: string, v: unknown) =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v

const canonical = (table: TableName, columns: readonly string[], row: Row) =>
  JSON.stringify(columns.filter((c) => row[c] != null || !OPTIONAL[table]?.includes(c)).map((c) => [c, row[c] ?? null]), sortKeys)
const parse = (value: string): Row => Object.fromEntries(JSON.parse(value))
const tableOf = (key: string) => key.slice(0, key.indexOf('|')) as TableName
const keyOf = (table: TableName, row: Row) => `${table}|${TABLES.find((t) => t.name === table)!.keys.map((k) => row[k]).join('|')}`

export function snapshot(tables: Partial<Tables>): Snapshot {
  const out: Snapshot = {}
  for (const t of TABLES) {
    for (const row of tables[t.name] ?? []) out[keyOf(t.name, row)] = canonical(t.name, t.columns, row)
  }
  return out
}

function unsnapshot(s: Snapshot): Tables {
  const tables = Object.fromEntries(TABLES.map((t) => [t.name, [] as Row[]])) as Tables
  for (const [key, value] of Object.entries(s)) tables[tableOf(key)].push(parse(value))
  return tables
}

/**
 * Three-way merge. `base` is what was last agreed with the server. A change on one side
 * is taken. A record changed differently on both sides is a conflict: this device keeps
 * its version, the server keeps its own, and neither is overwritten until the user chooses.
 */
export function merge(base: Snapshot, local: Snapshot, remote: Snapshot): { merged: Snapshot; conflicts: Set<string> } {
  const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])
  const conflicts = new Set<string>()
  for (const key of keys) {
    // Derived rows are recalculated from other records, so there is nothing to lose.
    if (local[key] !== base[key] && remote[key] !== base[key] && local[key] !== remote[key] && !DERIVED.includes(tableOf(key))) conflicts.add(key)
  }
  // Hold a conflicting record's children with it.
  for (const key of keys) {
    const child = CHILDREN[tableOf(key)]
    const value = local[key] ?? remote[key] ?? base[key]
    if (child && local[key] !== remote[key] && conflicts.has(`${child.parent}|${parse(value)[child.column]}`)) conflicts.add(key)
  }
  const merged: Snapshot = {}
  for (const key of keys) {
    const value = conflicts.has(key) || local[key] !== base[key] ? local[key] : remote[key]
    if (value !== undefined) merged[key] = value
  }
  return { merged, conflicts }
}

function describeConflicts(conflicts: Set<string>, local: Snapshot, remote: Snapshot): Conflict[] {
  const parentOf = (key: string) => {
    const child = CHILDREN[tableOf(key)]
    const parent = child && `${child.parent}|${parse(local[key] ?? remote[key])[child.column]}`
    return parent && conflicts.has(parent) ? parent : key
  }
  const groups = new Map<string, string[]>()
  for (const key of conflicts) groups.set(parentOf(key), [...(groups.get(parentOf(key)) ?? []), key])
  return [...groups].map(([key, keys]) => ({
    key, keys, table: tableOf(key),
    mine: local[key] ? parse(local[key]) : null,
    theirs: remote[key] ? parse(remote[key]) : null,
  }))
}

/** Records the user's choice; the next sync carries it out. */
export function resolveConflict(state: SyncState, conflict: Conflict, keep: 'mine' | 'theirs', data: Data): SyncState {
  const local = snapshot(toRows(data))
  const rows = { ...state.rows }
  for (const key of conflict.keys) {
    // Pretending the other side is unchanged makes the chosen side win.
    const value = keep === 'mine' ? state.theirs[key] : local[key]
    if (value === undefined || value === null) delete rows[key]
    else rows[key] = value
  }
  return { ...state, rows }
}

/** Number of local changes the server has not confirmed yet. */
export function pendingChanges(data: Data, base: Snapshot) {
  if (!data.profile) return 0
  const local = snapshot(toRows(data))
  // Derived rows are recalculated from other records, so they aren't counted as separate changes.
  return [...new Set([...Object.keys(base), ...Object.keys(local)])]
    .filter((k) => !DERIVED.includes(tableOf(k)) && base[k] !== local[k]).length
}

export interface SyncContext {
  remote: Remote
  getData: () => Data
  setData: (d: Data) => void
  loadBase: () => SyncState
  saveBase: (s: SyncState) => void
  /** false once the user has logged out or switched account */
  isCurrent: () => boolean
}

/** One round of sync. Returns the conflicts still waiting for the user. */
export async function syncOnce(ctx: SyncContext): Promise<Conflict[]> {
  const saved = ctx.loadBase()
  const incremental = !!ctx.getData().profile && !!saved.cursor && Date.now() - Date.parse(saved.cursor) < MAX_CURSOR_AGE
  const pulled = await ctx.remote.pull(incremental ? saved.cursor : null)
  if (!ctx.isCurrent()) return []

  let server: Snapshot
  if (incremental) {
    server = { ...saved.rows }
    for (const [key, value] of Object.entries(saved.theirs)) {
      if (value === null) delete server[key]
      else server[key] = value
    }
    for (const d of pulled.deleted) delete server[keyOf(d.table, d.key)]
    Object.assign(server, snapshot(pulled.rows))
  } else {
    server = snapshot(pulled.rows)
  }

  const data = ctx.getData()
  // With no local profile there is nothing authoritative here, so never infer deletions.
  const base = data.profile ? saved.rows : {}
  const local = snapshot(toRows(data))
  const { merged, conflicts } = merge(base, local, server)

  const changedLocally = Object.keys({ ...local, ...merged }).some((k) => local[k] !== merged[k])
  if (changedLocally) ctx.setData(fromRows(unsnapshot(merged), data))

  const theirs = Object.fromEntries([...conflicts].map((k) => [k, server[k] ?? null]))
  // Record what already matches the server before attempting any writes.
  const agreed: Snapshot = { ...base }
  for (const key of Object.keys({ ...base, ...merged, ...server })) {
    if (!conflicts.has(key) && merged[key] === server[key]) {
      if (server[key] === undefined) delete agreed[key]
      else agreed[key] = server[key]
    }
  }
  // The cursor only moves once the writes have succeeded.
  ctx.saveBase({ rows: agreed, cursor: saved.cursor, theirs })

  const ops: Op[] = []
  // Deletes: children first.
  for (const t of [...TABLES].reverse()) {
    for (const [key, value] of Object.entries(server)) {
      if (tableOf(key) !== t.name || merged[key] !== undefined || conflicts.has(key)) continue
      const row = parse(value)
      ops.push({ op: 'delete', table: t.name, row: Object.fromEntries(t.keys.map((k) => [k, row[k]])) })
    }
  }
  // Upserts: parents first.
  for (const t of TABLES) {
    for (const [key, value] of Object.entries(merged)) {
      if (tableOf(key) !== t.name || server[key] === value || conflicts.has(key)) continue
      // An empty optional column is written explicitly, so it can also be cleared.
      const empty = Object.fromEntries((OPTIONAL[t.name] ?? []).map((c) => [c, null]))
      ops.push({ op: 'upsert', table: t.name, row: { ...empty, ...parse(value) } })
    }
  }
  if (ops.length) {
    if (!ctx.isCurrent()) return []
    await ctx.remote.apply(ops, pulled.cursor)
  }

  if (ctx.isCurrent()) {
    const rows = { ...merged }
    for (const key of conflicts) {
      if (base[key] === undefined) delete rows[key]
      else rows[key] = base[key]
    }
    ctx.saveBase({ rows, cursor: pulled.cursor, theirs })
  }
  return describeConflicts(conflicts, local, server)
}
