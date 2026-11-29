import { FolderKanban } from 'lucide-react'
import { Button, EmptyState, PageHeader, SearchInput } from '../components/ui/index.ts'

/**
 * Placeholder projects page. Project CRUD, search, and filtering are
 * Phases 6–7; controls are visibly disabled until then.
 */
export function ProjectsPage() {
  return (
    <>
      <PageHeader
        title="Projects"
        description="Create and manage projects for your workspace."
        actions={<Button disabled>New project</Button>}
      />

      <div className="mb-6 max-w-md">
        <SearchInput disabled label="Search projects" placeholder="Search projects" />
        <p className="mt-1.5 text-xs text-ink-muted">Search arrives with projects (Phase 6).</p>
      </div>

      <EmptyState
        icon={<FolderKanban aria-hidden className="size-5" />}
        title="No projects yet"
        description="Projects will appear here once workspaces and projects are implemented."
      />
    </>
  )
}
