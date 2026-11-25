import { ArrowLeft, Search } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, Card, ErrorBox, Field, Input, Notice, StatusBadge } from '../../components/ui'
import { supabase } from '../../lib/supabase'

const MESSAGES: Record<string, string> = {
  pending: 'Received and waiting to be reviewed by the Outreach Committee.',
  under_review: 'Being reviewed by the Outreach Committee.',
  approved: 'Verified and gratefully recorded. Thank you!',
  rejected: 'This submission could not be confirmed. Please contact the church office.',
}

/**
 * Donor-facing status check. The status shown comes from the database only —
 * returning from a payment page never marks anything as paid.
 */
export default function DonationStatus() {
  const [sp] = useSearchParams()
  const [ref, setRef] = useState(sp.get('ref') ?? '')
  const [contact, setContact] = useState('')
  const [status, setStatus] = useState<string | null | undefined>(undefined)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true)
    const { data, error } = await supabase.rpc('public_submission_status', { p_reference: ref, p_contact: contact })
    setBusy(false)
    if (error) return setErr(error.message)
    setStatus((data as string | null) ?? null)
  }

  return (
    <div className="min-h-screen app-bg grid place-items-center px-4 py-10">
      <div className="w-full max-w-md space-y-4">
        <Link to="/donate" className="inline-flex items-center gap-1 text-sm text-navy-500 hover:underline"><ArrowLeft className="size-4" />Donate</Link>
        <Card strong className="p-6 space-y-4">
          <h1 className="text-lg font-semibold">Check your submission</h1>
          {sp.get('ref') && <Notice>If you have just paid online, your payment is confirmed only after the payment provider notifies us. This can take a few minutes.</Notice>}
          <form onSubmit={submit} className="space-y-3">
            <Field label="Reference number"><Input required value={ref} onChange={(e) => setRef(e.target.value)} placeholder="FCN-DON-2026-000123" className="font-mono" /></Field>
            <Field label="Email or phone you used"><Input required value={contact} onChange={(e) => setContact(e.target.value)} /></Field>
            <ErrorBox error={err} />
            <Button type="submit" variant="primary" icon={<Search className="size-4" />} loading={busy} className="w-full">Check status</Button>
          </form>
          {status === null && <Notice tone="warn">No submission matches that reference and contact detail.</Notice>}
          {status && <div className="text-center space-y-2"><StatusBadge status={status} className="text-sm px-3 py-1" /><p className="text-sm">{MESSAGES[status]}</p></div>}
        </Card>
      </div>
    </div>
  )
}
