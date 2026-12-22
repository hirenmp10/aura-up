import { api, CLOUDFLARE } from '../services/cloudflareGateway'
import { useStore } from '../store/useStore'
import { migrateVault, vaultName, forgetReports } from './vault'

interface Snapshot {
  account: string
  generation: string
  revision: number
  records: string[]
}
const current = () => useStore.persist.getOptions().name!
export const supported = (owner: string) => CLOUDFLARE && /^fitnessapp:v1:user:cf-[a-f0-9]{64}$/.test(owner)
const pref = (owner: string) => vaultName(owner) + ':sync'
export function enabled(owner: string) {
  try {
    return supported(owner) && !!localStorage.getItem(pref(owner))
  } catch {
    return false
  }
}
const refresh = () => window.dispatchEvent(new Event('report-change'))
export function stopSync(owner: string) {
  localStorage.removeItem(pref(owner))
  refresh()
}
const messages = new Map<string, string>()
export const status = (owner: string) => messages.get(owner) ?? ''
const pending = new Set<string>()
export async function syncReports(owner: string, mode: 'enable' | 'erase' | 'auto' = 'auto') {
  if (!supported(owner) || owner !== current() || pending.has(owner)) return
  const account = owner.slice(-64)
  const key = vaultName(owner)
  const session = localStorage.getItem(pref(owner))
  if (!session && mode === 'auto') return
  const active = () => owner === current() && session === localStorage.getItem(pref(owner))
  const call = async (body: Record<string, unknown>) => {
    if (!active()) throw Error('changed')
    const r = await api<Snapshot>('/api/reports', { body: { ...body, account }, signal: AbortSignal.timeout(15000) })
    if (!r.ok) throw Error(String(r.status))
    if (!active() || r.body.account !== account || !Array.isArray(r.body.records)) throw Error('changed')
    return r.body
  }
  pending.add(owner)
  messages.set(owner, 'Syncing encrypted reports…')
  refresh()
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      let snap = await call({ action: 'read' })
      if (!active()) return
      const { generation, revision } = snap
      if (mode === 'auto' && generation !== session) {
        stopSync(owner)
        messages.set(owner, 'Cloud copies were deleted. Sync paused. Review local copies before enabling again.')
        return
      }
      const raw = localStorage.getItem(key)
      const local = migrateVault(raw)
      const missing = local.filter((item) => !snap.records.includes(item))
      try {
        if (mode === 'erase') {
          await call({ action: 'erase', generation, revision })
          if (active()) {
            stopSync(owner)
            if (raw === localStorage.getItem(key)) forgetReports(owner)
            messages.set(owner, 'Cloud archive erased. Other devices retain local copies.')
          }
          return
        }
        if (missing.length) snap = await call({ action: 'append', generation, revision, records: missing })
      } catch (error) {
        if (String(error) === 'Error: 409' && mode !== 'erase') continue
        throw error
      }
      if (!active()) return
      if (raw !== localStorage.getItem(key)) continue
      localStorage.setItem(key, JSON.stringify({ version: 1, records: snap.records }))
      localStorage.setItem(pref(owner), generation)
      messages.set(owner, 'Encrypted copies synced.')
      return
    }
    throw Error('changed')
  } catch (error) {
    messages.set(
      owner,
      String(error) === 'Error: 413'
        ? 'Cloud archive full. Copies remain on this device.'
        : 'Sync incomplete. Check the connection and sign-in, then retry.',
    )
  } finally {
    pending.delete(owner)
    refresh()
  }
}
export function followReports() {
  if (!CLOUDFLARE) return
  const run = () => {
    if (enabled(current())) void syncReports(current())
  }
  run()
  window.addEventListener('online', run)
  window.addEventListener('focus', run)
  const off = useStore.subscribe(() => {
    if (current() !== owner) {
      owner = current()
      run()
    }
  })
  let owner = current()
  return () => {
    off()
    window.removeEventListener('online', run)
    window.removeEventListener('focus', run)
  }
}
