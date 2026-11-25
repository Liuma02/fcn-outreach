/**
 * Database integration tests.
 * Applies every migration in supabase/migrations to an embedded Postgres
 * (PGlite) with Supabase auth/storage stubs, then exercises RLS policies,
 * the financial ledger, approval rules and audit trail as each role.
 */
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

const root = join(__dirname, '..', '..')
let db: PGlite
const ids: Record<string, string> = {}

async function asRole(role: 'anon' | 'authenticated' | 'postgres', userId?: string) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${userId ?? ''}', false);`)
  if (role !== 'postgres') await db.exec(`set role ${role};`)
}
const as = (who: keyof typeof ids) => asRole('authenticated', ids[who])
const anon = () => asRole('anon')
const owner = () => asRole('postgres')

async function one<T = any>(sql: string, params: unknown[] = []): Promise<T> {
  const r = await db.query<T>(sql, params)
  return r.rows[0]
}
async function rows<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows
}
async function fails(sql: string, params: unknown[] = [], match?: RegExp) {
  let err: any = null
  try { await db.query(sql, params) } catch (e) { err = e }
  expect(err, `expected failure: ${sql}`).not.toBeNull()
  if (match) expect(String(err.message)).toMatch(match)
}
const balance = async () => Number((await one<{ b: string }>('select public.fin_balance() b')).b)

beforeAll(async () => {
  db = await PGlite.create({ extensions: { pgcrypto } })
  await db.exec(readFileSync(join(root, 'tests/db/supabase-stub.sql'), 'utf8'))
  const dir = join(root, 'supabase/migrations')
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    try {
      await db.exec(readFileSync(join(dir, f), 'utf8'))
    } catch (e: any) {
      throw new Error(`Migration ${f} failed: ${e.message}`)
    }
  }
  for (const [k, role, type] of [
    ['admin', 'super_admin', 'individual'],
    ['chair', 'chairperson', 'individual'],
    ['treasurer', 'treasurer', 'individual'],
    ['committee', 'committee', 'shared'],
  ] as const) {
    const u = await one<{ id: string }>(`insert into auth.users(email) values ($1) returning id`, [`${k}@dev.test`])
    ids[k] = u.id
    await db.query(`select public.admin_assign_role($1, $2::public.app_role, $3::public.account_type)`, [`${k}@dev.test`, role, type])
  }
  const outsider = await one<{ id: string }>(`insert into auth.users(email) values ('nobody@dev.test') returning id`)
  ids.outsider = outsider.id
}, 120_000)

describe('schema & configuration', () => {
  it('creates profiles automatically and seeds configuration only', async () => {
    await owner()
    expect((await one(`select count(*)::int c from public.profiles`)).c).toBe(5)
    expect((await one(`select count(*)::int c from public.financial_transactions`)).c).toBe(0)
    expect((await one(`select count(*)::int c from public.donations`)).c).toBe(0)
    expect((await one(`select account_type from public.profiles where id = $1`, [ids.committee])).account_type).toBe('shared')
  })
})

