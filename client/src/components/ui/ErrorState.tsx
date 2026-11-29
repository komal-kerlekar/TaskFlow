import { CircleAlert } from 'lucide-react'
import type { ReactNode } from 'react'

interface ErrorStateProps {
  title: string
  description?: string
  /** Recovery action, e.g. a retry button or "back" link. */
  action?: ReactNode
}

/** Shown when something failed or a page/section could not be loaded. */
export function ErrorState({ title, description, action }: ErrorStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-line bg-surface px-6 py-12 text-center">
      <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-danger-50 text-danger-600">
        <CircleAlert aria-hidden className="size-5" />
      </div>
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {description && <p className="mt-1 max-w-md text-sm text-ink-secondary">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
