import { lazy, Suspense, type ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { RequireAuth, RequireCap } from './auth/guards'
import { AppShell } from './components/layout/AppShell'
import { Card, Spinner } from './components/ui'
import { supabaseConfigured } from './lib/supabase'

const Login = lazy(() => import('./pages/Login'))
const ResetPassword = lazy(() => import('./pages/ResetPassword'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Donations = lazy(() => import('./pages/Donations'))
const DonationDetail = lazy(() => import('./pages/DonationDetail'))
const DonationForm = lazy(() => import('./pages/DonationForm'))
const Finance = lazy(() => import('./pages/Finance'))
const TransactionDetail = lazy(() => import('./pages/TransactionDetail'))
const Approvals = lazy(() => import('./pages/Approvals'))
const Meetings = lazy(() => import('./pages/Meetings'))
const MeetingDetail = lazy(() => import('./pages/MeetingDetail'))
const Outreach = lazy(() => import('./pages/Outreach'))
const OutreachDetail = lazy(() => import('./pages/OutreachDetail'))
const OutreachForm = lazy(() => import('./pages/OutreachForm'))
const Documents = lazy(() => import('./pages/Documents'))
const Directory = lazy(() => import('./pages/Directory'))
const Reports = lazy(() => import('./pages/Reports'))
const ReportView = lazy(() => import('./pages/ReportView'))
const Settings = lazy(() => import('./pages/settings/Settings'))
const Donate = lazy(() => import('./pages/public/Donate'))
const DonationStatus = lazy(() => import('./pages/public/DonationStatus'))

function NotConfigured() {
  return (
    <div className="min-h-screen grid place-items-center app-bg p-4">
      <Card className="max-w-lg p-6">
        <h1 className="text-lg font-semibold">Supabase is not configured</h1>
        <p className="text-sm mt-2 text-navy-600 dark:text-navy-200">
          Create <code>.env.local</code> with <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>
          (see ENVIRONMENT_SETUP.md), then rebuild.
        </p>
      </Card>
    </div>
  )
}

const P = ({ children }: { children: ReactNode }) => <RequireAuth>{children}</RequireAuth>

export default function App() {
  if (!supabaseConfigured) return <NotConfigured />
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        {/* Public */}
        <Route path="/login" element={<Login />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/donate" element={<Donate />} />
        <Route path="/donate/status" element={<DonationStatus />} />

        {/* Private repository */}
        <Route element={<P><AppShell /></P>}>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/donations" element={<Donations />} />
          <Route path="/donations/new" element={<RequireCap cap="donation.submit"><DonationForm /></RequireCap>} />
          <Route path="/donations/:id" element={<DonationDetail />} />
          <Route path="/donations/:id/edit" element={<DonationForm />} />
          <Route path="/finance" element={<RequireCap cap="finance.view_detail"><Finance /></RequireCap>} />
          <Route path="/finance/:id" element={<RequireCap cap="finance.view_detail"><TransactionDetail /></RequireCap>} />
          <Route path="/approvals" element={<RequireCap any={['donation.review', 'donation.verify_financial', 'outreach.review']}><Approvals /></RequireCap>} />
          <Route path="/meetings" element={<Meetings />} />
          <Route path="/meetings/:id" element={<MeetingDetail />} />
          <Route path="/outreach" element={<Outreach />} />
          <Route path="/outreach/new" element={<OutreachForm />} />
          <Route path="/outreach/:id" element={<OutreachDetail />} />
          <Route path="/outreach/:id/edit" element={<OutreachForm />} />
          <Route path="/documents" element={<Documents />} />
          <Route path="/directory" element={<Directory />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/reports/:id" element={<ReportView />} />
          <Route path="/settings/*" element={<Settings />} />
        </Route>
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </Suspense>
  )
}