describe('anonymous / public access', () => {
  it('cannot read private tables', async () => {
    await anon()
    for (const t of ['donations', 'financial_transactions', 'financial_audit_logs', 'meetings', 'documents', 'profiles', 'committee_members']) {
      expect((await rows(`select * from public.${t}`)).length, t).toBe(0)
    }
    // only public settings are visible
    const keys = (await rows<{ key: string }>(`select key from public.system_settings order by key`)).map((r) => r.key)
    expect(keys).toEqual(['appearance', 'general', 'login.wallpapers', 'portal.config'])
  })

  it('submits public donations through the portal function only', async () => {
    await anon()
    await fails(`insert into public.donations(kind, title) values ('non_financial', 'x')`)
    const r = await one<{ r: any }>(`select public.public_submit_donation($1::jsonb) r`, [JSON.stringify({
      kind: 'financial', donor_name: 'Public Donor', donor_email: 'donor@example.com', amount: 250, payment_method: 'bank_transfer',
    })])
    expect(r.r.reference).toMatch(/^FCN-DON-\d{4}-\d{6}$/)
    ids.publicRef = r.r.reference
    ids.publicToken = r.r.upload_token
    await fails(`select public.public_submit_donation($1::jsonb)`, [JSON.stringify({ kind: 'financial', donor_name: 'Xavier', donor_email: 'bad', amount: 5, payment_method: 'cash' })], /email/i)
    await fails(`select public.public_submit_donation($1::jsonb)`, [JSON.stringify({ kind: 'financial', donor_name: 'Bot', donor_email: 'a@b.co', amount: 5, payment_method: 'cash', website: 'spam' })], /rejected/)
    expect(await one(`select public.public_submission_status($1, 'donor@example.com') s`, [ids.publicRef])).toEqual({ s: 'pending' })
    expect(await one(`select public.public_submission_status($1, 'wrong@example.com') s`, [ids.publicRef])).toEqual({ s: null })
  })

  it('can upload only into its own token folder and register the photo', async () => {
    await anon()
    await db.query(`insert into storage.objects(bucket_id, name) values ('public-submissions', $1)`, [`${ids.publicToken}/a.jpg`])
    await fails(`insert into storage.objects(bucket_id, name) values ('public-submissions', 'someone-else/a.jpg')`)
    await fails(`insert into storage.objects(bucket_id, name) values ('documents', 'x/a.pdf')`)
    await db.query(`select public.public_register_photo($1, $2)`, [ids.publicToken, `${ids.publicToken}/a.jpg`])
    await fails(`select public.public_register_photo($1, 'other/a.jpg')`, [ids.publicToken], /Invalid path/)
    expect((await rows(`select * from storage.objects`)).length).toBe(0) // anon cannot list
  })

  it('cannot call privileged functions', async () => {
    await anon()
    await fails(`select public.admin_assign_role('anon@x.com', 'super_admin')`)
    await fails(`select public.dashboard_stats()`)
    await fails(`select public.fin_summary('2026-01-01', '2026-12-31')`)
    await fails(`select public.log_activity('x', 'y', null)`)
  })
})

describe('authenticated user without a role', () => {
  it('sees nothing', async () => {
    await as('outsider')
    expect((await rows(`select * from public.donations`)).length).toBe(0)
    await fails(`select public.dashboard_stats()`, [], /Not authorised/)
  })
})

describe('committee (shared login)', () => {
  it('submits a pending non-financial donation with optional submitter name', async () => {
    await as('committee')
    const d = await one(`insert into public.donations(kind, title, quantity, unit, estimated_value, submitted_by, submitter_name, date_received)
      values ('non_financial', 'Blankets for winter drive', 40, 'blankets', 4000, $1, 'Maria (optional)', public.app_today()) returning id, status, reference`, [ids.committee])
    expect(d.status).toBe('pending')
    ids.blankets = d.id
    // cannot approve
    await fails(`update public.donations set status = 'approved' where id = $1`, [d.id], /Chairperson/)
    // cannot submit as approved or on behalf of another account
    await fails(`insert into public.donations(kind, title, submitted_by, status) values ('non_financial', 'Sneaky', $1, 'approved')`, [ids.committee])
    await fails(`insert into public.donations(kind, title, submitted_by) values ('non_financial', 'Spoof', $1)`, [ids.chair])
  })

  it('has no access to the ledger, audit log or admin settings', async () => {
    await as('committee')
    expect((await rows(`select * from public.financial_transactions`)).length).toBe(0)
    expect((await rows(`select * from public.financial_audit_logs`)).length).toBe(0)
    await fails(`insert into public.financial_transactions(entry_type, direction, amount, description) values ('contribution', 1, 10, 'x')`)
    await fails(`select public.fin_verify(gen_random_uuid())`, [], /Treasurer/)
    await db.query(`update public.system_settings set value = '{}' where key = 'general'`)
    await owner()
    expect((await one(`select value->>'church_name' n from public.system_settings where key = 'general'`)).n).toBe('First Church of our Lord Jesus Christ Namibia')
  })

  it('cannot change its own account type', async () => {
    await as('committee')
    await fails(`update public.profiles set account_type = 'individual' where id = $1`, [ids.committee], /Super Administrator/)
  })

  it('documents uploaded by committee go to review and are forced to committee visibility', async () => {
    await as('committee')
    const d = await one(`insert into public.documents(title, storage_path, file_name, visibility, uploaded_by)
      values ('Drive photos list', 'c/list.pdf', 'list.pdf', 'finance', $1) returning status, visibility`, [ids.committee])
    expect(d).toEqual({ status: 'pending', visibility: 'committee' })
  })
})

