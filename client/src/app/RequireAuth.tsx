import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAppSelector } from '../store/hooks.ts'

/**
 * Route guard for the protected area (everything inside the app shell).
 *
 * The session has already been restored by the time routes render (App
 * gates on restoreStatus), so a null user here means definitively signed
 * out. The attempted URL travels in `location.state.from` so the login
 * page can send the visitor back after signing in — deep links survive
 * the redirect.
 */
export function RequireAuth() {
  const user = useAppSelector((state) => state.auth.user)
  const location = useLocation()

  if (user === null) {
    // OAuth outcomes (M4.4) arrive as query parameters on `/`; carry them
    // to the sign-in page so its message can show there. The attempted
    // URL still travels in `location.state.from` for the post-sign-in
    // return — LoginPage consumes that copy when it displays the message,
    // so a later password sign-in never replays it.
    return (
      <Navigate
        to={{ pathname: '/login', search: location.search }}
        replace
        state={{ from: location }}
      />
    )
  }

  return <Outlet />
}
