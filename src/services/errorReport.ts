// Error reports that carry no personal information. Nothing is sent anywhere: the last few reports stay on this
// device, and the person chooses whether to copy one and pass it to whoever runs the app.
// A report holds the error type, a scrubbed message, the screen (with ids removed), the build and the time.

const KEY = 'aura-up:error-reports'
const LIMIT = 10

export interface ErrorReport {
  name: string
  message: string
  screen: string
  build: string
  at: string
}

const PATTERNS: [RegExp, string][] = [
  [/\b[\w.+-]+@[\w-]+(\.[\w-]+)+\b/g, '[email]'],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]'],
  [/\b(sk|pk|gsk|sb)[-_][\w-]{8,}/gi, '[key]'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]'],
  [/\bhttps?:\/\/[^\s"'<>]+/gi, '[url]'],
  [/\b\d{4,}\b/g, '[n]'],
]

/** Removes anything that could identify a person or unlock an account; keeps the shape of the message. */
export function scrub(text: string): string {
  let out = text
  for (const [pattern, mark] of PATTERNS) out = out.replace(pattern, mark)
  return out.replace(/\s+/g, ' ').trim().slice(0, 200)
}

/** The screen without query, hash or ids: /plan/3f2…/day → /plan/:id/day. */
export function screenOf(pathname: string): string {
  return pathname.split(/[?#]/)[0].split('/').map((part) => (/\d|^[0-9a-f-]{16,}$/i.test(part) ? ':id' : part)).join('/') || '/'
}

/** The release this page came from: the hashed name of the entry script, or 'dev'. */
export function buildId(): string {
  if (typeof document === 'undefined') return 'dev'
  const src = document.querySelector('script[type=module][src]')?.getAttribute('src') ?? ''
  return src.match(/index-([\w-]+)\.js/)?.[1] ?? 'dev'
}

export function describeError(error: unknown, pathname: string, build = buildId()): ErrorReport {
  const e = error instanceof Error ? error : new Error(typeof error === 'string' ? error : 'Unknown error')
  return { name: scrub(e.name || 'Error').slice(0, 40), message: scrub(e.message || ''), screen: screenOf(pathname), build, at: new Date().toISOString().slice(0, 16) + 'Z' }
}

export function recordError(error: unknown, pathname = location.pathname): ErrorReport {
  const report = describeError(error, pathname)
  try {
    const list = readErrors()
    const last = list[0]
    if (last && last.name === report.name && last.message === report.message && last.screen === report.screen && last.at === report.at) return report
    localStorage.setItem(KEY, JSON.stringify([report, ...list].slice(0, LIMIT)))
  } catch { /* storage full or blocked: the report is still shown on screen */ }
  return report
}

export function readErrors(): ErrorReport[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list.slice(0, LIMIT) : []
  } catch { return [] }
}

export function clearErrors() {
  try { localStorage.removeItem(KEY) } catch { /* nothing to clear */ }
}

/** Plain text for the person to copy; the same fields, nothing more. */
export function formatReport(r: ErrorReport): string {
  return `Aura-Up error · ${r.at} · build ${r.build}\nScreen: ${r.screen}\n${r.name}: ${r.message}`
}

/** A chunk that no longer exists after a new release: reloading fetches the new one. */
export function isStaleBuild(error: unknown): boolean {
  const m = error instanceof Error ? error.message : String(error)
  return /dynamically imported module|Importing a module script failed|Loading chunk|error loading dynamically/i.test(m)
}

/** Records errors that never reach a React boundary (event handlers, promises). */
export function watchGlobalErrors() {
  addEventListener('error', (event) => { if (event.error) recordError(event.error) })
  addEventListener('unhandledrejection', (event) => recordError(event.reason))
}
