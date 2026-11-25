import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** True when the public Supabase URL and anon key are configured. */
export const supabaseConfigured = Boolean(url && anonKey && !url.includes('YOUR-PROJECT-REF'))

// Guard against an accidental service-role key in the browser bundle.
if (anonKey) {
  try {
    const payload = JSON.parse(atob(anonKey.split('.')[1] ?? ''))
    if (payload?.role === 'service_role') {
      throw new Error('VITE_SUPABASE_ANON_KEY contains a service-role key. Use the public anon key only.')
    }
  } catch (e) {
    if (e instanceof Error && e.message.includes('service-role')) throw e
  }
}

export const supabase = createClient(url ?? 'http://localhost:54321', anonKey ?? 'missing-anon-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})

/** Turn Supabase/Postgres errors into readable messages. */
export function errorMessage(e: unknown): string {
  if (!e) return 'Unknown error'
  if (typeof e === 'string') return e
  const anyE = e as { message?: string; details?: string; hint?: string; code?: string }
  if (anyE.code === '23505') return 'This record already exists (duplicate reference).'
  if (anyE.code === '42501' || /row-level security/i.test(anyE.message ?? '')) return 'You do not have permission to perform this action.'
  return anyE.message ?? 'Unexpected error'
}

/** Unwrap a Supabase response, throwing a readable error. */
export function must<T>(res: { data: T; error: unknown }): T {
  if (res.error) throw new Error(errorMessage(res.error))
  return res.data
}
