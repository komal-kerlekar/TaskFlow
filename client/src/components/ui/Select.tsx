import { ChevronDown } from 'lucide-react'
import { useId, type SelectHTMLAttributes } from 'react'

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string
  hint?: string
}

/**
 * Styled native <select>. Native is deliberate: full keyboard and screen
 * reader support for free, no custom listbox to maintain.
 */
export function Select({ label, hint, id, className, children, ...props }: SelectProps) {
  const autoId = useId()
  const selectId = id ?? autoId
  const describedBy = hint ? `${selectId}-hint` : undefined

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={selectId} className="text-sm font-medium text-ink">
          {label}
        </label>
      )}
      <div className="relative">
        <select
          id={selectId}
          aria-describedby={describedBy}
          className={`h-9 w-full appearance-none rounded-md border border-line-control bg-surface pl-3 pr-9 text-sm text-ink transition-colors duration-150 focus:border-accent-500 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-muted ${
            className ?? ''
          }`}
          {...props}
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
        />
      </div>
      {hint && (
        <p id={`${selectId}-hint`} className="text-xs text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  )
}
