import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/** Rejects secret / service-role keys so one can never be shipped to browsers by mistake. */
export function isPublicKey(key: string) {
  if (key.startsWith('sb_secret_')) return false
  if (key.startsWith('sb_publishable_')) return true
  try {
    const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return payload.role === 'anon'
  } catch {
    return false
  }
}

export function readConfig(url?: string, key?: string) {
  if (!url || !key || url.includes('YOUR_PROJECT') || !/^https?:\/\//.test(url)) return null
  return isPublicKey(key) ? { url, key } : null
}

const config = readConfig(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY)

/** null when unconfigured: the app then runs in guest mode only. */
export const supabase: SupabaseClient | null = config
  ? createClient(config.url, config.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } })
  : null
