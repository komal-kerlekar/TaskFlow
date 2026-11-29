import { Search, X } from 'lucide-react'
import { useId, type InputHTMLAttributes } from 'react'

interface SearchInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** Visible-to-screen-readers label. Defaults to "Search". */
  label?: string
  /** When provided (and value is non-empty), a clear button is shown. */
  onClear?: () => void
}

/**
 * Search-style text field with a leading icon and optional clear button.
 * Intended to be controlled: pass `value` + `onChange`.
 */
export function SearchInput({
  label = 'Search',
  placeholder = 'Search',
  onClear,
  value,
  id,
  className,
  ...props
}: SearchInputProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const showClear = onClear !== undefined && typeof value === 'string' && value.length > 0

  return (
    <div className="relative w-full">
      <label htmlFor={inputId} className="sr-only">
        {label}
      </label>
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
      <input
        id={inputId}
        type="text"
        placeholder={placeholder}
        value={value}
        className={`h-9 w-full rounded-md border border-line-control bg-surface text-sm text-ink placeholder:text-ink-muted transition-colors duration-150 focus:border-accent-500 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-muted ${
          showClear ? 'pl-9 pr-9' : 'px-9'
        }${className ? ` ${className}` : ''}`}
        {...props}
      />
      {showClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-muted hover:text-ink"
        >
          <X aria-hidden className="size-3.5" />
        </button>
      )}
    </div>
  )
}
