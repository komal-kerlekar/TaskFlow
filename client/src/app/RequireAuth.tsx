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
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  return <Outlet />
}
