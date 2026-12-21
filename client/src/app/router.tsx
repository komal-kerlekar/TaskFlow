import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AppLayout } from '../layouts/AppLayout.tsx'
import { LoginPage } from '../pages/LoginPage.tsx'
import { NotFoundPage } from '../pages/NotFoundPage.tsx'
import { OverviewPage } from '../pages/OverviewPage.tsx'
import { ProjectsPage } from '../pages/ProjectsPage.tsx'
import { RegisterPage } from '../pages/RegisterPage.tsx'
import { SettingsPage } from '../pages/SettingsPage.tsx'
import { TasksPage } from '../pages/TasksPage.tsx'
import { RedirectIfAuthenticated } from './RedirectIfAuthenticated.tsx'
import { RequireAuth } from './RequireAuth.tsx'

/**
 * Route definitions, separate from the router so they can be rendered
 * with any router (BrowserRouter here, MemoryRouter in checks).
 */
export function AppRoutes() {
  return (
    <Routes>
      {/*
       * Protected area — the session is restored before the router mounts
       * (App gates on restoreStatus), so RequireAuth only has to redirect
       * signed-out visitors, keeping their destination in location.state.
       */}
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route index element={<OverviewPage />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="tasks" element={<TasksPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>

      {/*
       * Public routes — outside the application shell. Signed-in visitors
       * are redirected away by RedirectIfAuthenticated.
       */}
      <Route
        path="/login"
        element={
          <RedirectIfAuthenticated>
            <LoginPage />
          </RedirectIfAuthenticated>
        }
      />
      <Route
        path="/register"
        element={
          <RedirectIfAuthenticated>
            <RegisterPage />
          </RedirectIfAuthenticated>
        }
      />
    </Routes>
  )
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  )
}
