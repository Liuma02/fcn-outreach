import { supabase, must } from '../lib/supabase'
import type { Category, CommitteeMember } from '../types/db'

export async function donationCategories(): Promise<Category[]> {
  return must(await supabase.from('donation_categories').select('*').eq('is_active', true).order('sort_order')) as Category[]
}
export async function financialCategories(direction?: 'income' | 'expense'): Promise<Category[]> {
  let q = supabase.from('financial_categories').select('*').eq('is_active', true).order('sort_order')
  if (direction) q = q.eq('direction', direction)
  return must(await q) as Category[]
}
export async function documentCategories(): Promise<Category[]> {
  return must(await supabase.from('document_categories').select('*').eq('is_active', true).order('sort_order')) as Category[]
}
export async function committeeMembers(): Promise<CommitteeMember[]> {
  return must(await supabase.from('committee_members').select('*').eq('is_active', true).is('deleted_at', null).order('full_name')) as CommitteeMember[]
}
/** id -> display name for profiles (who recorded / verified). */
export async function profileNames(ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean))] as string[]
  if (!uniq.length) return {}
  const rows = must(await supabase.from('profiles').select('id, full_name, email, account_type').in('id', uniq)) as { id: string; full_name: string; email: string; account_type: string }[]
  return Object.fromEntries(rows.map((r) => [r.id, (r.full_name || r.email) + (r.account_type === 'shared' ? ' (shared login)' : '')]))
}
