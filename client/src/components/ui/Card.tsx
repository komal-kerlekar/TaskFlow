import type { HTMLAttributes, ReactNode } from 'react'

interface CardProps extends HTMLAttributes<HTMLDivElement> {}

/** Surface container: border + subtle shadow, standard padding. */
export function Card({ className, ...props }: CardProps) {
  return <div className={`rounded-lg border border-line bg-surface p-5 shadow-card${className ? ` ${className}` : ''}`} {...props} />
}

interface CardHeaderProps {
  title: string
  description?: string
  /** Right-aligned slot for card-level actions. */
  actions?: ReactNode
}

/** Heading block for a Card. Renders an h2 to keep the page outline sane. */
export function CardHeader({ title, description, actions }: CardHeaderProps) {
  return (
    <div className="mb-4 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 className="text-base font-semibold tracking-tight text-ink">{title}</h2>
        {description && <p className="mt-1 text-sm text-ink-secondary">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}
