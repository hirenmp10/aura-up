import { motion } from 'framer-motion'
import { Eye, EyeOff, LoaderCircle, MailCheck } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Logo } from '../components/Layout'
import { Button, Field, Photo, cx, inputClass } from '../components/ui'
import { IMAGES } from '../data/images'
import { supabase } from '../services/supabase'
import { continueAsGuest, useAuth } from './useAuth'
import { friendlyError, validateConfirm, validateEmail, validateNewPassword } from './validation'

const redirect = (path: string) => `${window.location.origin}${path}`
const linkClass = 'font-bold text-lime underline underline-offset-4'

/** Public build setting (not a secret): the hosted build sets it when the friends-only sign-up hook is on. */
const INVITE_ONLY = import.meta.env.VITE_INVITE_ONLY === 'true'

function Shell({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  const navigate = useNavigate()
  const signedIn = useAuth((s) => s.status === 'signedIn')
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="relative hidden lg:block">
        <Photo src={IMAGES.hero} alt="" className="absolute inset-0" />
        <div className="absolute inset-0 bg-ink/50" />
        <p className="display absolute bottom-10 left-10 text-7xl italic">Show up.<br /><span className="text-lime">Level up.</span></p>
      </div>
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="mx-auto flex w-full max-w-md flex-col justify-center p-6">
        <Logo />
        <h1 className="display mt-8 text-5xl">{title}</h1>
        {sub && <p className="mt-2 text-fog">{sub}</p>}
        <div className="mt-6">{children}</div>
        {!signedIn && (
          <Button variant="ghost" className="mt-6 w-full" onClick={() => { continueAsGuest(); navigate('/', { replace: true }) }}>
            Continue as guest
          </Button>
        )}
      </motion.div>
    </div>
  )
}

function TextField({ label, error, ...props }: { label: string; error?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <Field label={label}><input {...props} aria-invalid={!!error} className={cx(inputClass, error && '!border-ember')} /></Field>
      {error && <p role="alert" className="mt-1 text-sm text-ember">{error}</p>}
    </div>
  )
}

