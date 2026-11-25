// admin-users — account management for the Super Administrator.
// Uses the service-role key server-side; the browser never sees it.
// Actions: create | invite | set_password
import { callerRoles, cors, json, serviceClient, type Role } from '../_shared/common.ts'

const ROLES: Role[] = ['super_admin', 'chairperson', 'treasurer', 'committee']
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const db = serviceClient()
  const caller = await callerRoles(req, db)
  if (!caller) return json({ error: 'Not signed in' }, 401)
  if (!caller.roles.includes('super_admin')) return json({ error: 'Only the Super Administrator can manage accounts' }, 403)

  let body: Record<string, any>
  try { body = await req.json() } catch { return json({ error: 'Invalid JSON' }, 400) }

  const log = (action: string, entityId: string | null, details: Record<string, unknown>) =>
    db.from('activity_logs').insert({ actor_id: caller.userId, action, entity_type: 'account', entity_id: entityId, details })

  if (body.action === 'create' || body.action === 'invite') {
    const email = String(body.email ?? '').trim().toLowerCase()
    const role = body.role as Role
    const accountType = body.account_type === 'shared' ? 'shared' : 'individual'
    if (!EMAIL.test(email)) return json({ error: 'Invalid email address' }, 400)
    if (!ROLES.includes(role)) return json({ error: 'Invalid role' }, 400)
    if (accountType === 'shared' && role !== 'committee') return json({ error: 'A shared login may only have the Committee Member role' }, 400)

    let userId: string
    if (body.action === 'create') {
      const password = String(body.password ?? '')
      if (password.length < 10) return json({ error: 'Password must be at least 10 characters' }, 400)
      const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: body.full_name ?? '' } })
      if (error) return json({ error: error.message }, 400)
      userId = data.user.id
    } else {
      const { data, error } = await db.auth.admin.inviteUserByEmail(email, { data: { full_name: body.full_name ?? '' }, redirectTo: body.redirect_to })
      if (error) return json({ error: error.message }, 400)
      userId = data.user.id
    }
    // handle_new_user() trigger has created the profile; set type/name and role.
    await db.from('profiles').update({ account_type: accountType, full_name: body.full_name ?? '' }).eq('id', userId)
    const { error: roleErr } = await db.from('user_roles').insert({ user_id: userId, role, granted_by: caller.userId })
    if (roleErr) return json({ error: roleErr.message }, 400)
    if (body.action === 'invite') await db.from('invitations').insert({ email, role, full_name: body.full_name ?? null, invited_by: caller.userId })
    await log(`account.${body.action}`, userId, { email, role, account_type: accountType })
    return json({ ok: true, user_id: userId })
  }

  if (body.action === 'set_password') {
    const password = String(body.password ?? '')
    if (password.length < 10) return json({ error: 'Password must be at least 10 characters' }, 400)
    const { error } = await db.auth.admin.updateUserById(String(body.user_id), { password })
    if (error) return json({ error: error.message }, 400)
    await log('account.set_password', String(body.user_id), {})
    return json({ ok: true })
  }

  return json({ error: 'Unknown action' }, 400)
})
