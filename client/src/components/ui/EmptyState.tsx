import type { ReactNode } from 'react'

interface EmptyStateProps {
  /** Decorative icon, e.g. <FolderKanban aria-hidden className="size-5" /> */
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
}

/** Shown when a list or view has nothing to display yet. */
export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
      {icon && (
        <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-surface-muted text-ink-muted">
          <span aria-hidden>{icon}</span>
        </div>
      )}
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {description && <p className="mt-1 max-w-md text-sm text-ink-secondary">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
