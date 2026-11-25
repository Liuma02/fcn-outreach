import { HandHeart, Lock, Mail } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { LoginBackdrop, useLoginRotation, useLoginWallpapers } from '../components/LoginBackdrop'
import { Button, Card, cx, ErrorBox, Field, Input, Notice } from '../components/ui'
import { useSettings } from '../hooks/useSettings'
import { supabase } from '../lib/supabase'

export default function Login() {
  const { session, signIn } = useAuth()
  const { general, logoUrl } = useSettings()
  const nav = useNavigate()
  const loc = useLocation() as { state?: { from?: string } }
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<'login' | 'forgot'>('login')
  const [sent, setSent] = useState(false)
  const signoutReason = sessionStorage.getItem('fcn.signout_reason')
  const slides = useLoginWallpapers()
  const rotation = useLoginRotation()
  const showWallpaper = rotation.enabled && slides.length > 0

  if (session) return <Navigate to={loc.state?.from ?? '/dashboard'} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    sessionStorage.removeItem('fcn.signout_reason')
    try {
      if (mode === 'login') {
        await signIn(email.trim(), password)
        nav(loc.state?.from ?? '/dashboard', { replace: true })
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` })
        if (error) throw error
        setSent(true)
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen app-bg grid place-items-center px-4 py-10 relative isolate">
      {showWallpaper && <LoginBackdrop slides={slides} intervalSeconds={rotation.intervalSeconds} />}
      <div className="w-full max-w-md relative z-10">
        <div className={cx('text-center mb-6', showWallpaper && 'glass rounded-3xl px-5 py-5')}>
          {logoUrl
            ? <img src={logoUrl} alt="" className="size-16 rounded-full mx-auto object-cover shadow" />
            : <div className="size-16 rounded-full mx-auto bg-navy-800 text-gold-400 grid place-items-center font-bold">FCN</div>}
          <h1 className="text-2xl font-semibold mt-4 tracking-tight">{general.church_name}</h1>
          <p className="text-sm text-navy-500 dark:text-navy-300">{general.repository_name}</p>
        </div>
        <Card strong className="p-6">
          <h2 className="font-semibold mb-4">{mode === 'login' ? 'Committee sign in' : 'Reset your password'}</h2>
          {signoutReason && mode === 'login' && <div className="mb-3"><Notice>{signoutReason}</Notice></div>}
          {sent ? (
            <Notice>If an account exists for {email}, a password reset link has been sent.</Notice>
          ) : (
            <form onSubmit={submit} className="space-y-3">
              <Field label="Email">
                <div className="relative">
                  <Mail className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-navy-400" />
                  <Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className="pl-9" />
                </div>
              </Field>
              {mode === 'login' && (
                <Field label="Password">
                  <div className="relative">
                    <Lock className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-navy-400" />
                    <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="pl-9" />
                  </div>
                </Field>
              )}
              <ErrorBox error={error} />
              <Button type="submit" variant="primary" className="w-full" loading={busy}>
                {mode === 'login' ? 'Sign in' : 'Send reset link'}
              </Button>
            </form>
          )}
          <div className="mt-4 text-center text-sm">
            <button className="text-navy-500 dark:text-navy-300 hover:underline" onClick={() => { setMode(mode === 'login' ? 'forgot' : 'login'); setSent(false); setError(null) }}>
              {mode === 'login' ? 'Forgot your password?' : 'Back to sign in'}
            </button>
          </div>
        </Card>
        <Link to="/donate" className="mt-4 glass rounded-2xl px-4 py-3 flex items-center gap-3 text-sm hover:brightness-105">
          <HandHeart className="size-5 text-accent" />
          <span><span className="font-medium">Not a committee member?</span> Make a donation to our outreach work.</span>
        </Link>
      </div>
    </div>
  )
}
