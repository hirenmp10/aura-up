import { initial, type Data } from '../store/useStore'
import { supabase } from './supabase'

/** Everything the app holds for the current owner, in one readable file. */
export function exportAll(d: Data, email?: string) {
  const data = Object.fromEntries((Object.keys(initial) as (keyof Data)[]).map((k) => [k, d[k]]))
  return JSON.stringify({ app: 'FitnessApp', exportedAt: new Date().toISOString(), ...(email && { account: email }), data }, null, 2)
}

export const HISTORY = {
  workouts: 'Workouts',
  food: 'Food log',
  water: 'Water log',
  weights: 'Weigh-ins',
  measurements: 'Body measurements',
  checkIns: 'Daily check-ins',
  coach: 'Coach conversations and reports',
} as const

export type HistoryKind = keyof typeof HISTORY

/**
 * Removes the chosen history, optionally only records dated before `before`.
 * Sync then removes the same records from the account.
 */
export function deleteHistory(d: Data, kinds: HistoryKind[], before?: string): Partial<Data> {
  const keep = (date: string) => !!before && date >= before
  const patch: Partial<Data> = {}
  if (kinds.includes('workouts')) patch.workouts = d.workouts.filter((x) => keep(x.date))
  if (kinds.includes('food')) patch.food = d.food.filter((x) => keep(x.date))
  if (kinds.includes('water')) patch.water = d.water.filter((x) => keep(x.date))
  if (kinds.includes('weights')) patch.weights = d.weights.filter((x) => keep(x.date))
  if (kinds.includes('checkIns')) {
    patch.checkIns = d.checkIns.filter((x) => keep(x.date))
    patch.soreness = d.soreness.filter((x) => keep(x.date))
  }
  if (kinds.includes('measurements')) patch.measurements = d.measurements.filter((x) => keep(x.date))
  // Upcoming dates are a plan rather than history, but finished ones go with the workouts.
  if (kinds.includes('workouts')) patch.scheduled = d.scheduled.filter((x) => keep(x.date))
  if (kinds.includes('coach')) {
    patch.coach = {
      ...d.coach,
      conversations: d.coach.conversations.filter((x) => keep(x.startedOn)),
      history: d.coach.history.filter((x) => keep(x.date)),
      reports: d.coach.reports.filter((x) => keep(x.weekStart)),
    }
  }
  return patch
}

const DELETE_ERRORS: Record<string, string> = {
  wrong_password: 'That password is not correct.',
  unauthorised: 'Your session expired. Log in again.',
}

/** Asks the server to delete the signed-in account. Throws with a readable message. */
export async function requestAccountDeletion(password: string, client = supabase) {
  if (!client) throw new Error('Accounts aren’t set up.')
  const { data, error } = await client.functions.invoke('account', { body: { confirm: 'DELETE', password } })
  if (!error && data?.deleted) return
  const code = await (error as { context?: Response } | null)?.context?.json?.().then((b: { error?: string }) => b.error, () => undefined)
  throw new Error(DELETE_ERRORS[code ?? ''] ?? 'Your account was not deleted. Check your connection and try again.')
}
