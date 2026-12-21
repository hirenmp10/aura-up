/** A D1 stand-in over node:sqlite (the same SQL dialect as D1), with every migration in cloudflare/migrations applied. */
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { D1Database, D1PreparedStatement } from '../cloudflare/coach/types'

export function d1(): D1Database & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:')
  for (const f of readdirSync('cloudflare/migrations').filter((n) => n.endsWith('.sql')).sort()) raw.exec(readFileSync(`cloudflare/migrations/${f}`, 'utf8'))
  type Stmt = D1PreparedStatement & { exec(): Record<string, unknown>[] }
  const statement = (sql: string, values: unknown[] = []): Stmt => {
    const args = values.map((v) => (typeof v === 'boolean' ? Number(v) : v)) as (string | number | null)[]
    // D1 binds ?1, ?2 … by number. Node 22.12's node:sqlite (CI) binds only plain ? by position, so each ?N becomes ? with its value.
    if (/\?\d/.test(sql) && /\?(?!\d)/.test(sql)) throw new Error(`stand-in: mixed ? and ?N in ${sql}`)
    const order: number[] = []
    const text = sql.replace(/\?(\d+)/g, (_, n: string) => (order.push(Number(n) - 1), '?'))
    const bound = order.length ? order.map((i) => args[i]) : args
    const exec = () => raw.prepare(text).all(...bound) as Record<string, unknown>[]
    return {
      exec,
      bind: (...v) => statement(sql, v),
      first: async <T,>() => (exec()[0] as T) ?? null,
      all: async <T,>() => ({ results: exec() as T[], success: true }),
      run: async () => ({ results: exec(), success: true }),
    }
  }
  return {
    raw,
    prepare: (sql) => statement(sql),
    // Like D1: the whole batch runs as one transaction with nothing else in between.
    async batch<T>(statements: D1PreparedStatement[]) {
      raw.exec('begin')
      try {
        const out = (statements as Stmt[]).map((st) => ({ results: st.exec() as T[], success: true }))
        raw.exec('commit')
        return out
      } catch (e) {
        raw.exec('rollback')
        throw e
      }
    },
  }
}

