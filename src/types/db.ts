import type { AppRole } from '../auth/permissions'

export type ReviewStatus = 'pending' | 'under_review' | 'approved' | 'rejected'
export type FinStatus = 'pending' | 'verified' | 'rejected'
export type FinEntryType = 'contribution' | 'expenditure' | 'reversal' | 'adjustment'
export type PaymentMethod = 'cash' | 'bank_transfer' | 'eft' | 'card' | 'mobile_money' | 'cheque' | 'online_gateway' | 'other'
export const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'bank_transfer', 'eft', 'card', 'mobile_money', 'cheque', 'online_gateway', 'other']

export interface Profile {
  id: string
  full_name: string
  email: string | null
  phone: string | null
  account_type: 'individual' | 'shared'
  status: 'active' | 'suspended' | 'disabled'
  created_at: string
}

export interface UserRole { id: string; user_id: string; role: AppRole }

export interface Category { id: string; name: string; kind?: 'financial' | 'non_financial' | null; direction?: 'income' | 'expense'; is_active: boolean; sort_order: number; default_visibility?: DocVisibility }

export interface Donation {
  id: string
  reference: string
  kind: 'financial' | 'non_financial'
  title: string
  description: string | null
  donor_name: string | null
  donor_organisation: string | null
  donor_email: string | null
  donor_phone: string | null
  donor_is_anonymous: boolean
  date_received: string | null
  category_id: string | null
  quantity: number | null
  unit: string | null
  estimated_value: number | null
  amount: number | null
  payment_method: string | null
  intended_purpose: string | null
  delivery_arrangement: string | null
  notes: string | null
  status: ReviewStatus
  source: 'committee' | 'public_portal' | 'staff'
  submitter_name: string | null
  submitted_by: string | null
  outreach_activity_id: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  review_note: string | null
  created_at: string
  donation_categories?: { name: string } | null
  donation_photos?: Photo[]
}

export interface Photo { id: string; storage_path: string; bucket?: string; caption: string | null; is_cover: boolean; created_at: string; deleted_at?: string | null }
export interface FileRow { id: string; storage_path: string; file_name: string; mime_type: string | null; size_bytes: number | null; created_at: string; deleted_at?: string | null }

export interface FinTransaction {
  id: string
  reference: string
  entry_type: FinEntryType
  direction: 1 | -1
  amount: number
  transaction_date: string
  category_id: string | null
  description: string
  counterparty: string | null
  payment_method: PaymentMethod
  bank_reference: string | null
  receipt_number: string | null
  donation_id: string | null
  related_transaction_id: string | null
  reversed_by_id: string | null
  status: FinStatus
  requires_authorisation: boolean
  authorised_by: string | null
  authorised_at: string | null
  authorised_by_name: string | null
  recorded_by: string | null
  verified_by: string | null
  verified_at: string | null
  rejection_reason: string | null
  notes: string | null
  created_at: string
  voided_at: string | null
  financial_categories?: { name: string } | null
}

export interface FinAuditLog {
  id: string
  transaction_id: string
  action: string
  old_values: Record<string, unknown> | null
  new_values: Record<string, unknown> | null
  changed_fields: string[] | null
  reason: string | null
  adjustment_id: string | null
  actor_id: string | null
  created_at: string
}

export interface FinSummary {
  period_start: string
  period_end: string
  opening_balance: number
  total_contributions: number
  total_expenditure: number
  adjustments_net: number
  closing_balance: number
  pending_count: number
  contribution_breakdown: { category: string; total: number }[]
  expenditure_breakdown: { category: string; total: number }[]
  monthly: { month: string; income: number; expenditure: number; adjustments: number }[]
}

export interface DashboardStats {
  today: string
  period: string
  finance_visible: boolean
  finance_period: FinSummary | null
  finance_all_time: { total_contributions: number; total_expenditure: number; adjustments_net: number; balance: number; trend: FinSummary['monthly'] } | null
  donations_total: number
  donations_non_financial_value: number
  pending_donations: number
  pending_financial: number | null
  pending_activities: number
  pending_documents: number
  upcoming_meetings: number
  activities_total: number
}

