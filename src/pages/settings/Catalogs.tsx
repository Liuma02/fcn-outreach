import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { Button, Card, CardHeader, Checkbox, ErrorBox, Field, Input, Notice, Select, Spinner, useToast } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { useSettings } from '../../hooks/useSettings'
import { money } from '../../lib/format'
import { must, supabase } from '../../lib/supabase'

type Table = 'financial_categories' | 'donation_categories' | 'document_categories'

function CategoryList({ table, title, extra }: { table: Table; title: string; extra?: 'direction' | 'kind' | 'visibility' }) {
  const toast = useToast()
  const list = useAsync(async () => must(await supabase.from(table).select('*').order('sort_order').order('name')) as any[], [table])
  const [name, setName] = useState('')
  const [ext, setExt] = useState(extra === 'direction' ? 'income' : extra === 'visibility' ? 'committee' : '')
  return (
    <Card>
      <CardHeader title={title} />
      <div className="px-5 pb-5 space-y-2">
        {list.loading ? <Spinner /> : (list.data ?? []).map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-2 text-sm py-1 border-b border-navy-900/5 dark:border-white/5">
            <span className={c.is_active ? '' : 'line-through text-navy-400'}>{c.name}{extra === 'direction' && <span className="text-xs text-navy-500"> · {c.direction}</span>}{extra === 'kind' && c.kind && <span className="text-xs text-navy-500"> · {c.kind.replace('_', '-')}</span>}{extra === 'visibility' && <span className="text-xs text-navy-500"> · default access: {c.default_visibility}</span>}</span>
            <Checkbox label="Active" checked={c.is_active} onChange={async (v) => { const r = await supabase.from(table).update({ is_active: v }).eq('id', c.id); if (r.error) toast(r.error.message, 'err'); await list.reload() }} />
          </div>
        ))}
        <form className="flex flex-wrap gap-2 pt-2" onSubmit={async (e) => {
          e.preventDefault(); if (!name.trim()) return
          const row: Record<string, unknown> = { name: name.trim(), sort_order: 50 }
          if (extra === 'direction') row.direction = ext
          if (extra === 'kind') row.kind = ext || null
          if (extra === 'visibility') row.default_visibility = ext
          const r = await supabase.from(table).insert(row)
          if (r.error) toast(r.error.message, 'err'); else { setName(''); await list.reload() }
        }}>
          <Input className="flex-1 min-w-40" placeholder="New category" value={name} onChange={(e) => setName(e.target.value)} aria-label="New category name" />
          {extra === 'direction' && <Select className="w-auto" value={ext} onChange={(e) => setExt(e.target.value)} options={[{ value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }]} aria-label="Direction" />}
          {extra === 'kind' && <Select className="w-auto" value={ext} onChange={(e) => setExt(e.target.value)} placeholder="Both types" options={[{ value: 'financial', label: 'Financial' }, { value: 'non_financial', label: 'Non-financial' }]} aria-label="Donation type" />}
          {extra === 'visibility' && <Select className="w-auto" value={ext} onChange={(e) => setExt(e.target.value)} options={[{ value: 'committee', label: 'All committee' }, { value: 'leadership', label: 'Leadership' }, { value: 'finance', label: 'Finance' }]} aria-label="Default access" />}
          <Button type="submit" icon={<Plus className="size-4" />}>Add</Button>
        </form>
      </div>
    </Card>
  )
}

export default function CatalogSettings({ kind }: { kind: 'finance' | 'repository' }) {
  const { can } = useAuth()
  const { get, save } = useSettings()
  const toast = useToast()
  const [rules, setRules] = useState<any>(get('finance.approval_rules') ?? {})
  const [rep, setRep] = useState<any>(get('finance.reporting') ?? {})
  const [repo, setRepo] = useState<any>(get('repository') ?? {})
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { setRules(get('finance.approval_rules') ?? {}); setRep(get('finance.reporting') ?? {}); setRepo(get('repository') ?? {}) }, [get('finance.approval_rules'), get('finance.reporting'), get('repository')]) // eslint-disable-line react-hooks/exhaustive-deps
  const admin = can('settings.admin')

  if (kind === 'finance') return (
    <div className="space-y-5">
      <CategoryList table="financial_categories" title="Contribution & expenditure categories" extra="direction" />
      {admin ? (
        <Card>
          <CardHeader title="Approval rules & reporting" />
          <div className="px-5 pb-5 grid sm:grid-cols-2 gap-4">
            <Field label="Expenditure authorisation threshold (N$)" hint={`Expenditure above ${money(rules.expenditure_authorisation_threshold ?? 0)} needs Chairperson authorisation before the Treasurer verifies it. 0 = no extra authorisation.`}>
              <Input type="number" min={0} step="100" value={rules.expenditure_authorisation_threshold ?? 0} onChange={(e) => setRules({ ...rules, expenditure_authorisation_threshold: Number(e.target.value) })} />
            </Field>
            <div className="space-y-2 pt-6"><Checkbox label="Committee members may see financial summaries (totals and balance only)" checked={rep.committee_can_view_summary !== false} onChange={(v) => setRep({ ...rep, committee_can_view_summary: v })} /></div>
            <div className="sm:col-span-2"><ErrorBox error={err} /></div>
            <div className="sm:col-span-2 flex justify-end"><Button variant="primary" onClick={async () => { setErr(null); try { await save('finance.approval_rules', rules); await save('finance.reporting', rep); toast('Saved') } catch (e) { setErr((e as Error).message) } }}>Save</Button></div>
          </div>
        </Card>
      ) : <Notice>Approval rules are configured by the Super Administrator. Current threshold: {money(rules.expenditure_authorisation_threshold ?? 0)}.</Notice>}
    </div>
  )

  return (
    <div className="space-y-5">
      <div className="grid lg:grid-cols-2 gap-5">
        <CategoryList table="donation_categories" title="Donation categories" extra="kind" />
        <CategoryList table="document_categories" title="Document categories" extra="visibility" />
      </div>
      {admin && (
        <Card>
          <CardHeader title="Upload restrictions & workflow" subtitle="Storage buckets also enforce hard limits on the server (10 MB photos, 25 MB documents)" />
          <div className="px-5 pb-5 grid sm:grid-cols-3 gap-4">
            <Field label="Max photo size (MB)"><Input type="number" min={1} max={10} value={repo.max_photo_mb ?? 10} onChange={(e) => setRepo({ ...repo, max_photo_mb: Number(e.target.value) })} /></Field>
            <Field label="Max document size (MB)"><Input type="number" min={1} max={25} value={repo.max_document_mb ?? 25} onChange={(e) => setRepo({ ...repo, max_document_mb: Number(e.target.value) })} /></Field>
            <Field label="Max photos per record"><Input type="number" min={1} max={30} value={repo.max_photos_per_record ?? 12} onChange={(e) => setRepo({ ...repo, max_photos_per_record: Number(e.target.value) })} /></Field>
            <p className="sm:col-span-3 text-xs text-navy-500">All committee-login submissions (donations, activities, documents) always enter the Pending → Under review → Approved/Rejected workflow; this is enforced in the database.</p>
            <div className="sm:col-span-3 flex justify-end"><Button variant="primary" onClick={() => save('repository', repo).then(() => toast('Saved'), (e) => toast(e.message, 'err'))}>Save</Button></div>
          </div>
        </Card>
      )}
    </div>
  )
}
