/**
 * Installing Aura-Up as an app. Chrome and Edge offer an install prompt, which must be caught as soon as
 * the page loads; iPhone and iPad have no prompt, so they get written steps instead.
 */
interface InstallPrompt extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let deferred: InstallPrompt | null = null
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((fn) => fn())

export function watchInstallPrompt(target: Window = window) {
  target.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallPrompt; changed() })
  target.addEventListener('appinstalled', () => { deferred = null; changed() })
}

export const installState = {
  subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } },
  canPrompt: () => !!deferred,
}

/** Shows the browser's own install prompt. Returns whether the person installed it. */
export async function promptInstall() {
  const prompt = deferred
  if (!prompt) return false
  deferred = null
  changed()
  await prompt.prompt()
  return (await prompt.userChoice).outcome === 'accepted'
}

/** Running as an installed app rather than in a browser tab. */
export const isInstalled = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

/** iPhone, iPad (including iPads that report a Mac), where Safari's Share menu is the only way to install. */
export const isAppleMobile = (ua = navigator.userAgent, touch = navigator.maxTouchPoints) =>
  /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1)