describe('chairperson', () => {
  it('approves non-financial donations and the history is recorded', async () => {
    await as('chair')
    await db.query(`update public.donations set status = 'approved', review_note = 'Received and counted' where id = $1`, [ids.blankets])
    const h = await rows(`select from_status, to_status from public.donation_verifications where donation_id = $1 order by created_at`, [ids.blankets])
    expect(h.map((r: any) => r.to_status)).toEqual(['pending', 'approved'])
    await owner() // append-only even for the database owner
    await fails(`update public.donation_verifications set note = 'x'`, [], /append-only/)
  })

  it('cannot verify or create financial records', async () => {
    await as('chair')
    await fails(`insert into public.financial_transactions(entry_type, direction, amount, description) values ('contribution', 1, 10, 'x')`)
    const pub = await one(`select id from public.donations where reference = $1`, [ids.publicRef])
    await fails(`update public.donations set status = 'approved' where id = $1`, [pub.id], /Treasurer/)
  })
})

describe('treasurer & ledger', () => {
  it('records and edits pending contributions and expenditure; balance ignores unverified', async () => {
    await as('treasurer')
    const c = await one(`insert into public.financial_transactions(entry_type, direction, amount, description, counterparty, payment_method, bank_reference)
      values ('contribution', 1, 1000, 'Sunday outreach offering', 'Congregation', 'bank_transfer', 'BNK-001') returning id, reference, status, recorded_by`)
    expect(c.status).toBe('pending')
    expect(c.recorded_by).toBe(ids.treasurer)
    expect(c.reference).toMatch(/^FCN-CON-/)
    ids.c1 = c.id
    const e = await one(`insert into public.financial_transactions(entry_type, direction, amount, description, counterparty)
      values ('expenditure', -1, 300, 'Food parcels purchase', 'Local supermarket') returning id, requires_authorisation`)
    expect(e.requires_authorisation).toBe(false)
    ids.e1 = e.id
    expect(await balance()).toBe(0)

    await db.query(`select public.fin_update_pending($1, '{"amount": 1200}'::jsonb, 'Recounted envelope')`, [ids.c1])
    await fails(`select public.fin_update_pending($1, '{"amount": 1}'::jsonb, '')`, [ids.c1], /reason/)
    // direct UPDATE has no policy => no row changes
    await db.query(`update public.financial_transactions set amount = 1 where id = $1`, [ids.c1])
    expect(Number((await one(`select amount from public.financial_transactions where id = $1`, [ids.c1])).amount)).toBe(1200)

    await db.query(`select public.fin_verify($1)`, [ids.c1])
    await db.query(`select public.fin_verify($1)`, [ids.e1])
    expect(await balance()).toBe(900)
  })

  it('rejects duplicate bank references', async () => {
    await as('treasurer')
    await fails(`insert into public.financial_transactions(entry_type, direction, amount, description, payment_method, bank_reference)
      values ('contribution', 1, 50, 'dup', 'bank_transfer', 'bnk-001')`, [], /duplicate|unique/i)
  })

  it('never lets verified rows be edited or deleted', async () => {
    await as('treasurer')
    await fails(`select public.fin_update_pending($1, '{"amount": 5}'::jsonb, 'try to fix')`, [ids.c1], /pending/)
    await owner() // even the database owner is blocked by triggers
    await fails(`update public.financial_transactions set amount = 5 where id = $1`, [ids.c1], /cannot be modified/)
    await fails(`delete from public.financial_transactions where id = $1`, [ids.c1], /never deleted/)
  })

  it('corrects a verified entry with an audited reversal + replacement', async () => {
    await as('treasurer')
    const adj = await one<any>(`select * from public.fin_reverse($1, 'Amount captured incorrectly', '{"amount": 1100}'::jsonb)`, [ids.c1])
    expect(adj.adjustment_type).toBe('correction')
    expect(adj.reversal_transaction_id).toBeTruthy()
    expect(adj.replacement_transaction_id).toBeTruthy()
    expect(await balance()).toBe(-300) // reversal verified, replacement pending
    await db.query(`select public.fin_verify($1)`, [adj.replacement_transaction_id])
    expect(await balance()).toBe(800)
    await fails(`select public.fin_reverse($1, 'second reversal attempt')`, [ids.c1], /already been reversed/)

    const orig = await one(`select status, amount, reversed_by_id from public.financial_transactions where id = $1`, [ids.c1])
    expect(orig.status).toBe('verified')
    expect(Number(orig.amount)).toBe(1200) // original preserved
    const audit = await rows<any>(`select action, reason, actor_id, adjustment_id, old_values, new_values
      from public.financial_audit_logs where transaction_id = $1 order by created_at`, [ids.c1])
    expect(audit.map((a) => a.action)).toEqual(['insert', 'update', 'verify', 'reverse'])
    expect(audit[1].reason).toBe('Recounted envelope')
    expect(Number(audit[1].old_values.amount)).toBe(1000)
    expect(Number(audit[1].new_values.amount)).toBe(1200)
    expect(audit[3].adjustment_id).toBe(adj.id)
    expect(audit.every((a) => a.actor_id === ids.treasurer)).toBe(true)
  })

  it('enforces chairperson authorisation above the threshold', async () => {
    await as('treasurer')
    const e = await one(`insert into public.financial_transactions(entry_type, direction, amount, description)
      values ('expenditure', -1, 6000, 'Building materials') returning id, requires_authorisation`)
    expect(e.requires_authorisation).toBe(true)
    await fails(`select public.fin_verify($1)`, [e.id], /authorised by the Chairperson/)
    await fails(`select public.fin_authorise($1)`, [e.id], /Chairperson/)
    await as('chair')
    await db.query(`select public.fin_authorise($1, 'Approved at meeting')`, [e.id])
    await as('treasurer')
    await db.query(`select public.fin_verify($1)`, [e.id])
    expect(await balance()).toBe(-5200)
  })

  it('turns a verified public financial donation into exactly one ledger entry', async () => {
    await as('treasurer')
    const d = await one(`select id from public.donations where reference = $1`, [ids.publicRef])
    const t = await one(`select * from public.fin_verify_donation($1, null)`, [d.id])
    expect(t.status).toBe('verified')
    expect(t.payment_method).toBe('bank_transfer')
    await fails(`select public.fin_verify_donation($1, null)`, [d.id], /already/)
    expect((await one(`select status from public.donations where id = $1`, [d.id])).status).toBe('approved')
    expect(await balance()).toBe(-4950)
  })

  it('rejects and voids with reasons; rejected and voided rows never count', async () => {
    await as('treasurer')
    const a = await one(`insert into public.financial_transactions(entry_type, direction, amount, description) values ('contribution', 1, 999, 'Bounced cheque') returning id`)
    const b = await one(`insert into public.financial_transactions(entry_type, direction, amount, description) values ('contribution', 1, 777, 'Typed twice') returning id`)
    await fails(`select public.fin_reject($1, '')`, [a.id], /reason/)
    await db.query(`select public.fin_reject($1, 'Cheque bounced')`, [a.id])
    await db.query(`select public.fin_void_pending($1, 'Duplicate capture')`, [b.id])
    expect(await balance()).toBe(-4950)
  })

  it('produces a summary consistent with the balance', async () => {
    await as('treasurer')
    const s = (await one<any>(`select public.fin_summary(public.app_today() - 30, public.app_today()) s`)).s
    expect(Number(s.opening_balance) + Number(s.total_contributions) - Number(s.total_expenditure) + Number(s.adjustments_net))
      .toBe(Number(s.closing_balance))
    expect(Number(s.closing_balance)).toBe(await balance())
    expect(Number(s.total_contributions)).toBe(1200 + 1100 + 250)
    expect(Number(s.total_expenditure)).toBe(6300)
    expect(Number(s.adjustments_net)).toBe(-1200)
  })
})

