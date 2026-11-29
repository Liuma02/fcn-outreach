import { Eye, EyeOff, Globe, Mail, MapPin, MessageCircle, Navigation, Pencil, Phone, Plus, Save, Search, Trash2, User, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { DirectoryMap } from '../components/DirectoryMap'
import { Page } from '../components/layout/AppShell'
import { Badge, Button, Card, cx, EmptyState, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Textarea, useToast } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { CATEGORIES, categoryOf, draftOf, emptyDraft, filterPlaces, INACTIVE_COLOR, validatePlace, type Place, type PlaceCategory, type PlaceDraft, type PlaceErrors, type TextKey } from '../lib/directory'
import { parseMapLink } from '../lib/mapLink'
import { deletePlace, listPlaces, savePlace, setPlaceActive } from '../services/directory'

const coords = (lat: number, lon: number) => `${Math.abs(lat).toFixed(5)}° S, ${lon.toFixed(5)}° E`
const linkCls = 'inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium glass hover:bg-white/80 dark:hover:bg-navy-700/60'

function Row({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <p className="flex gap-2 text-sm py-1 min-w-0"><span className="text-accent mt-0.5 shrink-0">{icon}</span><span className="min-w-0 break-words whitespace-pre-wrap">{children}</span></p>
}

function Details({ p, admin, busy, onEdit, onToggle, onDelete, onClose }: { p: Place; admin: boolean; busy: boolean; onEdit: () => void; onToggle: () => void; onDelete: () => void; onClose: () => void }) {
  return (
    <div className="p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold break-words">{p.name}</h2>
          <p className="flex items-center gap-2 text-xs text-navy-500 dark:text-navy-300">
            <span className="size-2.5 rounded-full" style={{ background: categoryOf(p.category).color }} />{categoryOf(p.category).label}
            {!p.is_active && <Badge>Inactive</Badge>}
          </p>
        </div>
        <button onClick={onClose} aria-label="Close details" className="rounded-full p-1.5 hover:bg-navy-900/5 dark:hover:bg-white/10"><X className="size-4" /></button>
      </div>
      <div className="mt-3">
        <Row icon={<MapPin className="size-4" />}>{[p.address, p.town].filter(Boolean).join(', ')}</Row>
        {p.contact_person && <Row icon={<User className="size-4" />}>{p.contact_person}</Row>}
        {p.phone && <Row icon={<Phone className="size-4" />}>{p.phone}</Row>}
        {p.whatsapp && <Row icon={<MessageCircle className="size-4" />}>{p.whatsapp}</Row>}
        {p.email && <Row icon={<Mail className="size-4" />}>{p.email}</Row>}
        {p.notes && <p className="text-sm mt-2 whitespace-pre-wrap break-words">{p.notes}</p>}
      </div>
      <div className="flex flex-wrap gap-2 mt-4">
        {p.phone && <a className={linkCls} href={`tel:${p.phone}`}><Phone className="size-3.5" />Call</a>}
        {p.whatsapp && <a className={linkCls} href={`https://wa.me/${p.whatsapp.slice(1)}`} target="_blank" rel="noopener noreferrer"><MessageCircle className="size-3.5" />WhatsApp</a>}
        {p.email && <a className={linkCls} href={`mailto:${encodeURIComponent(p.email)}`}><Mail className="size-3.5" />Email</a>}
        {p.website && <a className={linkCls} href={p.website} target="_blank" rel="noopener noreferrer"><Globe className="size-3.5" />Website</a>}
        <a className={linkCls} href={`https://www.google.com/maps/dir/?api=1&destination=${p.latitude},${p.longitude}`} target="_blank" rel="noopener noreferrer"><Navigation className="size-3.5" />Directions</a>
      </div>
      {admin && (
        <div className="flex flex-wrap gap-2 mt-4 pt-4 border-t border-navy-900/10 dark:border-white/10">
          <Button size="sm" variant="primary" icon={<Pencil className="size-3.5" />} onClick={onEdit}>Edit</Button>
          <Button size="sm" loading={busy} icon={p.is_active ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />} onClick={onToggle}>{p.is_active ? 'Deactivate' : 'Reactivate'}</Button>
          <Button size="sm" variant="ghost" className="text-red-600" icon={<Trash2 className="size-3.5" />} onClick={onDelete}>Delete</Button>
        </div>
      )}
    </div>
  )
}

/** Reads a pasted Google Maps link or coordinates and moves the pin there. */
function LocationPaste({ text, note, onText, onUse }: { text: string; note: { text: string; tone: 'ok' | 'warn' | 'err' } | null; onText: (v: string) => void; onUse: (v: string) => void }) {
  return (
    <div>
      <Field label="Google Maps link or coordinates" hint="Paste a full link, or coordinates such as -22.5609, 17.0658." error={note?.tone === 'err' ? note.text : null}>
        <Input name="map_link" autoComplete="off" value={text} aria-invalid={note?.tone === 'err'} onChange={(e) => onText(e.target.value)}
          onPaste={(e) => {
            // Pasting into an empty box places the pin at once.
            const v = e.clipboardData.getData('text')
            if (!text && v.trim()) { e.preventDefault(); onUse(v) }
          }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onUse(text) } }} />
      </Field>
      {text.trim() && <Button size="sm" type="button" className="mt-2" icon={<MapPin className="size-3.5" />} onClick={() => onUse(text)}>Place pin</Button>}
      {note && note.tone !== 'err' && <p role="status" className={cx('text-[11px] mt-1', note.tone === 'ok' ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300')}>{note.text}</p>}
    </div>
  )
}

function PlaceForm({ isNew, draft, errors, error, busy, onChange, onLocate, onSave, onCancel }: {
  isNew: boolean; draft: PlaceDraft; errors: PlaceErrors; error: string | null; busy: boolean
  onChange: (patch: Partial<PlaceDraft>) => void; onLocate: (lat: number, lon: number, zoom: number) => void; onSave: () => void; onCancel: () => void
}) {
  const [link, setLink] = useState('')
  const [note, setNote] = useState<{ text: string; tone: 'ok' | 'warn' | 'err' } | null>(null)
  const use = (v: string) => {
    const r = parseMapLink(v)
    if (!r.ok) { setLink(v); setNote({ text: r.error, tone: 'err' }); return }
    setLink('')
    onLocate(r.lat, r.lon, r.approximate ? 13 : 16)
    setNote(r.approximate
      ? { text: 'This link only shows a map view, so the pin is approximate. Check it and drag it to the right spot before saving.', tone: 'warn' }
      : { text: 'Pin placed. Check that it is in the right spot, then save.', tone: 'ok' })
  }
  const text = (k: TextKey, label: string, opts: { required?: boolean; placeholder?: string; mode?: 'tel' | 'email' | 'url' } = {}) => (
    <Field label={label} required={opts.required} error={errors[k]}>
      <Input name={k} value={draft[k]} placeholder={opts.placeholder} inputMode={opts.mode} aria-invalid={!!errors[k]} onChange={(e) => onChange({ [k]: e.target.value })} />
    </Field>
  )
  return (
    <form className="p-5 space-y-3" noValidate onSubmit={(e) => {
      e.preventDefault()
      // Never save while a pasted location is still waiting to be used.
      if (link.trim()) use(link)
      else onSave()
    }}>
      <h2 className="text-lg font-semibold">{isNew ? 'Add place' : 'Edit place'}</h2>
      <LocationPaste text={link} note={note} onText={(v) => { setLink(v); setNote(null) }} onUse={use} />
      <div className="text-sm" aria-live="polite">
        <p className="flex gap-2 items-center"><MapPin className="size-4 text-accent" />{draft.latitude !== null && draft.longitude !== null ? coords(draft.latitude, draft.longitude) : 'No pin yet'}</p>
        <p className="text-[11px] text-navy-500 dark:text-navy-300">You can also click the map to place the pin, or drag it.</p>
        {errors.pin && <p className="text-[11px] text-red-600 dark:text-red-300 mt-1">{errors.pin}</p>}
      </div>
      {text('name', 'Name', { required: true })}
      <Field label="Category"><Select name="category" value={draft.category} options={CATEGORIES} onChange={(e) => onChange({ category: e.target.value as PlaceCategory })} /></Field>
      {text('town', 'Town', { required: true })}
      {text('address', 'Street address')}
      {text('contact_person', 'Contact person')}
      {text('phone', 'Phone', { placeholder: '061 234 567', mode: 'tel' })}
      {text('whatsapp', 'WhatsApp number', { placeholder: '081 234 5678', mode: 'tel' })}
      {text('email', 'Email', { mode: 'email' })}
      {text('website', 'Website', { placeholder: 'www.example.com', mode: 'url' })}
      <Field label="Notes" error={errors.notes}><Textarea name="notes" value={draft.notes} onChange={(e) => onChange({ notes: e.target.value })} /></Field>
      <ErrorBox error={error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" loading={busy} icon={<Save className="size-4" />}>Save place</Button>
        <Button variant="ghost" type="button" disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

export default function Directory() {
  const { can } = useAuth()
  const admin = can('directory.manage')
  const toast = useToast()
  const list = useAsync(listPlaces, [])
  const [q, setQ] = useState('')
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<PlaceDraft | null>(null)
  const [editId, setEditId] = useState<string | null>(null)
  const [errors, setErrors] = useState<PlaceErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const panel = useRef<HTMLDivElement>(null)

  const all = useMemo(() => list.data ?? [], [list.data])
  const shown = useMemo(() => filterPlaces(all, { q, category, status: admin ? status : '' }), [all, q, category, status, admin])
  // A place that the filters hide is not left open in the details panel.
  const selected = shown.find((p) => p.id === selectedId) ?? null
  const others = useMemo(() => (draft && editId ? shown.filter((p) => p.id !== editId) : shown), [shown, draft, editId])

  // Warn before closing the tab with unsaved changes.
  useEffect(() => {
    if (!draft) return
    const h = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [draft])

  const select = (id: string) => {
    if (draft) return toast('Save or cancel your changes first.', 'err')
    setSelectedId(id)
    setError(null)
    // On phones the details are below the map.
    if (window.matchMedia('(max-width: 1023px)').matches) setTimeout(() => panel.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 0)
  }
  const open = (p: Place | null) => {
    setEditId(p?.id ?? null)
    setDraft(p ? draftOf(p) : emptyDraft())
    setErrors({})
    setError(null)
  }
  const close = () => { setDraft(null); setEditId(null); setErrors({}); setError(null) }
  const change = useCallback((patch: Partial<PlaceDraft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d))
    setErrors((e) => {
      const n = { ...e }
      for (const k of Object.keys(patch)) delete n[(k === 'latitude' || k === 'longitude' ? 'pin' : k) as keyof PlaceErrors]
      return n
    })
  }, [])
  const placePin = useCallback((latitude: number, longitude: number) => {
    change({ latitude: Number(latitude.toFixed(6)), longitude: Number(longitude.toFixed(6)) })
  }, [change])

  const [focus, setFocus] = useState<{ lat: number; lon: number; zoom: number } | null>(null)
  const locate = (lat: number, lon: number, zoom: number) => { placePin(lat, lon); setFocus({ lat, lon, zoom }) }

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try { await fn() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const save = () => {
    if (!draft) return
    const r = validatePlace(draft)
    setErrors(r.errors)
    if (!r.value) return setError('Nothing was saved. Fix the marked fields first.')
    const value = r.value
    void run(async () => {
      const p = await savePlace(editId, value)
      list.setData((d) => [...(d ?? []).filter((x) => x.id !== p.id), p].sort((a, b) => a.name.localeCompare(b.name)))
      close()
      setQ(''); setCategory(''); setStatus('')
      setSelectedId(p.id)
      toast('Place saved')
    })
  }
  const toggle = (p: Place) => run(async () => {
    const n = await setPlaceActive(p.id, !p.is_active)
    list.setData((d) => (d ?? []).map((x) => (x.id === n.id ? n : x)))
    toast(n.is_active ? 'Place reactivated' : 'Place deactivated. Members can no longer see it.')
  })
  const remove = (p: Place) => run(async () => {
    await deletePlace(p.id)
    list.setData((d) => (d ?? []).filter((x) => x.id !== p.id))
    setConfirmDelete(false)
    setSelectedId(null)
    toast('Place deleted')
  })

  const pin = draft && draft.latitude !== null && draft.longitude !== null ? { lat: draft.latitude, lon: draft.longitude, color: categoryOf(draft.category).color } : null

  return (
    <Page>
      <PageHeader title="Directory" subtitle="Contact details of shops, transport and other places across Namibia"
        actions={admin && !draft && list.data && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => { setSelectedId(null); open(null) }}>Add place</Button>} />

      <Card className="p-3 mb-4 flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-navy-400" />
          <Input type="search" aria-label="Search places" placeholder="Search name, town, person or notes" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select aria-label="Category" className="!w-auto" placeholder="All categories" options={CATEGORIES} value={category} onChange={(e) => setCategory(e.target.value)} />
        {admin && <Select aria-label="Status" className="!w-auto" placeholder="Active and inactive" options={[{ value: 'active', label: 'Active only' }, { value: 'inactive', label: 'Inactive only' }]} value={status} onChange={(e) => setStatus(e.target.value)} />}
      </Card>

      {list.error && <div className="mb-4 flex flex-wrap items-center gap-3"><div className="flex-1"><ErrorBox error={`The directory could not be loaded. ${list.error}`} /></div><Button onClick={() => void list.reload()}>Try again</Button></div>}
      {list.loading && !list.data ? <Spinner /> : list.data && (
        <>
          <div className="grid lg:grid-cols-[1fr_360px] gap-4 items-start">
            <Card className="p-2">
              <div className="h-[380px] sm:h-[480px] lg:h-[560px]">
                <DirectoryMap places={others} selected={draft ? null : selected} onSelect={select} placing={!!draft} pin={pin} focus={focus} onPin={placePin} />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 px-2 pt-2 text-xs">
                {CATEGORIES.map((c) => <span key={c.value} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: c.color }} />{c.label}</span>)}
                {admin && <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: INACTIVE_COLOR }} />Inactive</span>}
              </div>
            </Card>
            <div ref={panel} className="scroll-mt-24">
              <Card>
                {draft ? <PlaceForm isNew={!editId} draft={draft} errors={errors} error={error} busy={busy} onChange={change} onLocate={locate} onSave={save} onCancel={close} />
                  : selected ? <>
                    <Details p={selected} admin={admin} busy={busy} onEdit={() => open(selected)} onToggle={() => void toggle(selected)} onDelete={() => { setError(null); setConfirmDelete(true) }} onClose={() => setSelectedId(null)} />
                    {error && !confirmDelete && <div className="px-5 pb-5"><ErrorBox error={error} /></div>}
                  </>
                    : <EmptyState icon={<MapPin className="size-8" />} title="Choose a place" body="Select a pin on the map or a name in the list to see its contact details." />}
              </Card>
            </div>
          </div>

          <Card className="mt-4 p-3">
            <p className="px-2 pb-2 text-xs text-navy-500 dark:text-navy-300" aria-live="polite">{shown.length} {shown.length === 1 ? 'place' : 'places'}</p>
            {!all.length ? <EmptyState title="No places yet" body={admin ? 'Add the first place to start the directory.' : 'The administrator has not added any places yet.'} />
              : !shown.length ? <EmptyState title="No places match" body="Clear the search or choose another filter." />
                : <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-1">
                  {shown.map((p) => (
                    <li key={p.id}>
                      <button type="button" aria-pressed={p.id === selectedId} onClick={() => select(p.id)}
                        className={cx('w-full text-left flex items-center gap-3 rounded-xl px-3 py-2', p.id === selectedId ? 'bg-accent/15' : 'hover:bg-navy-900/5 dark:hover:bg-white/5')}>
                        <span className="size-2.5 rounded-full shrink-0" style={{ background: p.is_active ? categoryOf(p.category).color : INACTIVE_COLOR }} />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium truncate">{p.name}</span>
                          <span className="block text-xs text-navy-500 dark:text-navy-300 truncate">{p.town} · {categoryOf(p.category).label}{p.is_active ? '' : ' · Inactive'}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>}
          </Card>
        </>
      )}

      {selected && admin && (
        <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete place" footer={<>
          <Button variant="ghost" disabled={busy} onClick={() => setConfirmDelete(false)}>Keep place</Button>
          <Button variant="danger" loading={busy} onClick={() => void remove(selected)}>Delete permanently</Button>
        </>}>
          <div className="space-y-3 text-sm">
            <p><b>{selected.name}</b> and its contact details will be deleted for everyone. This cannot be undone. To hide it instead, deactivate it.</p>
            <ErrorBox error={error} />
          </div>
        </Modal>
      )}
    </Page>
  )
}
