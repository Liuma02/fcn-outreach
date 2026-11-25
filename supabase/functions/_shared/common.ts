// Shared helpers for FCN Outreach Edge Functions (Deno).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

export const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

/** Service-role client. The key is injected by Supabase and never leaves the server. */
export function serviceClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
}

export type Role = 'super_admin' | 'chairperson' | 'treasurer' | 'committee'

/** Resolve the calling user from their access token and return their active roles. */
export async function callerRoles(req: Request, db: SupabaseClient): Promise<{ userId: string; roles: Role[] } | null> {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return null
  const { data, error } = await db.auth.getUser(token)
  if (error || !data.user) return null
  const { data: profile } = await db.from('profiles').select('status').eq('id', data.user.id).maybeSingle()
  if (profile?.status !== 'active') return null
  const { data: roles } = await db.from('user_roles').select('role').eq('user_id', data.user.id)
  return { userId: data.user.id, roles: (roles ?? []).map((r: { role: Role }) => r.role) }
}

export function mask(v: string): string {
  if (v.includes('@')) { const [u, d] = v.split('@'); return `${u.slice(0, 2)}***@${d}` }
  return v.length > 4 ? `${'*'.repeat(Math.max(0, v.length - 4))}${v.slice(-4)}` : '****'
}
