import { Download, Eye, FileText, History, Search, Trash2, Upload } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Page } from '../components/layout/AppShell'
import { Badge, Button, Card, EmptyState, ErrorBox, Field, FilePicker, Input, Modal, Notice, PageHeader, ReasonDialog, Select, Spinner, StatusBadge, Textarea, useToast } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { useSettings } from '../hooks/useSettings'
import { bytes, fmtDate, fmtDateTime, todayISO } from '../lib/format'
import { must, supabase } from '../lib/supabase'
import { documentCategories } from '../services/lookups'
import { buildPath, DOC_TYPES, downloadFile, signedUrl, uploadFile, validateFile } from '../storage/files'
import type { DocVisibility, DocumentRow } from '../types/db'

const VIS_LABEL: Record<DocVisibility, string> = { committee: 'All committee', leadership: 'Leadership only', finance: 'Finance only' }

export default function Documents() {
  const { can, isShared } = useAuth()
  const toast = useToast()
  const [sp, setSp] = useSearchParams()
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [status, setStatus] = useState(sp.get('status') ?? '')
  const [upload, setUpload] = useState<DocumentRow | 'new' | null>(null)
  const [history, setHistory] = useState<DocumentRow | null>(null)
  const [remove, setRemove] = useState<DocumentRow | null>(null)
  useEffect(() => { if (sp.get('upload')) { setUpload('new'); sp.delete('upload'); setSp(sp, { replace: true }) } }, [sp, setSp])

  const cats = useAsync(documentCategories, [])
  const list = useAsync(async () => {
    let query = supabase.from('documents').select('*, document_categories(name)').is('deleted_at', null).eq('is_current', true).order('created_at', { ascending: false }).limit(500)
    if (cat) query = query.eq('category_id', cat)
    if (from) query = query.gte('document_date', from)
    if (to) query = query.lte('document_date', to)
    if (status) query = query.eq('status', status)
    return must(await query) as DocumentRow[]
  }, [cat, from, to, status])

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (list.data ?? []).filter((d) => !t || [d.title, d.description, d.file_name].some((v) => v?.toLowerCase().includes(t)))
  }, [list.data, q])

  async function preview(d: DocumentRow) {
    const url = await signedUrl('documents', d.storage_path)
    if (!url) return toast('Could not open the file.', 'err')
    window.open(url, '_blank', 'noopener')
  }
  const previewable = (m: string | null) => !!m && (m === 'application/pdf' || m.startsWith('image/') || m === 'text/plain')

  return (
    <Page>
      <PageHeader title="Document repository" subtitle="Minutes, agendas, financial statements, receipts and official records"
        actions={can('document.upload') && <Button variant="primary" icon={<Upload className="size-4" />} onClick={() => setUpload('new')}>Upload document</Button>} />
      <Card className="p-3 mb-5 grid grid-cols-2 md:grid-cols-6 gap-2">
        <div className="relative col-span-2"><Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-navy-400" />
          <Input className="pl-9" placeholder="Search documents…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search documents" /></div>
        <Select value={cat} onChange={(e) => setCat(e.target.value)} placeholder="All categories" aria-label="Category" options={(cats.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" aria-label="Status" options={['approved', 'pending', 'rejected'].map((s) => ({ value: s, label: s }))} />
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Document date from" />
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Document date to" />
      </Card>
      <ErrorBox error={list.error} />
      <Card className="overflow-x-auto">
        {list.loading ? <Spinner /> : !rows.length ? <EmptyState icon={<FileText className="size-8" />} title="No documents found" /> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-navy-500"><th className="px-4 py-3">Title</th><th>Category</th><th>Date</th><th>Access</th><th>Version</th><th>Size</th><th>Status</th><th className="px-4 text-right">Actions</th></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id} className="border-t border-navy-900/5 dark:border-white/5">
                  <td className="px-4 py-2.5"><p className="font-medium">{d.title}</p><p className="text-xs text-navy-500 truncate max-w-xs">{d.file_name}</p></td>
                  <td>{d.document_categories?.name ?? '—'}</td>
                  <td className="whitespace-nowrap">{fmtDate(d.document_date ?? d.created_at)}</td>
                  <td><Badge>{VIS_LABEL[d.visibility]}</Badge></td>
                  <td>v{d.version}</td>
                  <td className="whitespace-nowrap">{bytes(d.size_bytes)}</td>
                  <td><StatusBadge status={d.status} /></td>
                  <td className="px-4">
                    <div className="flex justify-end gap-1">
                      {previewable(d.mime_type) && <IconBtn label="Preview" onClick={() => void preview(d)}><Eye className="size-4" /></IconBtn>}
                      <IconBtn label="Download" onClick={() => downloadFile('documents', d.storage_path, d.file_name).catch((e) => toast(e.message, 'err'))}><Download className="size-4" /></IconBtn>
                      {(d.version > 1 || can('document.manage')) && <IconBtn label="Version history" onClick={() => setHistory(d)}><History className="size-4" /></IconBtn>}
                      {can('document.manage') && <IconBtn label="Upload new version" onClick={() => setUpload(d)}><Upload className="size-4" /></IconBtn>}
                      {can('document.manage') && <IconBtn label="Remove" onClick={() => setRemove(d)}><Trash2 className="size-4 text-red-600" /></IconBtn>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {upload && <UploadDialog previous={upload === 'new' ? null : upload} isShared={isShared} canSetVisibility={can('document.manage') || can('finance.write')}
        onClose={() => setUpload(null)} onDone={() => { setUpload(null); void list.reload() }} />}
      {history && <HistoryDialog doc={history} onClose={() => setHistory(null)} />}
      <ReasonDialog open={Boolean(remove)} title="Remove document" label="Reason" confirmLabel="Remove" danger onCancel={() => setRemove(null)}
        onConfirm={async () => { must(await supabase.from('documents').update({ deleted_at: new Date().toISOString() }).eq('id', remove!.id).select('id').single()); toast('Document removed (kept in history)'); setRemove(null); await list.reload() }}>
        <p className="text-sm">The record is hidden from the repository but retained for audit purposes.</p>
      </ReasonDialog>
    </Page>
  )
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <button title={label} aria-label={label} onClick={onClick} className="p-1.5 rounded-lg hover:bg-navy-900/5 dark:hover:bg-white/10">{children}</button>
}

function UploadDialog({ previous, isShared, canSetVisibility, onClose, onDone }: { previous: DocumentRow | null; isShared: boolean; canSetVisibility: boolean; onClose: () => void; onDone: () => void }) {
  const { session } = useAuth()
  const toast = useToast()
  const { limits } = useSettings()
  const cats = useAsync(documentCategories, [])
  const [file, setFile] = useState<File | null>(null)
  const [f, setF] = useState({ title: previous?.title ?? '', description: previous?.description ?? '', category_id: previous?.category_id ?? '', visibility: (previous?.visibility ?? 'committee') as DocVisibility, document_date: previous?.document_date ?? todayISO(), submitter_name: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!file) return setErr('Choose a file.')
    setBusy(true); setErr(null)
    try {
      const path = await uploadFile('documents', buildPath(crypto.randomUUID(), file), file)
      must(await supabase.from('documents').insert({
        title: f.title.trim(), description: f.description || null, category_id: f.category_id || null, visibility: f.visibility, document_date: f.document_date || null,
        storage_path: path, file_name: file.name, mime_type: file.type, size_bytes: file.size, supersedes_id: previous?.id ?? null,
        submitter_name: f.submitter_name || null, uploaded_by: session!.user.id,
      }))
      toast(canSetVisibility ? 'Document uploaded' : 'Uploaded — awaiting review')
      onDone()
    } catch (e2) { setErr((e2 as Error).message) } finally { setBusy(false) }
  }

  return (
    <Modal open wide onClose={onClose} title={previous ? `New version of “${previous.title}”` : 'Upload document'}>
      <form onSubmit={submit} className="space-y-4">
        <FilePicker accept={DOC_TYPES.join(',')} label={file ? file.name : 'Choose a file'} hint={`PDF, Word, Excel, PowerPoint, images, text · up to ${limits.docMb} MB`}
          onFiles={(l) => { const x = l[0]; if (!x) return; const v = validateFile(x, DOC_TYPES, limits.docMb); if (v) { setErr(v); return } setErr(null); setFile(x); if (!f.title) set('title', x.name.replace(/\.[^.]+$/, '')) }} />
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Title" required className="sm:col-span-2"><Input required minLength={2} value={f.title} onChange={(e) => set('title', e.target.value)} /></Field>
          <Field label="Category"><Select value={f.category_id} onChange={(e) => { set('category_id', e.target.value); const c = cats.data?.find((x) => x.id === e.target.value); if (c?.default_visibility && canSetVisibility) set('visibility', c.default_visibility) }}
            placeholder="Select…" options={(cats.data ?? []).map((c) => ({ value: c.id, label: c.name }))} /></Field>
          <Field label="Document date"><Input type="date" value={f.document_date} onChange={(e) => set('document_date', e.target.value)} /></Field>
          {canSetVisibility ? (
            <Field label="Who can access" className="sm:col-span-2"><Select value={f.visibility} onChange={(e) => set('visibility', e.target.value)} options={(Object.keys(VIS_LABEL) as DocVisibility[]).map((v) => ({ value: v, label: VIS_LABEL[v] }))} /></Field>
          ) : <div className="sm:col-span-2"><Notice>Your upload will be visible to the committee after the Chairperson approves it.</Notice></div>}
          <Field label="Description" className="sm:col-span-2"><Textarea rows={2} value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
          {isShared && <Field label="Your name (optional)" className="sm:col-span-2"><Input value={f.submitter_name} onChange={(e) => set('submitter_name', e.target.value)} /></Field>}
        </div>
        <ErrorBox error={err} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Upload</Button></div>
      </form>
    </Modal>
  )
}

function HistoryDialog({ doc, onClose }: { doc: DocumentRow; onClose: () => void }) {
  const toast = useToast()
  const h = useAsync(async () => {
    const chain: DocumentRow[] = []
    let cur: DocumentRow | null = doc
    while (cur) {
      chain.push(cur)
      if (!cur.supersedes_id) break
      const res: { data: unknown } = await supabase.from('documents').select('*').eq('id', cur.supersedes_id).maybeSingle()
      cur = (res.data as DocumentRow | null) ?? null
    }
    return chain
  }, [doc.id])
  return (
    <Modal open onClose={onClose} title="Version history">
      {h.loading ? <Spinner /> : (
        <ul className="divide-y divide-navy-900/5 dark:divide-white/10">
          {(h.data ?? []).map((v) => (
            <li key={v.id} className="py-2 flex items-center gap-3">
              <span className="text-xs font-semibold w-8">v{v.version}</span>
              <div className="flex-1 min-w-0"><p className="text-sm truncate">{v.file_name}</p><p className="text-xs text-navy-500">{fmtDateTime(v.created_at)} · {bytes(v.size_bytes)}</p></div>
              <button aria-label={`Download version ${v.version}`} className="p-1.5" onClick={() => downloadFile('documents', v.storage_path, v.file_name).catch((e) => toast(e.message, 'err'))}><Download className="size-4" /></button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
