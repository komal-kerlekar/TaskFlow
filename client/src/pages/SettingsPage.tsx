import { useEffect, useState, type FormEvent } from 'react'
import { startGoogleLink } from '../services/authApi.ts'
import { navigateAway } from '../services/navigate.ts'
import { Badge, Button, Card, CardHeader, Checkbox, Input, PageHeader, Select } from '../components/ui/index.ts'
import { toAuthError } from '../store/authSlice.ts'
import { useAppSelector } from '../store/hooks.ts'
import { describeAuthError, validatePasswordField } from './authForm.ts'

/**
 * Settings page. Profile and Preferences remain disabled placeholders —
 * account editing is not part of the MVP (Milestone 4.4).
 *
 * The Google account card is live: the linked state comes from
 * `SafeUser.googleId` in Redux, and linking runs the password-gated flow —
 * confirm the current password, POST /auth/google/link (XHR variant), then
 * a full-page navigation to Google's consent screen. There is no unlinking
 * yet (deferred). The password never leaves component state.
 */
export function SettingsPage() {
  const user = useAppSelector((state) => state.auth.user)
  const [promptOpen, setPromptOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Move focus into the password field when the prompt opens so the flow
  // can continue entirely by keyboard.
  useEffect(() => {
    if (promptOpen) document.getElementById('settings-google-password')?.focus()
  }, [promptOpen])

  if (user === null) {
    // Unreachable: RequireAuth guards this route. Keeps the type honest.
    return null
  }

  const isLinked = typeof user.googleId === 'string'

  function resetPrompt(): void {
    setPromptOpen(false)
    setPassword('')
    setFieldError(null)
    setFormError(null)
  }

  async function handleLinkSubmit(event: FormEvent): Promise<void> {
    event.preventDefault()
    const localError = validatePasswordField(password)
    if (localError !== undefined) {
      setFieldError(localError)
      return
    }
    setFieldError(null)
    setFormError(null)
    setIsSubmitting(true)
    try {
      const result = await startGoogleLink(password)
      // Full-page navigation to Google with the URL the start returned
      // (the XHR variant of what the browser's own 302 would carry). This
      // page unmounts, so the submitting state needs no reset on success.
      navigateAway(result.authorizationUrl)
    } catch (error: unknown) {
      const display = describeAuthError(toAuthError(error))
      setFieldError(display.fieldErrors.password ?? null)
      setFormError(display.formError)
      setIsSubmitting(false)
    }
  }

  return (
    <>
      <PageHeader title="Settings" description="Manage your account and preferences." />

      <div className="flex max-w-2xl flex-col gap-4">
        <Card>
          <CardHeader title="Profile" description="Account details arrive with authentication (Phase 3)." />
          <div className="flex flex-col gap-4">
            <Input label="Display name" placeholder="Not available yet" disabled />
            <Input label="Email" placeholder="Not available yet" disabled />
            <div>
              <Button disabled>Save changes</Button>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Google account"
            description={
              isLinked
                ? `You can sign in with Google using ${user.email}.`
                : 'Link your Google account to sign in without a password.'
            }
            actions={isLinked ? <Badge variant="success">Linked</Badge> : undefined}
          />
          {!isLinked && !promptOpen && (
            <div>
              <Button variant="secondary" onClick={() => setPromptOpen(true)}>
                Link Google account
              </Button>
            </div>
          )}
          {!isLinked && promptOpen && (
            <form onSubmit={handleLinkSubmit} className="flex flex-col gap-4">
              {formError !== null && (
                <div
                  role="alert"
                  className="rounded-md border border-danger-600 bg-danger-50 px-3 py-2 text-sm text-danger-700"
                >
                  {formError}
                </div>
              )}
              <Input
                id="settings-google-password"
                type="password"
                label="Confirm your password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                error={fieldError ?? undefined}
              />
              <div className="flex gap-2">
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? 'Linking…' : 'Link account'}
                </Button>
                <Button variant="ghost" onClick={resetPrompt} disabled={isSubmitting}>
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </Card>

        <Card>
          <CardHeader title="Preferences" description="How TaskFlow looks and notifies you." />
          <div className="flex flex-col gap-4">
            <Select label="Theme" hint="Light theme only for now — a dark theme is deferred." defaultValue="light">
              <option value="light">Light</option>
              <option value="dark" disabled>
                Dark (planned)
              </option>
            </Select>
            <Checkbox label="Email notifications" hint="Deferred — notifications are not part of the initial MVP." disabled />
          </div>
        </Card>
      </div>
    </>
  )
}
