import type { Place, PlaceInput } from '../lib/directory'
import { must, supabase } from '../lib/supabase'

const COLS = 'id, name, category, town, address, contact_person, phone, whatsapp, email, website, notes, latitude, longitude, is_active, updated_at'
const PAGE = 1000

/** RLS decides what comes back: members get active places, the Super Administrator gets all. */
export async function listPlaces(): Promise<Place[]> {
  const all: Place[] = []
  for (let from = 0; ; from += PAGE) {
    const rows = must(await supabase.from('directory_places').select(COLS).order('name').order('id').range(from, from + PAGE - 1)) as Place[]
    all.push(...rows)
    if (rows.length < PAGE) return all
  }
}

/** .single() makes "no row changed" (no permission, or already deleted) an error instead of a silent success. */
function changed<T>(res: { data: T; error: unknown }): T {
  if ((res.error as { code?: string } | null)?.code === 'PGRST116') throw new Error('Nothing was changed. The place may have been deleted, or you no longer have permission.')
  return must(res)
}

export async function savePlace(id: string | null, v: PlaceInput): Promise<Place> {
  const q = id ? supabase.from('directory_places').update(v).eq('id', id) : supabase.from('directory_places').insert(v)
  return changed(await q.select(COLS).single()) as Place
}
export async function setPlaceActive(id: string, is_active: boolean): Promise<Place> {
  return changed(await supabase.from('directory_places').update({ is_active }).eq('id', id).select(COLS).single()) as Place
}
export async function deletePlace(id: string): Promise<void> {
  changed(await supabase.from('directory_places').delete().eq('id', id).select('id').single())
}
