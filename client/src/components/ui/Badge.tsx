import type { ReactNode } from 'react'

export type BadgeVariant = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

const variantClasses: Record<BadgeVariant, string> = {
  neutral: 'border-line bg-surface-muted text-ink-secondary',
  accent: 'border-accent-200 bg-accent-50 text-accent-700',
  success: 'border-success-600/25 bg-success-50 text-success-700',
  warning: 'border-warning-600/25 bg-warning-50 text-warning-700',
  danger: 'border-danger-600/25 bg-danger-50 text-danger-700',
}

interface BadgeProps {
  variant?: BadgeVariant
  children: ReactNode
  className?: string
}

/** Compact status label. Tinted background + matching text, pill shape. */
export function Badge({ variant = 'neutral', children, className }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${variantClasses[variant]}${
        className ? ` ${className}` : ''
      }`}
    >
      {children}
    </span>
  )
}