function PasswordField({ label, value, onChange, error, autoComplete }: { label: string; value: string; onChange: (v: string) => void; error?: string; autoComplete: string }) {
  const [show, setShow] = useState(false)
  return (
    <div>
      <label className="block">
        <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-fog">{label}</span>
        <span className="relative block">
          <input type={show ? 'text' : 'password'} value={value} autoComplete={autoComplete} aria-label={label} aria-invalid={!!error}
            onChange={(e) => onChange(e.target.value)} className={cx(inputClass, '!pr-12', error && '!border-ember')} />
          <button type="button" aria-label={`${show ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-pressed={show} onClick={() => setShow(!show)} className="absolute inset-y-0 right-0 grid w-12 place-items-center text-fog">
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </span>
      </label>
      {error && <p role="alert" className="mt-1 text-sm text-ember">{error}</p>}
    </div>
  )
}

function Submit({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <Button type="submit" className="w-full !min-h-13" disabled={busy} aria-busy={busy}>
      {busy && <LoaderCircle size={17} className="animate-spin" />}{children}
    </Button>
  )
}

function Alert({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-2xl border border-ember/40 bg-ember/10 p-3 text-sm">{children}</p>
}

/** Wraps an async auth call with loading and friendly error state. */
function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (fn: () => Promise<{ error: unknown }>) => {
    setBusy(true)
    setError('')
    try {
      const result = await fn()
      if (result.error) setError(friendlyError(result.error))
      return !result.error
    } catch (e) {
      setError(friendlyError(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [tried, setTried] = useState(false)
  const { busy, error, run } = useAction()
  const emailError = tried ? validateEmail(email) : ''
  const passwordError = tried && !password ? 'Enter your password.' : ''
  // Errors from email links arrive in the URL
  const linkError = new URLSearchParams(window.location.hash.slice(1) || window.location.search).get('error_description')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    if (validateEmail(email) || !password) return
    void run(() => supabase!.auth.signInWithPassword({ email: email.trim(), password }))
  }

  return (
    <Shell title="Welcome back" sub="Log in to sync your training across devices.">
      <form noValidate onSubmit={submit} className="space-y-4">
        {linkError && !error && <Alert>That email link didn’t work. It may have expired.</Alert>}
        {error && <Alert>{error}{error.includes('verify') && <> <Link className={linkClass} to="/auth/verify" state={{ email }}>Resend email</Link></>}</Alert>}
        <TextField label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={emailError} />
        <PasswordField label="Password" autoComplete="current-password" value={password} onChange={setPassword} error={passwordError} />
        <p className="text-right text-sm"><Link className={linkClass} to="/auth/forgot">Forgot password?</Link></p>
        <Submit busy={busy}>Log in</Submit>
      </form>
      <p className="mt-4 text-center text-sm text-fog">New here? <Link className={linkClass} to="/auth/signup">Create an account</Link></p>
    </Shell>
  )
}

function SignUp() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [tried, setTried] = useState(false)
  const { busy, error, run } = useAction()
  const navigate = useNavigate()
  const errors = { email: validateEmail(email), password: validateNewPassword(password), confirm: validateConfirm(password, confirm) }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    if (Object.values(errors).some(Boolean)) return
    let needsVerification = false
    const ok = await run(async () => {
      const res = await supabase!.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: redirect('/') } })
      needsVerification = !res.data.session
      return res
    })
    if (ok && needsVerification) navigate('/auth/verify', { state: { email: email.trim() } })
  }

  return (
    <Shell title="Create account" sub="Back up your progress and use it anywhere.">
      <form noValidate onSubmit={submit} className="space-y-4">
        {INVITE_ONLY && <p className="rounded-xl bg-raised px-3 py-2 text-sm text-fog">Aura-Up is invite-only. Sign up with the email address the person who shared it added for you.</p>}
        {error && <Alert>{error}</Alert>}
        <TextField label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={tried ? errors.email : ''} />
        <PasswordField label="Password" autoComplete="new-password" value={password} onChange={setPassword} error={tried ? errors.password : ''} />
        <PasswordField label="Confirm password" autoComplete="new-password" value={confirm} onChange={setConfirm} error={tried ? errors.confirm : ''} />
        <Submit busy={busy}>Sign up</Submit>
      </form>
      <p className="mt-4 text-center text-sm text-fog">Have an account? <Link className={linkClass} to="/auth/login">Log in</Link></p>
    </Shell>
  )
}

function Verify() {
  const initialEmail = (useLocation().state as { email?: string } | null)?.email ?? ''
  const [email, setEmail] = useState(initialEmail)
  const [sent, setSent] = useState(false)
  const { busy, error, run } = useAction()
  return (
    <Shell title="Check your email" sub="Open the verification link we sent, in this browser, to activate your account.">
      <MailCheck size={44} className="mb-4 text-lime" />
      <form noValidate className="space-y-4" onSubmit={async (e) => {
        e.preventDefault()
        if (validateEmail(email)) return
        setSent(await run(() => supabase!.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: redirect('/') } })))
      }}>
        {error && <Alert>{error}</Alert>}
        {sent && <p role="status" className="text-sm text-lime">If that account needs verifying, a new email is on its way.</p>}
        <TextField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Submit busy={busy}>Resend email</Submit>
      </form>
      <p className="mt-4 text-center text-sm"><Link className={linkClass} to="/auth/login">Back to log in</Link></p>
    </Shell>
  )
}

function Forgot() {
  const [email, setEmail] = useState('')
  const [tried, setTried] = useState(false)
  const [sent, setSent] = useState(false)
  const { busy, error, run } = useAction()
  return (
    <Shell title="Forgot password" sub="We’ll email you a link to set a new one.">
      <form noValidate className="space-y-4" onSubmit={async (e) => {
        e.preventDefault()
        setTried(true)
        if (validateEmail(email)) return
        setSent(await run(() => supabase!.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirect('/auth/reset') })))
      }}>
        {error && <Alert>{error}</Alert>}
        {sent && <p role="status" className="text-sm text-lime">If an account exists for that email, a reset link has been sent.</p>}
        <TextField label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={tried ? validateEmail(email) : ''} />
        <Submit busy={busy}>Send reset link</Submit>
      </form>
      <p className="mt-4 text-center text-sm"><Link className={linkClass} to="/auth/login">Back to log in</Link></p>
    </Shell>
  )
}

function Reset() {
  const signedIn = useAuth((s) => s.status === 'signedIn')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [tried, setTried] = useState(false)
  const [done, setDone] = useState(false)
  const { busy, error, run } = useAction()
  const errors = { password: validateNewPassword(password), confirm: validateConfirm(password, confirm) }

  if (!signedIn) {
    return (
      <Shell title="Link expired" sub="This reset link is invalid, expired, or was opened in a different browser.">
        <Link className={linkClass} to="/auth/forgot">Request a new link</Link>
      </Shell>
    )
  }
  return (
    <Shell title="New password">
      {done ? (
        <><p role="status" className="mb-4 text-lime">Your password has been updated.</p><Link className={linkClass} to="/">Continue to the app</Link></>
      ) : (
        <form noValidate className="space-y-4" onSubmit={async (e) => {
          e.preventDefault()
          setTried(true)
          if (errors.password || errors.confirm) return
          setDone(await run(() => supabase!.auth.updateUser({ password })))
        }}>
          {error && <Alert>{error}</Alert>}
          <PasswordField label="New password" autoComplete="new-password" value={password} onChange={setPassword} error={tried ? errors.password : ''} />
          <PasswordField label="Confirm password" autoComplete="new-password" value={confirm} onChange={setConfirm} error={tried ? errors.confirm : ''} />
          <Submit busy={busy}>Update password</Submit>
        </form>
      )}
    </Shell>
  )
}

export default function AuthScreens() {
  const signedIn = useAuth((s) => s.status === 'signedIn')
  if (!supabase) {
    return (
      <Shell title="Accounts unavailable" sub="Cloud accounts aren’t configured for this install. Guest mode works fully and keeps data on this device.">{null}</Shell>
    )
  }
  const away = <Navigate to="/" replace />
  return (
    <Routes>
      <Route path="login" element={signedIn ? away : <Login />} />
      <Route path="signup" element={signedIn ? away : <SignUp />} />
      <Route path="verify" element={signedIn ? away : <Verify />} />
      <Route path="forgot" element={<Forgot />} />
      <Route path="reset" element={<Reset />} />
      <Route path="*" element={<Navigate to="/auth/login" replace />} />
    </Routes>
  )
}
