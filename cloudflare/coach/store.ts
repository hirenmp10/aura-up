/**
 * The gateway's server-side state on D1, with the same behaviour as the Supabase functions
 * (supabase/migrations: ai_reserve_usage, ai_add_tokens, ai_begin_request_once, ai_cancel_request, ai_settings).
 * Every check-and-count is one UPDATE statement, so parallel requests can't both take the last unit of quota.
 */
import type { Limits, Reservation } from '../../supabase/functions/_shared/gateway.ts'
import type { D1Database } from './types.ts'

const MINUTE = 60_000
const HOUR = 3_600_000
export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const monthStart = (ms: number) => `${utcDay(ms).slice(0, 8)}01`

export interface StoreLimits extends Limits {
  /** all users together, per UTC day: keeps the shared free allowance from being used up by one day's traffic */
  perDayTotal: number
}

export function d1Store(db: D1Database, clock: () => number = Date.now) {
  return {
    async hasConsent(user: string, version: number): Promise<boolean> {
      const row = await db.prepare('select granted, version from ai_consent where user_key = ?1 order by id desc limit 1').bind(user).first<{ granted: number; version: number }>()
      return !!row && row.granted === 1 && row.version === version
    },

    async latestConsent(user: string): Promise<{ version: number; granted: boolean } | null> {
      const row = await db.prepare('select granted, version from ai_consent where user_key = ?1 order by id desc limit 1').bind(user).first<{ granted: number; version: number }>()
      return row ? { version: row.version, granted: row.granted === 1 } : null
    },

    /** Adds a consent record unless it would repeat the latest one. At most 20 changes a day per user. */
    async recordConsent(user: string, version: number, granted: boolean): Promise<'saved' | 'unchanged' | 'too_many'> {
      const latest = await this.latestConsent(user)
      if (latest && latest.version === version && latest.granted === granted) return 'unchanged'
      const now = clock()
      const recent = await db.prepare('select count(*) as n from ai_consent where user_key = ?1 and created_at > ?2').bind(user, now - 24 * HOUR).first<{ n: number }>()
      if ((recent?.n ?? 0) >= 20) return 'too_many'
      await db.prepare('insert into ai_consent (user_key, version, granted, created_at) values (?1, ?2, ?3, ?4)').bind(user, version, granted ? 1 : 0, now).run()
      return 'saved'
    },

    /** Counts one request and holds `hold` tokens, or says which limit stopped it. */
    async reserve(user: string, limits: StoreLimits, hold: number): Promise<Reservation> {
      const now = clock()
      const day = utcDay(now)
      const month = monthStart(now)
      const [, updated] = await db.batch<{ requests: number }>([
        db.prepare('insert or ignore into ai_usage (user_key, day) values (?1, ?2)').bind(user, day),
        db.prepare(`
          update ai_usage set
            requests = requests + 1,
            tokens = tokens + max(?9, 0),
            minute_requests = case when minute_start <= ?3 - ${MINUTE} then 1 else minute_requests + 1 end,
            minute_start = case when minute_start <= ?3 - ${MINUTE} then ?3 else minute_start end
          where user_key = ?1 and day = ?2
            and ?4 > (case when minute_start <= ?3 - ${MINUTE} then 0 else minute_requests end)
            and ?5 > requests
            and ?6 > (select coalesce(sum(tokens), 0) from ai_usage where user_key = ?1 and day >= ?8)
            and ?7 > (select coalesce(sum(tokens), 0) from ai_usage where day >= ?8)
            and ?10 > (select coalesce(sum(requests), 0) from ai_usage where day = ?2)
          returning requests`).bind(user, day, now, limits.perMinute, limits.perDay, limits.monthlyTokensPerUser, limits.monthlyTokensTotal, month, hold, limits.perDayTotal),
      ])
      if (updated.results.length === 1) return 'ok'
      // Refused: work out which limit, in the same order as the Supabase function.
      const row = await db.prepare('select requests, minute_start, minute_requests from ai_usage where user_key = ?1 and day = ?2').bind(user, day).first<{ requests: number; minute_start: number; minute_requests: number }>()
      if (row && row.minute_start > now - MINUTE && row.minute_requests >= limits.perMinute) return 'minute'
      if (row && row.requests >= limits.perDay) return 'day'
      const mine = await db.prepare('select coalesce(sum(tokens), 0) as t from ai_usage where user_key = ?1 and day >= ?2').bind(user, month).first<{ t: number }>()
      if ((mine?.t ?? 0) >= limits.monthlyTokensPerUser) return 'user_budget'
      return 'total_budget'
    },

    /** Replaces the held tokens with what was actually used (never below zero). */
    async addTokens(user: string, delta: number): Promise<void> {
      await db.prepare(`insert into ai_usage (user_key, day, tokens) values (?1, ?2, max(?3, 0))
        on conflict (user_key, day) do update set tokens = max(tokens + ?3, 0)`).bind(user, utcDay(clock()), delta).run()
    },

    async beginRequest(user: string, request: string): Promise<'new' | 'cancelled' | 'duplicate'> {
      const now = clock()
      const [, inserted] = await db.batch([
        db.prepare('delete from ai_requests where user_key = ?1 and created_at < ?2').bind(user, now - HOUR),
        db.prepare('insert or ignore into ai_requests (user_key, request_id, created_at) values (?1, ?2, ?3) returning request_id').bind(user, request, now),
      ])
      if (inserted.results.length === 1) return 'new'
      const row = await db.prepare('select cancelled_at from ai_requests where user_key = ?1 and request_id = ?2').bind(user, request).first<{ cancelled_at: number | null }>()
      return row?.cancelled_at != null ? 'cancelled' : 'duplicate'
    },

    async isCancelled(user: string, request: string): Promise<boolean> {
      const row = await db.prepare('select cancelled_at from ai_requests where user_key = ?1 and request_id = ?2').bind(user, request).first<{ cancelled_at: number | null }>()
      return row?.cancelled_at != null
    },

    /** Marks a request cancelled, even before it starts. Idempotent; at most 120 new ids a minute per user. */
    async cancel(user: string, request: string): Promise<void> {
      const now = clock()
      const updated = await db.prepare('update ai_requests set cancelled_at = coalesce(cancelled_at, ?3) where user_key = ?1 and request_id = ?2 returning request_id').bind(user, request, now).all()
      if (updated.results.length) return
      const recent = await db.prepare('select count(*) as n from ai_requests where user_key = ?1 and created_at > ?2').bind(user, now - MINUTE).first<{ n: number }>()
      if ((recent?.n ?? 0) >= 120) return
      await db.prepare('insert or ignore into ai_requests (user_key, request_id, created_at, cancelled_at) values (?1, ?2, ?3, ?3)').bind(user, request, now).run()
    },

    /** The emergency switch. No row means never switched off. */
    async paused(): Promise<boolean> {
      const row = await db.prepare('select enabled from ai_settings where id = 1').first<{ enabled: number }>()
      return row ? row.enabled === 0 : false
    },

    /** Owner switch: off stops every AI request at once; the app answers offline meanwhile. */
    async setEnabled(enabled: boolean, reason: string | null): Promise<void> {
      await db.prepare(`insert into ai_settings (id, enabled, reason, updated_at) values (1, ?1, ?2, ?3)
        on conflict (id) do update set enabled = ?1, reason = ?2, updated_at = ?3`).bind(enabled ? 1 : 0, reason, clock()).run()
    },

    /** Requests used today (UTC) by this person and by everyone. */
    async usageToday(user: string): Promise<{ mine: number; everyone: number }> {
      const day = utcDay(clock())
      const row = await db.prepare(`select
          coalesce((select requests from ai_usage where user_key = ?1 and day = ?2), 0) as mine,
          coalesce((select sum(requests) from ai_usage where day = ?2), 0) as everyone`).bind(user, day).first<{ mine: number; everyone: number }>()
      return { mine: row?.mine ?? 0, everyone: row?.everyone ?? 0 }
    },

    /**
     * Deletes what the server holds about one person: consent records, request ids and usage counters from earlier
     * months. This month's counters stay until the month ends (then cleanup removes them), so deleting can't be
     * used to reset a limit. None of it holds a question, an answer, fitness data or the email itself.
     */
    async deleteUser(user: string): Promise<void> {
      const month = monthStart(clock())
      await db.batch([
        db.prepare('delete from ai_consent where user_key = ?1').bind(user),
        db.prepare('delete from ai_requests where user_key = ?1').bind(user),
        db.prepare('delete from ai_usage where user_key = ?1 and day < ?2').bind(user, month),
      ])
    },

    /** Removes request ids older than a day and usage counters older than about two months, for everyone. */
    async cleanup(): Promise<void> {
      const now = clock()
      await db.batch([
        db.prepare('delete from ai_requests where created_at < ?1').bind(now - 24 * HOUR),
        db.prepare('delete from ai_usage where day < ?1').bind(utcDay(now - 62 * 24 * HOUR)),
      ])
    },
  }
}
export type Store = ReturnType<typeof d1Store>
