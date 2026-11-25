// payment-initiate — start an online payment for a pending public financial donation.
// No provider is configured yet. This function refuses to pretend: it returns 501
// until PAYMENT_PROVIDER and its credentials are set and an adapter is implemented
// for the chosen Namibian gateway (see ENVIRONMENT_SETUP.md → Payments).
import { cors, json, serviceClient } from '../_shared/common.ts'
import { getAdapter } from '../_shared/payments.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const adapter = getAdapter()
  if (!adapter) return json({ error: 'Online payments are not configured. Please use bank transfer.' }, 501)

  let body: { reference?: string; return_url?: string }
  try { body = await req.json() } catch { return json({ error: 'Invalid JSON' }, 400) }
  const db = serviceClient()
  const { data: d } = await db.from('donations').select('id, reference, amount, kind, status, donor_email, donor_name, source').eq('reference', body.reference ?? '').maybeSingle()
  if (!d || d.kind !== 'financial' || d.status !== 'pending' || d.source !== 'public_portal') return json({ error: 'Donation not found or not payable' }, 404)

  const { data: existing } = await db.from('payments').select('checkout_url, status').eq('donation_id', d.id).in('status', ['initiated', 'pending']).maybeSingle()
  if (existing?.checkout_url) return json({ checkout_url: existing.checkout_url })

  const session = await adapter.createCheckout({ reference: d.reference, amount: Number(d.amount), currency: 'NAD', email: d.donor_email, name: d.donor_name, returnUrl: body.return_url ?? '' })
  const { error } = await db.from('payments').insert({ donation_id: d.id, provider: adapter.name, provider_reference: session.providerReference, amount: d.amount, status: 'initiated', checkout_url: session.checkoutUrl })
  if (error) return json({ error: error.message }, 500)
  return json({ checkout_url: session.checkoutUrl })
})
