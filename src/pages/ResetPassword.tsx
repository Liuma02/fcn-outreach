import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, ErrorBox, Field, Input, Notice } from '../components/ui'
import { supabase } from '../lib/supabase'

/** Landing page for the password-recovery email link. */
export default function ResetPassword() {
  const nav = useNavigate()
  const [ready, setReady] = useState(false)
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || session) setReady(true)
    })
    supabase.auth.getSession().then(({ data: d }) => { if (d.session) setReady(true) })
    return () => data.subscription.unsubscribe()
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (pw.length < 10) return setError('Use at least 10 characters.')
    if (pw !== pw2) return setError('The passwords do not match.')
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (error) return setError(error.message)
    nav('/dashboard', { replace: true })
  }

  return (
    <div className="min-h-screen app-bg grid place-items-center px-4">
      <Card strong className="w-full max-w-md p-6">
        <h1 className="font-semibold text-lg mb-4">Choose a new password</h1>
        {!ready ? (
          <Notice>Open this page from the link in your password-reset email. Links expire after one hour.</Notice>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <Field label="New password" hint="At least 10 characters">
              <Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required />
            </Field>
            <Field label="Confirm password">
              <Input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required />
            </Field>
            <ErrorBox error={error} />
            <Button type="submit" variant="primary" loading={busy} className="w-full">Save password</Button>
          </form>
        )}
      </Card>
    </div>
  )
}
