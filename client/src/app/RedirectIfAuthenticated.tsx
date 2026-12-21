import type { ReactNode } from 'react'
import { Navigate, useLocation, type Location } from 'react-router-dom'
import { useAppSelector } from '../store/hooks.ts'

interface RedirectIfAuthenticatedProps {
  children: ReactNode
}

/**
 * Public-only wrapper for /login and /register: authenticated visitors are
 * sent away — back to the deep link RequireAuth stored in location.state if
 * one is present, otherwise to the overview page.
 */
export function RedirectIfAuthenticated({ children }: RedirectIfAuthenticatedProps) {
  const user = useAppSelector((state) => state.auth.user)
  const location = useLocation()

  if (user !== null) {
    const from = (location.state as { from?: Location } | null)?.from
    return (
      <Navigate
        to={from ? { pathname: from.pathname, search: from.search, hash: from.hash } : '/'}
        replace
      />
    )
  }

  return children
}