export type MeetingStatus = 'scheduled' | 'rescheduled' | 'held' | 'cancelled'
export interface Meeting {
  id: string
  title: string
  description: string | null
  meeting_type: string
  location: string | null
  online_link: string | null
  starts_at: string
  ends_at: string | null
  status: MeetingStatus
  original_starts_at: string | null
  cancel_reason: string | null
  reminders_enabled: boolean
  created_at: string
}

export interface CommitteeMember { id: string; full_name: string; position: string | null; email: string | null; phone: string | null; whatsapp: string | null; is_active: boolean; joined_on: string | null; notes: string | null }

export interface OutreachActivity {
  id: string
  reference: string
  name: string
  description: string | null
  activity_date: string
  end_date: string | null
  location: string | null
  organising_members: string | null
  resources_used: string | null
  beneficiaries_count: number | null
  outcomes: string | null
  notes: string | null
  status: ReviewStatus
  submitter_name: string | null
  submitted_by: string | null
  review_note: string | null
  created_at: string
  outreach_activity_photos?: Photo[]
}

export type DocVisibility = 'committee' | 'leadership' | 'finance'
export interface DocumentRow extends FileRow {
  title: string
  description: string | null
  category_id: string | null
  visibility: DocVisibility
  document_date: string | null
  version: number
  supersedes_id: string | null
  is_current: boolean
  status: ReviewStatus
  uploaded_by: string | null
  submitter_name: string | null
  document_categories?: { name: string } | null
}

export interface ReportArchive {
  id: string
  title: string
  period_type: 'monthly' | 'quarterly' | 'annual' | 'custom'
  scope: 'comprehensive' | 'financial' | 'donations' | 'outreach' | 'meetings'
  period_start: string
  period_end: string
  snapshot: ReportData
  narrative: ReportNarrative
  pdf_path: string | null
  status: 'draft' | 'published' | 'archived'
  generated_at: string
  published_at: string | null
}

export interface ReportNarrative { highlights?: string; developments?: string; outstanding?: string; recommendations?: string }

export interface ReportData {
  period_start: string
  period_end: string
  scope: string
  generated_at: string
  financial?: FinSummary
  adjustments?: { reference: string; date: string; description: string; amount: number }[]
  donations?: {
    financial_count: number; financial_total: number; non_financial_count: number; non_financial_estimated_value: number
    items: { reference: string; title: string; kind: string; date: string; donor: string; category: string | null; quantity: number | null; unit: string | null; estimated_value: number | null; amount: number | null; photo_count: number; cover_photo: { bucket: string; path: string } | null }[]
  }
  outreach?: { reference: string; name: string; date: string; location: string | null; outcomes: string | null; beneficiaries: number | null; participants: number; photo_count: number; cover_photo: string | null }[]
  meetings?: { scheduled: number; held: number; cancelled: number; items: { title: string; starts_at: string; status: string; location: string | null; present: number; apologies: number; resolutions: string | null; minutes_approved: boolean }[] }
  outstanding?: { pending_donations: number; pending_financial: number; pending_activities: number }
}

export interface Wallpaper {
  id: string
  storage_path: string
  mobile_path: string | null
  file_name: string
  mime_type: string
  width: number | null
  height: number | null
  size_bytes: number | null
  position_x: number
  position_y: number
  brightness: number
  overlay_light: number
  overlay_dark: number
  blur_px: number
  is_published: boolean
  published_at: string | null
  created_at: string
  deleted_at: string | null
}

export interface LoginWallpaper {
  id: string
  storage_path: string
  mobile_path: string | null
  file_name: string
  width: number | null
  height: number | null
  size_bytes: number | null
  sort_order: number
  is_active: boolean
  position_x: number
  position_y: number
  brightness: number
  overlay_light: number
  overlay_dark: number
  created_at: string
  deleted_at: string | null
}

export interface GeneralSettings { church_name: string; repository_name: string; short_name: string; currency: string; currency_symbol: string; timezone: string; contact_email: string; contact_phone: string; address: string; logo_path: string | null }
export interface AppearanceSettings { default_theme: 'light' | 'dark' | 'system'; accent_color: string; nav_style: string; glass_intensity: string }