describe('audit oversight', () => {
  it('super admin and treasurer can read audit logs; chair and committee cannot', async () => {
    await as('admin')
    expect((await rows(`select * from public.financial_audit_logs`)).length).toBeGreaterThan(5)
    await as('treasurer')
    expect((await rows(`select * from public.financial_audit_logs`)).length).toBeGreaterThan(5)
    await as('chair')
    expect((await rows(`select * from public.financial_audit_logs`)).length).toBe(0)
    await as('committee')
    expect((await rows(`select * from public.financial_audit_logs`)).length).toBe(0)
  })

  it('super admin cannot write financial records and nobody can alter the audit log', async () => {
    await as('admin')
    await fails(`insert into public.financial_transactions(entry_type, direction, amount, description) values ('contribution', 1, 10, 'x')`)
    await fails(`select public.fin_verify($1)`, [ids.e1], /Treasurer/)
    await owner()
    await fails(`update public.financial_audit_logs set reason = 'tampered'`, [], /append-only/)
    await fails(`delete from public.financial_audit_logs`, [], /append-only/)
  })
})

describe('reports & dashboard', () => {
  it('committee gets dashboard stats (finance summary per setting) but cannot generate reports', async () => {
    await as('committee')
    const s = (await one<any>(`select public.dashboard_stats('month') s`)).s
    expect(s.finance_visible).toBe(true)
    expect(Number(s.finance_all_time.balance)).toBe(-4950)
    expect(s.pending_financial).toBeNull()
    await fails(`select public.report_data(public.app_today() - 30, public.app_today())`, [], /Only the Chairperson/)
  })

  it('hides finance from committee when the setting is off', async () => {
    await owner()
    await db.query(`update public.system_settings set value = '{"committee_can_view_summary": false}' where key = 'finance.reporting'`)
    await as('committee')
    expect((await one<any>(`select public.dashboard_stats('month') s`)).s.finance_visible).toBe(false)
    await fails(`select public.fin_summary(public.app_today() - 30, public.app_today())`, [], /Not authorised/)
    await owner()
    await db.query(`update public.system_settings set value = '{"committee_can_view_summary": true}' where key = 'finance.reporting'`)
  })

  it('chair generates a report from verified data and published snapshots are frozen', async () => {
    await as('chair')
    const r = (await one<any>(`select public.report_data(public.app_today() - 30, public.app_today()) r`)).r
    expect(Number(r.financial.closing_balance)).toBe(-4950)
    expect(r.donations.non_financial_count).toBe(1)
    expect(r.donations.items.find((i: any) => i.title.startsWith('Blankets')).photo_count).toBe(0)
    const a = await one(`insert into public.report_archives(title, period_type, period_start, period_end, snapshot, status)
      values ('Test', 'monthly', public.app_today() - 30, public.app_today(), $1, 'published') returning id`, [JSON.stringify(r)])
    await fails(`update public.report_archives set snapshot = '{}' where id = $1`, [a.id], /cannot be changed/)
    await as('committee')
    expect((await rows(`select * from public.monthly_reports`)).length).toBe(1)
  })
})

