/**
 * Supabase Edge Function entry point (Deno) for account deletion. Not deployed.
 * The service-role key stays on the server.
 */
// deno-lint-ignore-file
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { handleAccount, type AccountDeps } from '../_shared/account.ts'

declare const Deno: { env: { toObject(): Record<string, string> }; serve(h: (r: Request) => Promise<Response>): void }

const env = Deno.env.toObject()
const options = { auth: { persistSession: false, autoRefreshToken: false } }
const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, options)

const deps: AccountDeps = {
  allowedOrigin: env.ALLOWED_ORIGIN ?? 'http://localhost:5173',
  async authenticate(token) {
    const { data, error } = await admin.auth.getUser(token)
    return error || !data.user?.email ? null : { id: data.user.id, email: data.user.email }
  },
  async verifyPassword(email, password) {
    // A separate client, so the check never changes the admin client's session.
    const { error } = await createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, options).auth.signInWithPassword({ email, password })
    return !error
  },
  async deleteUser(id) {
    const { error } = await admin.auth.admin.deleteUser(id)
    if (error) throw error
  },
}

Deno.serve((request) => handleAccount(request, deps))
