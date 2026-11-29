import { ListChecks } from 'lucide-react'
import { Button, EmptyState, PageHeader } from '../components/ui/index.ts'

/** Placeholder tasks page. Tasks and the Kanban board arrive in Phase 7. */
export function TasksPage() {
  return (
    <>
      <PageHeader
        title="Tasks"
        description="Track tasks across your projects."
        actions={<Button disabled>New task</Button>}
      />

      <EmptyState
        icon={<ListChecks aria-hidden className="size-5" />}
        title="No tasks yet"
        description="Tasks and the Kanban board will appear here once they are implemented."
      />
    </>
  )
}
