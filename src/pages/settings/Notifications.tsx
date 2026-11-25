import { Mail, MessageCircle, Send, Smartphone } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge, Button, Card, CardHeader, Checkbox, ErrorBox, Field, Input, Notice, Spinner, Textarea, useToast } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { useSettings } from '../../hooks/useSettings'
import { fmtDateTime, titleCase } from '../../lib/format'
import { must, supabase } from '../../lib/supabase'

type Channel = 'email' | 'sms' | 'whatsapp'
const ICON: Record<Channel, React.ReactNode> = { email: <Mail className="size-4" />, sms: <Smartphone className="size-4" />, whatsapp: <MessageCircle className="size-4" /> }
const PROVIDER_HELP: Record<Channel, string> = {
  email: 'Resend (RESEND_API_KEY) — set as an Edge Function secret.',
  sms: 'Twilio (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM) — or another SMS gateway that serves Namibian numbers.',
  whatsapp: 'Meta WhatsApp Cloud API (WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID) with an approved message template.',
}

export default function NotificationSettings() {
  const { get, save } = useSettings()
  const toast = useToast()
  const [channels, setChannels] = useState<any>(get('notifications.channels') ?? {})
  const [offsets, setOffsets] = useState<string>((get('notifications.reminders')?.offsets_days ?? [7, 3, 1, 0]).join(', '))
  const [hour, setHour] = useState<number>(get('notifications.reminders')?.send_hour_local ?? 8)
  useEffect(() => { setChannels(get('notifications.channels') ?? {}); setOffsets((get('notifications.reminders')?.offsets_days ?? [7, 3, 1, 0]).join(', ')) }, [get('notifications.channels'), get('notifications.reminders')]) // eslint-disable-line react-hooks/exhaustive-deps

  const status = useAsync(async () => {
    const { data, error } = await supabase.functions.invoke('meeting-reminders', { body: { action: 'status' } })
    if (error) return null
    return data as Record<Channel, boolean>
  }, [])
  const templates = useAsync(async () => must(await supabase.from('notification_templates').select('*').order('channel')) as { id: string; key: string; channel: Channel; subject: string | null; body: string }[], [])
  const logs = useAsync(async () => must(await supabase.from('notification_delivery_logs').select('*').order('created_at', { ascending: false }).limit(50)) as any[], [])
  const [testTo, setTestTo] = useState<Record<Channel, string>>({ email: '', sms: '', whatsapp: '' })
  const [err, setErr] = useState<string | null>(null)

  async function saveAll() {
    setErr(null)
    const offs = offsets.split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n >= 0 && n <= 60)
    if (!offs.length) return setErr('Enter reminder days such as 7, 3, 1, 0')
    try { await save('notifications.channels', channels); await save('notifications.reminders', { offsets_days: [...new Set(offs)].sort((a, b) => b - a), send_hour_local: hour }); toast('Notification settings saved') }
    catch (e) { setErr((e as Error).message) }
  }

  return (
    <div className="space-y-5">
      <Notice>Messages are sent by the <code>meeting-reminders</code> Edge Function. A channel only sends when it is switched on here <b>and</b> its provider credentials are configured as Edge Function secrets. Otherwise deliveries are logged as “skipped – not configured”; nothing is pretended.</Notice>
      <Card>
        <CardHeader title="Channels" />
        <div className="px-5 pb-5 space-y-4">
          {(['email', 'sms', 'whatsapp'] as Channel[]).map((c) => (
            <div key={c} className="rounded-xl border border-navy-900/10 dark:border-white/10 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-medium">{ICON[c]}{c === 'sms' ? 'SMS' : titleCase(c)}
                  {status.loading ? null : status.data ? (status.data[c] ? <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-200">Provider configured</Badge> : <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200">No credentials</Badge>) : <Badge>Function not deployed</Badge>}
                </div>
                <Checkbox label="Enabled" checked={Boolean(channels[c]?.enabled)} onChange={(v) => setChannels({ ...channels, [c]: { ...(channels[c] ?? {}), enabled: v } })} />
              </div>
              <p className="text-xs text-navy-500 mt-1">{PROVIDER_HELP[c]}</p>
              <div className="grid sm:grid-cols-2 gap-3 mt-3">
                {c === 'email' && <Field label="From address" hint="Must be a verified sender domain"><Input value={channels.email?.from_address ?? ''} onChange={(e) => setChannels({ ...channels, email: { ...channels.email, from_address: e.target.value } })} placeholder="outreach@yourchurch.org" /></Field>}
                {c === 'sms' && <Field label="Sender ID / number"><Input value={channels.sms?.sender_id ?? ''} onChange={(e) => setChannels({ ...channels, sms: { ...channels.sms, sender_id: e.target.value } })} /></Field>}
                {c === 'whatsapp' && <Field label="Approved template name"><Input value={channels.whatsapp?.template_name ?? ''} onChange={(e) => setChannels({ ...channels, whatsapp: { ...channels.whatsapp, template_name: e.target.value } })} /></Field>}
                <div className="flex items-end gap-2">
                  <Field label="Send a test to" className="flex-1"><Input value={testTo[c]} onChange={(e) => setTestTo({ ...testTo, [c]: e.target.value })} placeholder={c === 'email' ? 'name@example.com' : '+264…'} /></Field>
                  <Button icon={<Send className="size-4" />} disabled={!testTo[c]} onClick={async () => {
                    const { data, error } = await supabase.functions.invoke('meeting-reminders', { body: { action: 'test', channel: c, to: testTo[c] } })
                    if (error) toast('Test failed: ' + error.message, 'err'); else toast(`Test ${data?.status ?? 'sent'}${data?.error ? ': ' + data.error : ''}`, data?.status === 'sent' ? 'ok' : 'err')
                    void logs.reload()
                  }}>Test</Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>
      <Card>
        <CardHeader title="Reminder schedule" />
        <div className="px-5 pb-5 grid sm:grid-cols-2 gap-4">
          <Field label="Days before each meeting" hint="Comma separated. 0 = on the meeting day. Suggested: 7, 3, 1, 0"><Input value={offsets} onChange={(e) => setOffsets(e.target.value)} /></Field>
          <Field label="Send at (hour, Windhoek time)" hint="The scheduler runs hourly and sends at this hour"><Input type="number" min={0} max={23} value={hour} onChange={(e) => setHour(Number(e.target.value))} /></Field>
          <div className="sm:col-span-2"><ErrorBox error={err} /></div>
          <div className="sm:col-span-2 flex justify-end"><Button variant="primary" onClick={saveAll}>Save notification settings</Button></div>
        </div>
      </Card>
      <Card>
        <CardHeader title="Message templates" subtitle="Placeholders: {{member_name}} {{meeting_title}} {{meeting_date}} {{meeting_time}} {{location}} {{days_before}}" />
        <div className="px-5 pb-5 space-y-4">
          {templates.loading ? <Spinner /> : (templates.data ?? []).map((t) => <TemplateEditor key={t.id} t={t} onSaved={templates.reload} />)}
        </div>
      </Card>
      <Card>
        <CardHeader title="Delivery log" />
        <div className="px-5 pb-5 overflow-x-auto">
          {!logs.data?.length ? <p className="text-sm text-navy-500">No deliveries yet.</p> : (
            <table className="w-full text-sm"><thead><tr className="text-left text-xs text-navy-500"><th className="py-1">When</th><th>Channel</th><th>Recipient</th><th>Type</th><th>Status</th><th>Detail</th></tr></thead>
              <tbody>{logs.data.map((l) => <tr key={l.id} className="border-t border-navy-900/5 dark:border-white/5"><td className="py-1.5 whitespace-nowrap">{fmtDateTime(l.created_at)}</td><td>{l.channel}</td><td>{l.recipient}</td><td>{l.template_key}{l.reminder_offset_days != null ? ` (${l.reminder_offset_days}d)` : ''}</td><td>{titleCase(l.status)}</td><td className="text-xs text-navy-500 max-w-xs truncate" title={l.error ?? ''}>{l.error ?? l.provider_message_id ?? ''}</td></tr>)}</tbody></table>
          )}
        </div>
      </Card>
    </div>
  )
}

function TemplateEditor({ t, onSaved }: { t: { id: string; channel: Channel; subject: string | null; body: string }; onSaved: () => Promise<void> }) {
  const toast = useToast()
  const [subject, setSubject] = useState(t.subject ?? '')
  const [body, setBody] = useState(t.body)
  const dirty = subject !== (t.subject ?? '') || body !== t.body
  return (
    <div className="rounded-xl border border-navy-900/10 dark:border-white/10 p-3 space-y-2">
      <p className="text-sm font-medium flex items-center gap-2">{ICON[t.channel]}{t.channel === 'sms' ? 'SMS' : titleCase(t.channel)} reminder</p>
      {t.channel === 'email' && <Input value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Email subject" />}
      <Textarea rows={t.channel === 'email' ? 5 : 2} value={body} onChange={(e) => setBody(e.target.value)} aria-label={`${t.channel} template`} />
      {t.channel === 'sms' && <p className="text-xs text-navy-500">{body.length} characters (≈{Math.ceil(body.length / 160)} SMS before placeholders are filled)</p>}
      {dirty && <div className="flex justify-end"><Button size="sm" variant="primary" onClick={async () => {
        const r = await supabase.from('notification_templates').update({ subject: t.channel === 'email' ? subject : null, body }).eq('id', t.id)
        if (r.error) toast(r.error.message, 'err'); else { toast('Template saved'); await onSaved() }
      }}>Save template</Button></div>}
    </div>
  )
}
