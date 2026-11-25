import { ShieldAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Card, EmptyState, Spinner } from '../components/ui'
import { useAuth } from './AuthProvider'
import type { Capability } from './permissions'

export function RequireAuth({ children }: { children: ReactNode }) {
  const { loading, session, profile, roles } = useAuth()
  const loc = useLocation()
  if (loading) return <Spinner label="Checking your session…" />
  if (!session) return <Navigate to="/login" replace state={{ from: loc.pathname }} />
  if (profile && profile.status !== 'active') {
    return <Blocked title="Account not active" body="This account has been suspended or disabled. Please contact the Super Administrator." />
  }
  if (profile && roles.length === 0) {
    return <Blocked title="No access assigned yet" body="You are signed in, but no committee role has been assigned to this account. Please ask the Super Administrator to grant access." />
  }
  return <>{children}</>
}

export function RequireCap({ cap, any, children }: { cap?: Capability; any?: Capability[]; children: ReactNode }) {
  const { can } = useAuth()
  const ok = (!cap || can(cap)) && (!any || any.some(can))
  if (!ok) return <Blocked title="Not available for your role" body="You do not have permission to view this page." inline />
  return <>{children}</>
}

/** Render children only when the user has the capability. */
export function Can({ cap, children, fallback = null }: { cap: Capability; children: ReactNode; fallback?: ReactNode }) {
  const { can } = useAuth()
  return <>{can(cap) ? children : fallback}</>
}

function Blocked({ title, body, inline }: { title: string; body: string; inline?: boolean }) {
  const { signOut } = useAuth()
  return (
    <div className={inline ? 'max-w-xl mx-auto py-16 px-4' : 'min-h-screen grid place-items-center app-bg px-4'}>
      <Card className="w-full max-w-md">
        <EmptyState icon={<ShieldAlert className="size-8" />} title={title} body={body}
          action={!inline ? <button className="text-sm underline" onClick={() => void signOut()}>Sign out</button> : undefined} />
      </Card>
    </div>
  )
}
