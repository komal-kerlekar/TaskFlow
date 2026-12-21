import { useEffect } from 'react'
import { Button, ErrorState, Spinner } from './components/ui/index.ts'
import { AppRouter } from './app/router.tsx'
import { restoreSession } from './store/authSlice.ts'
import { useAppDispatch, useAppSelector } from './store/hooks.ts'

/**
 * App root.
 *
 * Before any route renders, the session is restored from the server-side
 * cookie (GET /auth/me). The thunk's single-flight condition guard means
 * StrictMode's double-mount still produces exactly one request. Until the
 * restore settles the visitor sees a spinner; a failed restore shows a
 * full-page error with a Retry button (D4). Routes render only once the
 * outcome is known.
 */
function App() {
  const dispatch = useAppDispatch()
  const restoreStatus = useAppSelector((state) => state.auth.restoreStatus)

  useEffect(() => {
    // Guarded inside restoreSession: only runs for idle (first boot) or
    // failed (Retry) — pending/succeeded dispatches are ignored there.
    void dispatch(restoreSession())
  }, [dispatch])

  if (restoreStatus === 'idle' || restoreStatus === 'pending') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas">
        <Spinner label="Restoring your session…" />
      </div>
    )
  }

  if (restoreStatus === 'failed') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas px-4">
        <div className="w-full max-w-md">
          <ErrorState
            title="Couldn't restore your session"
            description="We couldn't reach TaskFlow to check whether you're signed in. Check your connection, then try again."
            action={<Button onClick={() => void dispatch(restoreSession())}>Try again</Button>}
          />
        </div>
      </div>
    )
  }

  return <AppRouter />
}

export default App