describe('meetings', () => {
  it('leadership schedules and reschedules; committee reads only', async () => {
    await as('chair')
    const m = await one(`insert into public.meetings(title, starts_at, location) values ('Monthly committee', now() + interval '3 days', 'Church hall') returning id`)
    await db.query(`update public.meetings set starts_at = now() + interval '4 days' where id = $1`, [m.id])
    const after = await one(`select status, original_starts_at from public.meetings where id = $1`, [m.id])
    expect(after.status).toBe('rescheduled')
    expect(after.original_starts_at).toBeTruthy()
    await fails(`update public.meetings set status = 'cancelled' where id = $1`, [m.id]) // reason required
    await as('committee')
    expect((await rows(`select * from public.meetings`)).length).toBe(1)
    await fails(`insert into public.meetings(title, starts_at) values ('x', now())`)
  })
})

describe('wallpaper', () => {
  it('only the super admin uploads/publishes; one published at a time; history kept', async () => {
    await as('committee')
    await fails(`insert into public.dashboard_wallpapers(storage_path, file_name, mime_type) values ('a.jpg', 'a.jpg', 'image/jpeg')`)
    await as('admin')
    const a = await one(`insert into public.dashboard_wallpapers(storage_path, file_name, mime_type) values ('a.jpg', 'a.jpg', 'image/jpeg') returning id`)
    const b = await one(`insert into public.dashboard_wallpapers(storage_path, file_name, mime_type) values ('b.jpg', 'b.jpg', 'image/jpeg') returning id`)
    await db.query(`select public.wallpaper_publish($1)`, [a.id])
    await db.query(`select public.wallpaper_publish($1)`, [b.id])
    expect((await rows(`select id from public.dashboard_wallpapers where is_published`)).map((r: any) => r.id)).toEqual([b.id])
    await as('committee')
    expect((await rows(`select id from public.dashboard_wallpapers`)).length).toBe(1)
    await fails(`select public.wallpaper_publish($1)`, [a.id], /Super Administrator/)
    await as('admin')
    await db.query(`select public.wallpaper_restore_default()`)
    const h = await rows<any>(`select action from public.wallpaper_history order by created_at`)
    expect(h.map((x) => x.action)).toEqual(['uploaded', 'uploaded', 'published', 'unpublished', 'published', 'unpublished', 'restored_default'])
  })
})

