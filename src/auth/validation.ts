export const validateEmail = (v: string) =>
  !v.trim() ? 'Enter your email address.' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? 'That email address doesn’t look right.' : ''

export const validateNewPassword = (v: string) =>
  v.length < 8 ? 'Use at least 8 characters.' : !/[a-z]/i.test(v) || !/\d/.test(v) ? 'Include at least one letter and one number.' : ''

export const validateConfirm = (password: string, confirm: string) =>
  !confirm ? 'Confirm your password.' : password !== confirm ? 'Passwords don’t match.' : ''

/** Maps Supabase auth errors to plain language. */
export function friendlyError(err: unknown): string {
  const e = err as { message?: string; code?: string; status?: number; name?: string }
  const text = `${e?.code ?? ''} ${e?.message ?? ''}`.toLowerCase()
  if (e?.name === 'AuthRetryableFetchError' || text.includes('fetch') || text.includes('network')) return 'Can’t reach the server. Check your connection and try again.'
  if (text.includes('invalid login') || text.includes('invalid_credentials')) return 'Email or password is incorrect.'
  if (text.includes('not confirmed') || text.includes('email_not_confirmed')) return 'Please verify your email before logging in.'
  if (text.includes('already registered') || text.includes('user_already_exists')) return 'An account with this email already exists. Try logging in.'
  if (e?.status === 429 || text.includes('rate limit')) return 'Too many attempts. Wait a minute and try again.'
  if (text.includes('same_password') || text.includes('should be different')) return 'Choose a password you haven’t used before.'
  if (text.includes('weak_password') || text.includes('password should')) return 'That password is too weak. Try a longer one.'
  // The hosted app's friends-only sign-up hook (migration 14).
  if (text.includes('invite-only')) return 'Aura-Up is invite-only. Ask the person who shared it with you to add your email.'
  if (text.includes('expired') || text.includes('invalid flow') || text.includes('code verifier')) return 'That link has expired or was opened in a different browser. Request a new one.'
  return 'Something went wrong. Please try again.'
}
