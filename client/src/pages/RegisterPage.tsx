import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { GoogleSignInButton } from '../components/auth/GoogleSignInButton.tsx'
import { Button, Card, Input } from '../components/ui/index.ts'
import { register } from '../store/authSlice.ts'
import { useAppDispatch } from '../store/hooks.ts'
import { describeAuthError, validateRegisterForm, type FieldErrors } from './authForm.ts'

/**
 * Registration page (Milestone 3 Phase 4).
 *
 * Same shape as the sign-in page: all form state is local, the password
 * exists only here (redacted from DevTools action logs by the store's
 * action sanitizer), and on success RedirectIfAuthenticated sends the new
 * account holder to the preserved `from` location, falling back to `/`.
 */

/** Field order used when moving focus to the first invalid input. */
function focusFirstInvalid(errors: FieldErrors): void {
  if (errors.displayName !== undefined) {
    document.getElementById('register-display-name')?.focus()
    return
  }
  if (errors.email !== undefined) {
    document.getElementById('register-email')?.focus()
    return
  }
  if (errors.password !== undefined) {
    document.getElementById('register-password')?.focus()
  }
}

export function RegisterPage() {
  const dispatch = useAppDispatch()
  const [values, setValues] = useState({ displayName: '', email: '', password: '' })
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  function updateField(field: 'displayName' | 'email' | 'password', value: string): void {
    setValues((current) => ({ ...current, [field]: value }))
    // Drop this field's error while typing; full validation re-runs on submit.
    setFieldErrors((current) => ({ ...current, [field]: undefined }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    // The button is disabled while pending; this guard is belt-and-braces
    // against a double submit racing the state update.
    if (isSubmitting) return

    const errors = validateRegisterForm(values)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      focusFirstInvalid(errors)
      return
    }

    setFormError(null)
    setIsSubmitting(true)

    const result = await dispatch(register(values))
    if (register.rejected.match(result)) {
      const display = describeAuthError(result.payload)
      setFieldErrors(display.fieldErrors)
      setFormError(display.formError)
      if (Object.keys(display.fieldErrors).length > 0) focusFirstInvalid(display.fieldErrors)
      setIsSubmitting(false)
    }
    // On success RedirectIfAuthenticated navigates away; the button stays in
    // its submitting state until this component unmounts.
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-12">
      <Card className="w-full max-w-md">
        <h1 className="text-lg font-semibold tracking-tight text-ink">Create account</h1>
        <p className="mt-1 text-sm text-ink-secondary">Set up your TaskFlow account to get started.</p>

        {formError !== null && (
          <div
            role="alert"
            className="mt-4 rounded-md border border-danger-600 bg-danger-50 px-3 py-2 text-sm text-danger-700"
          >
            {formError}
          </div>
        )}

        <form noValidate onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
          <Input
            id="register-display-name"
            label="Display name"
            autoComplete="name"
            required
            value={values.displayName}
            onChange={(event) => updateField('displayName', event.target.value)}
            error={fieldErrors.displayName}
          />
          <Input
            id="register-email"
            label="Email"
            type="email"
            autoComplete="email"
            required
            value={values.email}
            onChange={(event) => updateField('email', event.target.value)}
            error={fieldErrors.email}
          />
          <Input
            id="register-password"
            label="Password"
            type="password"
            autoComplete="new-password"
            hint="At least 8 characters."
            required
            value={values.password}
            onChange={(event) => updateField('password', event.target.value)}
            error={fieldErrors.password}
          />
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Creating account…' : 'Create account'}
          </Button>
        </form>

        <GoogleSignInButton />

        <p className="mt-4 text-center text-sm text-ink-secondary">
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-accent-600 hover:text-accent-700">
            Sign in
          </Link>
        </p>
      </Card>
    </div>
  )
}
