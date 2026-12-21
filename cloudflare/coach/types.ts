/**
 * The few Cloudflare runtime shapes this gateway uses, written out so the code type-checks without the
 * @cloudflare/workers-types package. They match the documented D1 and Workers AI binding APIs.
 */
export interface D1Result<T = Record<string, unknown>> { results: T[]; success: boolean }
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = Record<string, unknown>>(): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>
  run(): Promise<D1Result>
}
export interface D1Database {
  prepare(sql: string): D1PreparedStatement
  /** Runs the statements in order inside one transaction. */
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>
}
export interface Ai {
  run(model: string, inputs: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown>
}

export interface GatewayEnv {
  DB: D1Database
  AI?: Ai
  [key: string]: unknown
}
