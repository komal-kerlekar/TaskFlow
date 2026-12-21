import { render } from '@testing-library/react'
import { configureStore } from '@reduxjs/toolkit'
import type { ReactElement } from 'react'
import { Provider } from 'react-redux'
import { MemoryRouter, type MemoryRouterProps } from 'react-router-dom'
import { AppRoutes } from '../app/router.tsx'
import { authReducer, type AuthState } from '../store/authSlice.ts'
import type { SafeUser } from '../types/auth.ts'

interface RenderAppOptions {
  /** Signed-in user to preload; omit for the default signed-out visitor. */
  user?: SafeUser
}

/**
 * Renders the real route tree (guards included) the way the app wires it —
 * fresh store per test, MemoryRouter instead of BrowserRouter. The app root
 * (App.tsx) is deliberately not rendered: these tests drive routes and
 * forms, not the boot restore.
 */
export function renderApp(initialEntries: MemoryRouterProps['initialEntries'], options: RenderAppOptions = {}) {
  const preloadedState: { auth: AuthState } = {
    auth: { user: options.user ?? null, restoreStatus: 'succeeded' },
  }
  const store = configureStore({
    reducer: { auth: authReducer },
    preloadedState,
  })

  const view: ReactElement = (
    <Provider store={store}>
      <MemoryRouter initialEntries={initialEntries}>
        <AppRoutes />
      </MemoryRouter>
    </Provider>
  )

  return { store, ...render(view) }
}
