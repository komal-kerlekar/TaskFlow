import { useId, type InputHTMLAttributes } from 'react'

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string
  hint?: string
}

/**
 * Native checkbox with a visible label (implicit association via wrapping
 * htmlFor) and optional hint. The accent color token styles the checkmark.
 */
export function Checkbox({ label, hint, id, className, disabled, ...props }: CheckboxProps) {
  const autoId = useId()
  const checkboxId = id ?? autoId
  const describedBy = hint ? `${checkboxId}-hint` : undefined

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-2">
        <input
          id={checkboxId}
          type="checkbox"
          aria-describedby={describedBy}
          disabled={disabled}
          className={`mt-0.5 size-4 shrink-0 rounded border-line-control accent-accent-600${className ? ` ${className}` : ''}`}
          {...props}
        />
        <label htmlFor={checkboxId} className={`text-sm ${disabled ? 'text-ink-muted' : 'text-ink'}`}>
          {label}
        </label>
      </div>
      {hint && (
        <p id={`${checkboxId}-hint`} className="text-xs text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  )
}
