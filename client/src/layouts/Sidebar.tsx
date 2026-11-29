import { FolderKanban, LayoutDashboard, ListChecks, Settings, SquareKanban } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'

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

/**
 * Primary navigation. Rendered statically on desktop and inside the
 * mobile drawer — same markup, same behaviour.
 */
export function Sidebar({ className, actions, onNavigate }: SidebarProps) {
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
    </div>
  )
}
