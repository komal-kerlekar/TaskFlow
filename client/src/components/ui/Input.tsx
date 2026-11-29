import { useId, type InputHTMLAttributes } from 'react'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  hint?: string
  error?: string
}

/**
 * Text input with optional label, hint, and error message.
 * The label is associated via htmlFor/useId, and hints/errors are linked
 * through aria-describedby. Error state also sets aria-invalid.
 */
export function Input({ label, hint, error, id, className, ...props }: InputProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const describedBy = hint || error ? `${inputId}-hint` : undefined

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={inputId} className="text-sm font-medium text-ink">
          {label}
        </label>
      )}
      <input
        id={inputId}
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
        className={`h-9 w-full rounded-md border bg-surface px-3 text-sm text-ink placeholder:text-ink-muted transition-colors duration-150 focus:border-accent-500 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-muted ${
          error ? 'border-danger-600' : 'border-line-control'
        }${className ? ` ${className}` : ''}`}
        {...props}
      />
      {(hint || error) && (
        <p id={`${inputId}-hint`} className={`text-xs ${error ? 'text-danger-700' : 'text-ink-muted'}`}>
          {error ?? hint}
        </p>
      )}
    </div>
  )
}
