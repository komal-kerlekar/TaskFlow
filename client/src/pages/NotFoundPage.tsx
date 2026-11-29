import { ErrorState, LinkButton } from '../components/ui/index.ts'

/** Not-found route. The app shell stays visible so navigation remains possible. */
export function NotFoundPage() {
  return (
    <div className="flex flex-col items-center py-16">
      <ErrorState
        title="404 — Page not found"
        description="The page you are looking for doesn't exist or may have been moved."
        action={<LinkButton to="/">Back to overview</LinkButton>}
      />
    </div>
  )
}
