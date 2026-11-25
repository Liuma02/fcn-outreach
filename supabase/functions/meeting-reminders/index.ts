// meeting-reminders — email / SMS / WhatsApp meeting reminders.
// Actions:
//   status  (leadership JWT)  -> which providers have credentials
//   test    (super admin JWT) -> send one test message
//   run     (cron with x-cron-secret, or super admin JWT) -> send due reminders
// A channel sends only if enabled in Settings AND its secrets exist.
// Otherwise the delivery is logged as skipped_not_configured.
import { callerRoles, cors, json, mask, serviceClient } from '../_shared/common.ts'

type Channel = 'email' | 'sms' | 'whatsapp'
const env = (k: string) => Deno.env.get(k) ?? ''
const configured: Record<Channel, () => boolean> = {
  email: () => Boolean(env('RESEND_API_KEY')),
  sms: () => Boolean(env('TWILIO_ACCOUNT_SID') && env('TWILIO_AUTH_TOKEN') && env('TWILIO_FROM')),
  whatsapp: () => Boolean(env('WHATSAPP_TOKEN') && env('WHATSAPP_PHONE_NUMBER_ID')),
}

interface Vars { member_name: string; meeting_title: string; meeting_date: string; meeting_time: string; location: string; days_before: string }
const fill = (t: string, v: Vars) => t.replace(/\{\{(\w+)\}\}/g, (_, k) => (v as any)[k] ?? '')

