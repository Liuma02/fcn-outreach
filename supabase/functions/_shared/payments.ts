// Payment provider abstraction. Implement ONE adapter for the gateway the
// church contracts with (e.g. a Namibian bank's e-commerce gateway, PayToday,
// or DPO/Network International), then set PAYMENT_PROVIDER to its name.
// Until then getAdapter() returns null and every payment endpoint answers 501.

export interface CheckoutRequest { reference: string; amount: number; currency: 'NAD'; email: string | null; name: string | null; returnUrl: string }
export interface CheckoutSession { checkoutUrl: string; providerReference: string }
export interface WebhookEvent { providerReference: string; status: 'pending' | 'succeeded' | 'failed' | 'cancelled' | 'refunded'; amount: number; raw?: unknown }

export interface PaymentAdapter {
  name: string
  createCheckout(req: CheckoutRequest): Promise<CheckoutSession>
  /** Must verify the provider's signature; return null if it is not authentic. */
  verifyWebhook(headers: Headers, rawBody: string): Promise<WebhookEvent | null>
}

const adapters: Record<string, () => PaymentAdapter> = {
  // 'paytoday': () => new PayTodayAdapter(Deno.env.get('PAYTODAY_KEY')!, Deno.env.get('PAYTODAY_SECRET')!),
}

export function getAdapter(): PaymentAdapter | null {
  const name = Deno.env.get('PAYMENT_PROVIDER')
  if (!name || !adapters[name]) return null
  return adapters[name]()
}

/** Constant-time HMAC-SHA256 check, available to adapters. */
export async function hmacSha256Valid(secret: string, payload: string, signatureHex: string): Promise<boolean> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)))
  const expected = Array.from(mac).map((b) => b.toString(16).padStart(2, '0')).join('')
  if (expected.length !== signatureHex.length) return false
  let diff = 0
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signatureHex.toLowerCase().charCodeAt(i)
  return diff === 0
}
