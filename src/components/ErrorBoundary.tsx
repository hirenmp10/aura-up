import { Component, type ErrorInfo, type ReactNode } from 'react'
import { api, CLOUDFLARE } from '../services/cloudflareGateway'
import { formatReport, isStaleBuild, recordError, type ErrorReport } from '../services/errorReport'

interface State { report: ErrorReport | null; stale: boolean; copied: boolean; signedOut?: boolean }

/** Catches a screen that fails to draw, keeps a scrubbed report on this device and offers a way back. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { report: null, stale: false, copied: false }

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { report: recordError(error), stale: isStaleBuild(error) }
  }

  componentDidCatch(_error: unknown, _info: ErrorInfo) {
    // Recorded in getDerivedStateFromError; nothing leaves the device. On the friends-only site Cloudflare Access also
    // guards the app's script files, so a screen that can't load after a sign-in expired looks like an update: ask.
    if (this.state.stale && CLOUDFLARE) {
      void api('/api/me').then((r) => { if (!r.ok && r.problem === 'signed_out') this.setState({ signedOut: true }) }, () => {})
    }
  }

  private copy = async () => {
    if (!this.state.report) return
    try { await navigator.clipboard.writeText(formatReport(this.state.report)); this.setState({ copied: true }) } catch { /* the text is visible to copy by hand */ }
  }

  render() {
    const { report, stale, copied, signedOut } = this.state
    if (!report) return this.props.children
    if (signedOut) return (
      <main role="alert" className="mx-auto grid min-h-dvh max-w-md content-center gap-4 p-6 text-center">
        <h1 className="display text-3xl">Sign in again</h1>
        <p className="text-fog">Your sign-in has expired. Your data on this device is safe. Sign in again with a one-time code sent to your email.</p>
        <button type="button" className="min-h-12 rounded-2xl bg-lime px-5 font-bold text-ink" onClick={() => location.reload()}>Sign in again</button>
      </main>
    )
    return (
      <main role="alert" className="mx-auto grid min-h-dvh max-w-md content-center gap-4 p-6 text-center">
        <h1 className="display text-3xl">{stale ? 'Aura-Up was updated' : 'Something went wrong'}</h1>
        <p className="text-fog">
          {stale ? 'Reload to get the new version. Your saved data is not affected.' : 'This screen could not be shown. Your saved data is not affected. Reloading usually fixes it.'}
        </p>
        <button type="button" className="min-h-12 rounded-2xl bg-lime px-5 font-bold text-ink" onClick={() => location.reload()}>Reload</button>
        <button type="button" className="min-h-11 rounded-2xl border border-line px-5 font-bold" onClick={() => location.assign('/')}>Go to Home</button>
        {!stale && (
          <details className="text-left text-sm text-fog">
            <summary className="cursor-pointer font-bold">Error details (no personal information)</summary>
            <pre className="mt-2 whitespace-pre-wrap break-words rounded-xl border border-line p-3 text-xs">{formatReport(report)}</pre>
            <button type="button" className="mt-2 font-bold text-lime underline" onClick={this.copy}>{copied ? 'Copied' : 'Copy details'}</button>
            <p className="mt-1 text-xs">Nothing is sent automatically. You can share these details with whoever invited you.</p>
          </details>
        )}
      </main>
    )
  }
}
