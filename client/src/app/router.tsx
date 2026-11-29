import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AppLayout } from '../layouts/AppLayout.tsx'
import { NotFoundPage } from '../pages/NotFoundPage.tsx'
import { OverviewPage } from '../pages/OverviewPage.tsx'
import { ProjectsPage } from '../pages/ProjectsPage.tsx'
import { SettingsPage } from '../pages/SettingsPage.tsx'
import { TasksPage } from '../pages/TasksPage.tsx'

/**
 * Route definitions, separate from the router so they can be rendered
 * with any router (BrowserRouter here, MemoryRouter in checks).
 */
export function AppRoutes() {
  return (
    <Routes>
      {/*
       * Application shell routes — the future protected area.
       * When authentication lands in Phase 3, a RequireAuth guard wraps
       * this layout. No auth logic exists yet, by design.
       */}
      <Route element={<AppLayout />}>
        <Route index element={<OverviewPage />} />
        <Route path="projects" element={<ProjectsPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>

      {/*
       * Public routes (Phase 3: /login and /register) will be added here,
       * outside the application shell.
       */}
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