describe('login wallpapers', () => {
  it('only the super admin manages them; visitors see active ones only', async () => {
    await as('committee')
    await fails(`insert into public.login_wallpapers(storage_path, file_name) values ('x.webp', 'x.jpg')`)
    await fails(`insert into storage.objects(bucket_id, name) values ('login-wallpapers', 'x/desktop.webp')`)
    await as('admin')
    await db.query(`insert into storage.objects(bucket_id, name) values ('login-wallpapers', 'a/desktop.webp')`)
    const a = await one(`insert into public.login_wallpapers(storage_path, file_name, sort_order) values ('a/desktop.webp', 'a.jpg', 0) returning id`)
    const b = await one(`insert into public.login_wallpapers(storage_path, file_name, sort_order) values ('b/desktop.webp', 'b.jpg', 1) returning id`)
    const c = await one(`insert into public.login_wallpapers(storage_path, file_name, sort_order) values ('c/desktop.webp', 'c.jpg', 2) returning id`)
    await db.query(`update public.login_wallpapers set is_active = false where id = $1`, [b.id])
    await db.query(`update public.login_wallpapers set deleted_at = now() where id = $1`, [c.id])
    await anon()
    expect((await rows(`select id from public.login_wallpapers`)).map((r: any) => r.id)).toEqual([a.id])
    expect((await rows(`update public.login_wallpapers set is_active = true where id = '${b.id}' returning id`)).length).toBe(0)
    expect((await rows(`select * from storage.objects where bucket_id = 'login-wallpapers'`)).length).toBe(0)
    expect((await one(`select value->>'interval_seconds' s from public.system_settings where key = 'login.wallpapers'`)).s).toBe('8')
    await as('chair')
    expect((await rows(`update public.system_settings set value = '{"interval_seconds": 3}' where key = 'login.wallpapers' returning key`)).length).toBe(0)
    await as('admin')
    expect((await rows(`select id from public.login_wallpapers`)).length).toBe(3)
    const h = (await rows<any>(`select action from public.wallpaper_history where action like 'login_%' order by created_at`)).map((x) => x.action)
    expect(h).toEqual(['login_uploaded', 'login_uploaded', 'login_uploaded', 'login_disabled', 'login_removed'])
  })
})

describe('storage policies', () => {
  it('restricts buckets by role', async () => {
    await as('committee')
    await db.query(`insert into storage.objects(bucket_id, name) values ('donation-media', 'd/1.jpg')`)
    await fails(`insert into storage.objects(bucket_id, name) values ('financial-receipts', 'r/1.pdf')`)
    await fails(`insert into storage.objects(bucket_id, name) values ('wallpapers', 'w/1.jpg')`)
    await as('treasurer')
    await db.query(`insert into storage.objects(bucket_id, name) values ('financial-receipts', 'r/1.pdf')`)
    await as('committee')
    expect((await rows(`select * from storage.objects where bucket_id = 'financial-receipts'`)).length).toBe(0)
    expect((await rows(`select * from storage.objects where bucket_id = 'public-submissions'`)).length).toBe(0)
    await as('chair')
    expect((await rows(`select * from storage.objects where bucket_id = 'public-submissions'`)).length).toBe(1)
  })
})
