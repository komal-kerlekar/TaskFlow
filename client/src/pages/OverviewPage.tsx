import { Badge, Button, Card, CardHeader, PageHeader, Spinner } from '../components/ui/index.ts'

/**
 * Placeholder overview page. Deliberately contains no sample data:
 * real workspace, project, and task metrics arrive in later phases.
 */
export function OverviewPage() {
  return (
    <>
      <PageHeader
        title="Overview"
        description="A summary of your workspace — task counts, upcoming due dates, and recent activity — will appear here."
        actions={<Button disabled>New project</Button>}
      />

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
