// payment-webhook — the ONLY place a payment can be marked successful.
// The provider calls this server-to-server; the signature is verified with
// the provider's secret before anything changes. A successful payment moves
// the donation to "under_review" and notifies the Treasurer, who then verifies
// it into the ledger (fin_verify_donation) — keeping a human check on money.
import { json, serviceClient } from '../_shared/common.ts'
import { getAdapter } from '../_shared/payments.ts'

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const adapter = getAdapter()
  if (!adapter) return json({ error: 'Payments not configured' }, 501)

  const raw = await req.text()
  const event = await adapter.verifyWebhook(req.headers, raw)
  if (!event) return json({ error: 'Invalid signature' }, 401)

  const db = serviceClient()
  const { data: p } = await db.from('payments').select('id, donation_id, amount, status').eq('provider', adapter.name).eq('provider_reference', event.providerReference).maybeSingle()
  if (!p) return json({ error: 'Unknown payment' }, 404)
  if (p.status === 'succeeded') return json({ ok: true, duplicate: true })            // idempotent
  if (event.status === 'succeeded' && Math.abs(Number(event.amount) - Number(p.amount)) > 0.009) {
    await db.from('payments').update({ status: 'failed', raw_last_event: { ...event, note: 'amount mismatch' } }).eq('id', p.id)
    return json({ error: 'Amount mismatch' }, 400)
  }
  await db.from('payments').update({ status: event.status, raw_last_event: event, confirmed_at: event.status === 'succeeded' ? new Date().toISOString() : null }).eq('id', p.id)
  if (event.status === 'succeeded') {
    await db.from('donations').update({ status: 'under_review', payment_method: 'online_gateway', review_note: `Gateway confirmed ${event.providerReference}` }).eq('id', p.donation_id)
    await db.from('notifications').insert({ target_role: 'treasurer', title: 'Online payment confirmed by gateway', body: `Reference ${event.providerReference} — please verify into the ledger`, link: `/donations/${p.donation_id}` })
  }
  return json({ ok: true })
})
