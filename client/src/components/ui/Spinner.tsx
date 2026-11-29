import { LoaderCircle } from 'lucide-react'

interface SpinnerProps {
  /** Read by screen readers via role="status"; also visible. */
  label?: string
  className?: string
}

/**
 * Loading indicator. role="status" announces the label politely when it
 * appears. Animation is neutralised for reduced-motion users by the
 * global rule in index.css.
 */
export function Spinner({ label = 'Loading...', className }: SpinnerProps) {
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-2 text-sm text-ink-secondary${className ? ` ${className}` : ''}`}
    >
      <LoaderCircle aria-hidden className="size-4 animate-spin" />
      {label}
    </span>
  )
}
