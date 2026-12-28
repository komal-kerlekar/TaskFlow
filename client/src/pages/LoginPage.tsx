import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { GoogleSignInButton } from '../components/auth/GoogleSignInButton.tsx'
import { Button, Card, Input } from '../components/ui/index.ts'
import { login } from '../store/authSlice.ts'
import { useAppDispatch } from '../store/hooks.ts'
import { describeAuthError, validateLoginForm, type FieldErrors } from './authForm.ts'
import { readOAuthResult } from './oauthResult.ts'

/**
 * Sign-in page (Milestone 3 Phase 4).
 *
 * All form state is local: values, field errors, the form-level error and
 * the submitting flag never enter Redux, and the password exists only here
 * (it travels in the thunk argument, which the DevTools action sanitizer
 * redacts from any log). On success the user lands in Redux and the route's
 * RedirectIfAuthenticated sends the visitor to the preserved `from`
 * location, falling back to `/`.
 */

/** Field order used when moving focus to the first invalid input. */
function focusFirstInvalid(errors: FieldErrors): void {
  if (errors.email !== undefined) {
    document.getElementById('login-email')?.focus()
    return
  }
  if (errors.password !== undefined) {
    document.getElementById('login-password')?.focus()
  }
}

export function LoginPage() {
  const dispatch = useAppDispatch()
  const location = useLocation()
  const navigate = useNavigate()
  const [values, setValues] = useState({ email: '', password: '' })
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  // OAuth results (M4.4): capture the fixed failure message on first
  // render — deriving it here keeps state updates out of effects.
  const [formError, setFormError] = useState<string | null>(() => {
    const landing = readOAuthResult(location.search)
    return landing !== null && landing.kind === 'error' ? landing.message : null
  })
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Consume the carrier parameters once: a refresh must not replay the
  // message, and the parameters must not travel on as the post-sign-in
  // deep link (this replace drops the location state too, whose `from`
  // for an OAuth landing is only ever the carrier of these parameters).
  useEffect(() => {
    if (readOAuthResult(location.search) === null) return
    navigate({ pathname: location.pathname }, { replace: true })
  }, [location, navigate])

  function updateField(field: 'email' | 'password', value: string): void {
    setValues((current) => ({ ...current, [field]: value }))
    // Drop this field's error while typing; full validation re-runs on submit.
    setFieldErrors((current) => ({ ...current, [field]: undefined }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    // The button is disabled while pending; this guard is belt-and-braces
    // against a double submit racing the state update.
    if (isSubmitting) return

    const errors = validateLoginForm(values)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      focusFirstInvalid(errors)
      return
    }

    setFormError(null)
    setIsSubmitting(true)

    const result = await dispatch(login(values))
    if (login.rejected.match(result)) {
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
        <h1 className="text-lg font-semibold tracking-tight text-ink">Sign in</h1>
        <p className="mt-1 text-sm text-ink-secondary">Enter your credentials to continue to TaskFlow.</p>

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
            id="login-email"
            label="Email"
            type="email"
            autoComplete="email"
            required
            value={values.email}
            onChange={(event) => updateField('email', event.target.value)}
            error={fieldErrors.email}
          />
          <Input
            id="login-password"
            label="Password"
            type="password"
            autoComplete="current-password"
            required
            value={values.password}
            onChange={(event) => updateField('password', event.target.value)}
            error={fieldErrors.password}
          />
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>

        <GoogleSignInButton />

        <p className="mt-4 text-center text-sm text-ink-secondary">
          Don't have an account?{' '}
          <Link to="/register" className="font-medium text-accent-600 hover:text-accent-700">
            Create account
          </Link>
        </p>
      </Card>
    </div>
  )
}
