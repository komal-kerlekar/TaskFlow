import { Button, Card, CardHeader, Checkbox, Input, PageHeader, Select } from '../components/ui/index.ts'

/**
 * Placeholder settings page. Controls are intentionally disabled and
 * empty — there is no account or saved preference yet.
 */
export function SettingsPage() {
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
