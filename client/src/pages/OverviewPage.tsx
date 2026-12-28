import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Badge, Button, Card, CardHeader, PageHeader, Spinner } from '../components/ui/index.ts'
import { readOAuthResult, type OAuthResult } from './oauthResult.ts'

/**
 * Placeholder overview page. Deliberately contains no sample data:
 * real workspace, project, and task metrics arrive in later phases.
 *
 * OAuth landing results (Milestone 4.4) surface here: signed-in visitors
 * return to `/` with `?linked=1` after a successful account link or one of
 * the five fixed `?auth=` failure codes — shown once, then consumed.
 */
export function OverviewPage() {
  const location = useLocation()
  const navigate = useNavigate()
  // OAuth landing results (M4.4): captured on first render — the fixed
  // message shows once, then the effect below consumes the parameters.
  // Deriving the value here keeps state updates out of the effect.
  const [notice] = useState<OAuthResult>(() => readOAuthResult(location.search))

  // Consume the carrier parameters once: a refresh must not replay the
  // message. Unknown codes produce nothing and are left alone.
  useEffect(() => {
    if (readOAuthResult(location.search) === null) return
    navigate({ pathname: location.pathname }, { replace: true })
  }, [location, navigate])

  return (
    <>
      <PageHeader
        title="Overview"
        description="A summary of your workspace — task counts, upcoming due dates, and recent activity — will appear here."
        actions={<Button disabled>New project</Button>}
      />

      {notice !== null && notice.kind === 'error' && (
        <div
          role="alert"
          className="mb-4 rounded-md border border-danger-600 bg-danger-50 px-3 py-2 text-sm text-danger-700"
        >
          {notice.message}
        </div>
      )}
      {notice !== null && notice.kind === 'linked' && (
        <div
          role="status"
          className="mb-4 rounded-md border border-success-600/25 bg-success-50 px-3 py-2 text-sm text-success-700"
        >
          {notice.message}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader title="About this page" description="What will live here" />
          <p className="text-sm text-ink-secondary">
            Once workspaces, projects, and tasks are implemented, this page will show progress at a glance. This
            placeholder contains no sample data by design — nothing here is fake.
          </p>
        </Card>

        <Card>
          <CardHeader
            title="UI foundations"
            description="Reference styles used across the app. Try tabbing through them to see focus states."
          />
          <div className="flex flex-col gap-4">
            <div>
              <p className="mb-2 text-xs font-medium text-ink-muted">Buttons</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm">Primary</Button>
                <Button size="sm" variant="secondary">
                  Secondary
                </Button>
                <Button size="sm" variant="ghost">
                  Ghost
                </Button>
                <Button size="sm" variant="danger">
                  Danger
                </Button>
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-ink-muted">Badges</p>
              <div className="flex flex-wrap gap-2">
                <Badge>Neutral</Badge>
                <Badge variant="accent">Accent</Badge>
                <Badge variant="success">Success</Badge>
                <Badge variant="warning">Warning</Badge>
                <Badge variant="danger">Error</Badge>
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-ink-muted">Loading</p>
              <Spinner />
            </div>
          </div>
        </Card>
      </div>
    </>
  )
}
