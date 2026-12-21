import type { User } from '@supabase/supabase-js'
import { create } from 'zustand'
import { openOwner, dataKey } from '../services/owner'
import { requestAccountDeletion } from '../services/privacy'
import { storage } from '../services/storage'
import { supabase } from '../services/supabase'
import { clearBase, startSync, stopSync, syncNow } from '../services/sync/controller'
import { useStore } from '../store/useStore'
import { clearErrors } from '../services/errorReport'
import { forgetPhotos } from '../services/photos'

const GUEST_KEY = 'fitnessapp:guest-mode'

interface AuthState {
  status: 'loading' | 'signedOut' | 'signedIn'
  user: User | null
  /** whether the signed-in account's data is ready to show */
  account: 'loading' | 'ready' | 'error'
  guest: boolean
}

export const useAuth = create<AuthState>(() => ({
  status: supabase ? 'loading' : 'signedOut',
  user: null,
  account: 'loading',
  guest: !supabase || storage.getItem(GUEST_KEY) === '1',
}))

export function continueAsGuest() {
  storage.setItem(GUEST_KEY, '1')
  useAuth.setState({ guest: true })
}

export async function loadAccount() {
  useAuth.setState({ account: 'loading' })
  // A cached copy lets the app open offline; sync then runs in the background.
  if (useStore.getState().profile) {
    useAuth.setState({ account: 'ready' })
    void syncNow()
    return
  }
  // No cache: we must hear from the server first, or onboarding could overwrite a real account.
  const ok = await syncNow()
  useAuth.setState({ account: ok ? 'ready' : 'error' })
}

function applyUser(user: User | null) {
  const previous = useAuth.getState().user
  if (user && previous?.id === user.id) {
    useAuth.setState({ user })
    return
  }
  stopSync()
  if (user) {
    openOwner(user.id)
    useAuth.setState({ status: 'signedIn', user, account: 'loading' })
    startSync(user.id)
    void loadAccount()
  } else {
    openOwner(null)
    // A first-time visitor's saved choice still applies; after logout we show the login screen.
    useAuth.setState({ status: 'signedOut', user: null, ...(previous && { guest: false }) })
    if (previous) storage.removeItem(GUEST_KEY)
  }
}

let started = false
export function initAuth() {
  if (!supabase || started) return
  started = true
  supabase.auth.getSession().then(({ data }) => applyUser(data.session?.user ?? null), () => applyUser(null))
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'INITIAL_SESSION') return
    // Defer: calling Supabase from inside this callback can deadlock.
    setTimeout(() => applyUser(session?.user ?? null), 0)
  })
}

/**
 * Logs out. The account's cached data (including unsynced changes) is kept on this
 * device unless the caller asks to remove it.
 */
export async function logout(removeLocalCopy = false, scope: 'local' | 'global' = 'local') {
  const id = useAuth.getState().user?.id
  const { error } = await supabase!.auth.signOut({ scope })
  if (error) throw error
  applyUser(null)
  if (id && removeLocalCopy) {
    removeLocal(id)
    await forgetPhotos(dataKey(id))
  }
}

function removeLocal(id: string) {
  storage.removeItem(dataKey(id))
  storage.removeItem(`${dataKey(id)}:unreadable`)
  clearBase(id)
  clearErrors()
}

/** Ends every session except this one. */
export async function logoutOtherDevices() {
  const { error } = await supabase!.auth.signOut({ scope: 'others' })
  if (error) throw error
}

/** Throws away this device's copy and downloads the account again. Only safe once everything has synced. */
export async function reloadFromServer() {
  const id = useAuth.getState().user?.id
  if (!id) return
  if (!(await syncNow())) throw new Error('Connect to the internet first, so nothing is lost.')
  removeLocal(id)
  openOwner(id)
  await loadAccount()
}

/** The server checks the password and deletes the account; then this device forgets it. */
export async function deleteAccount(password: string) {
  const id = useAuth.getState().user?.id
  if (!id) return
  await requestAccountDeletion(password)
  // The user no longer exists, so a failed sign-out call is expected and harmless.
  await supabase!.auth.signOut({ scope: 'local' }).catch(() => {})
  applyUser(null)
  removeLocal(id)
  await forgetPhotos(dataKey(id))
}
