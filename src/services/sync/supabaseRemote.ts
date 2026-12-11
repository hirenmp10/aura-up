import type { SupabaseClient } from '@supabase/supabase-js'
import type { Pull, Remote } from './engine'
import { TABLES, type Row, type TableName } from './rows'

const PAGE = 1000
const BATCH = 2000

export function supabaseRemote(client: SupabaseClient, userId: string): Remote {
  /** Reads every page by id, so rows changing meanwhile can't shift one out of view. */
  async function read(table: string, column: string, since: string | null) {
    const rows: Row[] = []
    let after: unknown
    for (;;) {
      let query = client.from(table).select('*').eq('user_id', userId)
      if (since) query = query.gt(column, since)
      if (after !== undefined) query = query.gt('id', after as string)
      const { data, error } = await query.order('id').limit(PAGE)
      if (error) throw error
      rows.push(...(data as Row[]))
      if (data.length < PAGE) return rows
      after = (data[data.length - 1] as Row).id
    }
  }
  return {
    async pull(since) {
      const { data: cursor, error } = await client.rpc('sync_cursor')
      if (error) throw error
      const [tables, deletions] = await Promise.all([
        Promise.all(TABLES.map(async (t) => [t.name, await read(t.name, 'updated_at', since)] as const)),
        since ? read('sync_deletions', 'deleted_at', since) : Promise.resolve([]),
      ])
      return {
        cursor: cursor as string,
        rows: Object.fromEntries(tables) as Pull['rows'],
        deleted: deletions.map((d) => ({ table: d.table_name as TableName, key: d.row_key as Row })),
      }
    },
    async apply(ops, since) {
      for (let i = 0; i < ops.length; i += BATCH) {
        const { error } = await client.rpc('sync_apply', { p_ops: ops.slice(i, i + BATCH), p_since: since })
        if (error) throw error
      }
    },
  }
}
