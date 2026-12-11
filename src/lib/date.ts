const pad = (n: number) => String(n).padStart(2, '0')

/** Local-time YYYY-MM-DD key (never UTC, so "today" matches the user's clock). */
export const toKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const fromKey = (k: string) => {
  const [y, m, d] = k.split('-').map(Number)
  return new Date(y, m - 1, d)
}
export const todayKey = () => toKey(new Date())
export const addDays = (k: string, n: number) => {
  const d = fromKey(k)
  d.setDate(d.getDate() + n)
  return toKey(d)
}
export const lastDays = (n: number) => Array.from({ length: n }, (_, i) => addDays(todayKey(), i - n + 1))
export const fmt = (k: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) =>
  fromKey(k).toLocaleDateString(undefined, opts)
export const dayLabel = (k: string) =>
  k === todayKey() ? 'Today' : k === addDays(todayKey(), -1) ? 'Yesterday' : fmt(k, { weekday: 'short', day: 'numeric', month: 'short' })
export const clock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const rest = `${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
  return h ? `${h}:${rest}` : rest
}
