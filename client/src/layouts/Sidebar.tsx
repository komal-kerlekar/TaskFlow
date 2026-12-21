import { FolderKanban, LayoutDashboard, ListChecks, LogOut, Settings, SquareKanban } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { Button } from '../components/ui/index.ts'
import { logout } from '../store/authSlice.ts'
import { useAppDispatch, useAppSelector } from '../store/hooks.ts'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  /** Exact match only — used for the index route. */
  end?: boolean
}

const navItems: NavItem[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/tasks', label: 'Tasks', icon: ListChecks },
  { to: '/settings', label: 'Settings', icon: Settings },
]

interface SidebarProps {
  className?: string
  /** Slot for contextual buttons (the mobile drawer puts its close button here). */
  actions?: ReactNode
  /** Called when a nav link is clicked (the drawer closes itself). */
  onNavigate?: () => void
}

/** Identity avatar initials: first letter of up to two words ("Ada Lovelace" → "AL"). */
function initialsFor(displayName: string): string {
  const [first = '', second = ''] = displayName.trim().split(/\s+/)
  return `${first.charAt(0)}${second.charAt(0)}`.toUpperCase()
}

/**
 * Primary navigation. Rendered statically on desktop and inside the
 * mobile drawer — same markup, same behaviour, so the identity block and
 * sign-out below work identically in both.
 */
export function Sidebar({ className, actions, onNavigate }: SidebarProps) {
  const dispatch = useAppDispatch()
  const user = useAppSelector((state) => state.auth.user)
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState<string | null>(null)

  async function handleLogout(): Promise<void> {
    // The button is disabled while pending; this guard is belt-and-braces
    // against a double click racing the state update.
    if (isLoggingOut) return
    setLogoutError(null)
    setIsLoggingOut(true)

    const result = await dispatch(logout())
    if (logout.rejected.match(result)) {
      const status = result.payload?.status
      // D5: 401/403 mean the session is already gone — the slice cleared
      // the user, RequireAuth is redirecting to /login, so show nothing.
      if (status === 401 || status === 403) return
      // network / 5xx: the session's fate is unknown — keep the user
      // signed in (D5) and report the failure here instead. The server's
      // 5xx body is not user-facing (raw message in dev), so the message
      // is deliberately client-side.
      setLogoutError(
        status === undefined
          ? "We couldn't reach TaskFlow. Check your connection and try again."
          : 'Something went wrong. Please try again.',
      )
      setIsLoggingOut(false)
    }
    // On success the slice cleared the user and RequireAuth redirects;
    // the button stays in its signing-out state until this unmounts.
  }

  return (
    <div className={`flex h-full flex-col bg-surface${className ? ` ${className}` : ''}`}>
      <div className="flex h-14 items-center justify-between border-b border-line px-4">
        <span className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-md bg-accent-600 text-white">
            <SquareKanban aria-hidden className="size-4" />
          </span>
          <span className="text-sm font-semibold tracking-tight text-ink">TaskFlow</span>
        </span>
        {actions}
      </div>

      <nav aria-label="Primary" className="flex-1 space-y-1 p-3">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150 ${
                isActive
                  ? 'bg-surface-muted font-medium text-ink'
                  : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
              }`
            }
          >
            <item.icon aria-hidden className="size-4 shrink-0" />
            {item.label}
          </NavLink>
        ))}
      </nav>

      {/*
       * Identity + sign out (Milestone 3 Phase 5). RequireAuth guarantees a
       * signed-in user here; the guard keeps TypeScript honest.
       */}
      {user !== null && (
        <div className="border-t border-line p-3">
          <div className="flex items-center gap-3 px-2 py-1.5">
            <span
              aria-hidden
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-50 text-xs font-semibold text-accent-700"
            >
              {initialsFor(user.displayName)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-ink">{user.displayName}</p>
              <p className="truncate text-xs text-ink-muted">{user.email}</p>
            </div>
          </div>

          {logoutError !== null && (
            <p
              role="alert"
              className="mt-2 rounded-md border border-danger-600 bg-danger-50 px-2 py-1.5 text-xs text-danger-700"
            >
              {logoutError}
            </p>
          )}

          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="mt-2 w-full"
            onClick={() => void handleLogout()}
            disabled={isLoggingOut}
          >
            <LogOut aria-hidden className="size-4" />
            {isLoggingOut ? 'Signing out…' : 'Sign out'}
          </Button>
        </div>
      )}
    </div>
  )
}