async function send(channel: Channel, to: string, subject: string, text: string, v: Vars, cfg: any): Promise<{ ok: boolean; id?: string; error?: string }> {
  try {
    if (channel === 'email') {
      const from = cfg?.email?.from_address
      if (!from) return { ok: false, error: 'No from address configured' }
      const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to, subject, text }) })
      const b = await r.json()
      return r.ok ? { ok: true, id: b.id } : { ok: false, error: b.message ?? r.statusText }
    }
    if (channel === 'sms') {
      const sid = env('TWILIO_ACCOUNT_SID')
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: 'POST', headers: { Authorization: 'Basic ' + btoa(`${sid}:${env('TWILIO_AUTH_TOKEN')}`), 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ To: to, From: cfg?.sms?.sender_id || env('TWILIO_FROM'), Body: text }),
      })
      const b = await r.json()
      return r.ok ? { ok: true, id: b.sid } : { ok: false, error: b.message ?? r.statusText }
    }
    // WhatsApp Cloud API: business-initiated messages must use an approved template.
    // Template body parameters, in order: member_name, meeting_title, meeting_date, meeting_time, location.
    const r = await fetch(`https://graph.facebook.com/v20.0/${env('WHATSAPP_PHONE_NUMBER_ID')}/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${env('WHATSAPP_TOKEN')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: to.replace(/^\+/, ''), type: 'template', template: {
        name: cfg?.whatsapp?.template_name || 'meeting_reminder', language: { code: env('WHATSAPP_TEMPLATE_LANG') || 'en' },
        components: [{ type: 'body', parameters: [v.member_name, v.meeting_title, v.meeting_date, v.meeting_time, v.location].map((t) => ({ type: 'text', text: t || '-' })) }],
      } }),
    })
    const b = await r.json()
    return r.ok ? { ok: true, id: b.messages?.[0]?.id } : { ok: false, error: b.error?.message ?? r.statusText }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'Africa/Windhoek' }).format(new Date(iso))

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const db = serviceClient()
  let body: Record<string, any> = {}
  try { body = await req.json() } catch { /* empty body => run */ }
  const action = body.action ?? 'run'
  const cronOk = Boolean(env('CRON_SECRET')) && req.headers.get('x-cron-secret') === env('CRON_SECRET')
  const caller = cronOk ? null : await callerRoles(req, db)
  const isAdmin = caller?.roles.includes('super_admin')
  const isLeader = isAdmin || caller?.roles.includes('chairperson')

  const { data: settings } = await db.from('system_settings').select('key, value').in('key', ['notifications.channels', 'notifications.reminders'])
  const cfg = settings?.find((s) => s.key === 'notifications.channels')?.value ?? {}
  const sched = settings?.find((s) => s.key === 'notifications.reminders')?.value ?? { send_hour_local: 8 }

  if (action === 'status') {
    if (!isLeader) return json({ error: 'Forbidden' }, 403)
    return json({ email: configured.email(), sms: configured.sms(), whatsapp: configured.whatsapp() })
  }

  if (action === 'test') {
    if (!isAdmin) return json({ error: 'Forbidden' }, 403)
    const channel = body.channel as Channel
    if (!['email', 'sms', 'whatsapp'].includes(channel) || !body.to) return json({ error: 'channel and to are required' }, 400)
    const v: Vars = { member_name: 'Test recipient', meeting_title: 'Test meeting', meeting_date: fmt(new Date().toISOString(), { day: 'numeric', month: 'long' }), meeting_time: '18:00', location: 'Church hall', days_before: '0' }
    let status = 'skipped_not_configured', error: string | undefined, id: string | undefined
    if (configured[channel]()) {
      const r = await send(channel, String(body.to), 'FCN Outreach test message', 'This is a test message from the FCN Outreach Repository.', v, cfg)
      status = r.ok ? 'sent' : 'failed'; error = r.error; id = r.id
    } else error = `No ${channel} provider credentials are configured`
    await db.from('notification_delivery_logs').insert({ channel, template_key: 'test', recipient: mask(String(body.to)), status: status === 'sent' ? 'test' : status, provider_message_id: id, error })
    return json({ status, error })
  }

  if (action === 'run') {
    if (!cronOk && !isAdmin) return json({ error: 'Forbidden' }, 403)
    const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Africa/Windhoek' }).format(new Date()))
    if (!body.force && hour !== Number(sched.send_hour_local ?? 8)) return json({ skipped: `Not send hour (now ${hour}:00)` })

    const { data: due, error: dueErr } = await db.rpc('due_meeting_reminders')
    if (dueErr) return json({ error: dueErr.message }, 500)
    const [{ data: members }, { data: prefs }, { data: templates }] = await Promise.all([
      db.from('committee_members').select('id, full_name, email, phone, whatsapp').eq('is_active', true).is('deleted_at', null),
      db.from('notification_preferences').select('committee_member_id, channel, enabled, meeting_reminders'),
      db.from('notification_templates').select('channel, subject, body').eq('key', 'meeting_reminder'),
    ])
    const counts: Record<string, number> = {}
    for (const m of due ?? []) {
      for (const mem of members ?? []) {
        for (const channel of ['email', 'sms', 'whatsapp'] as Channel[]) {
          if (!cfg?.[channel]?.enabled) continue
          const pref = prefs?.find((p) => p.committee_member_id === mem.id && p.channel === channel)
          const wants = pref ? pref.enabled && pref.meeting_reminders : channel === 'email'
          if (!wants) continue
          const to = channel === 'email' ? mem.email : channel === 'sms' ? mem.phone : (mem.whatsapp || mem.phone)
          const base = { channel, template_key: 'meeting_reminder', meeting_id: m.meeting_id, committee_member_id: mem.id, reminder_offset_days: m.offset_days }
          if (!to) { await db.from('notification_delivery_logs').insert({ ...base, status: 'skipped_no_contact' }); counts.no_contact = (counts.no_contact ?? 0) + 1; continue }
          if (!configured[channel]()) { await db.from('notification_delivery_logs').insert({ ...base, recipient: mask(to), status: 'skipped_not_configured' }); counts.not_configured = (counts.not_configured ?? 0) + 1; continue }
          // Claim the slot first: the unique index stops a second run sending again.
          const { data: claim, error: claimErr } = await db.from('notification_delivery_logs').insert({ ...base, recipient: mask(to), status: 'queued', provider: channel }).select('id').single()
          if (claimErr) { counts.already_sent = (counts.already_sent ?? 0) + 1; continue }
          const tpl = templates?.find((t) => t.channel === channel)
          const v: Vars = { member_name: mem.full_name, meeting_title: m.title, meeting_date: fmt(m.starts_at, { weekday: 'long', day: 'numeric', month: 'long' }), meeting_time: fmt(m.starts_at, { hour: '2-digit', minute: '2-digit' }), location: m.location ?? 'TBC', days_before: String(m.offset_days) }
          const r = await send(channel, to, fill(tpl?.subject ?? 'Meeting reminder: {{meeting_title}}', v), fill(tpl?.body ?? '{{meeting_title}} on {{meeting_date}} at {{meeting_time}}', v), v, cfg)
          await db.from('notification_delivery_logs').update({ status: r.ok ? 'sent' : 'failed', provider_message_id: r.id, error: r.error }).eq('id', claim.id)
          counts[r.ok ? 'sent' : 'failed'] = (counts[r.ok ? 'sent' : 'failed'] ?? 0) + 1
        }
      }
    }
    return json({ due: due?.length ?? 0, ...counts })
  }
  return json({ error: 'Unknown action' }, 400)
})
