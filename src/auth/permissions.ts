/**
 * Role → capability map used to SHOW/HIDE UI. This is a convenience only:
 * every capability is enforced again in Postgres (RLS + guarded RPCs).
 */
export type AppRole = 'super_admin' | 'chairperson' | 'treasurer' | 'committee'

export type Capability =
  | 'donation.submit'
  | 'donation.review'            // approve/reject non-financial
  | 'donation.verify_financial'
  | 'finance.view_detail'
  | 'finance.view_summary'
  | 'finance.write'
  | 'finance.authorise'
  | 'finance.audit'
  | 'meeting.manage'
  | 'meeting.view'
  | 'outreach.submit'
  | 'outreach.review'
  | 'document.upload'
  | 'document.manage'
  | 'report.generate'
  | 'report.view'
  | 'members.manage'
  | 'settings.admin'
  | 'wallpaper.manage'
  | 'activity.view'
  | 'directory.manage'

const ALL_MEMBER: Capability[] = [
  'donation.submit', 'meeting.view', 'outreach.submit', 'document.upload', 'report.view', 'finance.view_summary',
]

const MAP: Record<AppRole, Capability[]> = {
  committee: [...ALL_MEMBER],
  treasurer: [...ALL_MEMBER, 'donation.verify_financial', 'finance.view_detail', 'finance.write', 'finance.audit', 'report.generate'],
  chairperson: [...ALL_MEMBER, 'donation.review', 'finance.view_detail', 'finance.authorise', 'meeting.manage',
    'outreach.review', 'document.manage', 'report.generate', 'members.manage', 'activity.view'],
  super_admin: [...ALL_MEMBER, 'donation.review', 'finance.view_detail', 'finance.authorise', 'finance.audit',
    'meeting.manage', 'outreach.review', 'document.manage', 'report.generate', 'members.manage', 'settings.admin',
    'wallpaper.manage', 'activity.view', 'directory.manage'],
}

export function capabilitiesFor(roles: AppRole[]): Set<Capability> {
  const s = new Set<Capability>()
  for (const r of roles) for (const c of MAP[r] ?? []) s.add(c)
  return s
}

export const ROLE_LABEL: Record<AppRole, string> = {
  super_admin: 'Super Administrator',
  chairperson: 'Outreach Chairperson',
  treasurer: 'Treasurer',
  committee: 'Committee Member',
}
