import { Menu, SquareKanban, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { Sidebar } from './Sidebar.tsx'

/**
 * Application shell: desktop sidebar, mobile top bar + drawer, and the
 * routed content area.
 *
 * The drawer is only rendered while open (so hidden controls can't be
 * tabbed into), focuses its close button, and closes on Escape.
 * A full focus trap is not implemented yet — noted as a known limitation.
 */
export function AppLayout() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!mobileNavOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileNavOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    closeButtonRef.current?.focus()
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [mobileNavOpen])

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-ink focus:shadow-popover"
      >
        Skip to content
      </a>

      <div className="lg:flex">
        {/* Desktop sidebar — sticky so it stays visible on long pages */}
        <div className="hidden h-dvh shrink-0 border-r border-line lg:sticky lg:top-0 lg:block lg:w-60">
          <Sidebar className="h-full" />
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile / tablet top bar */}
          <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-line bg-surface px-4 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-expanded={mobileNavOpen}
              aria-controls="mobile-navigation"
              aria-label="Open navigation"
              className="rounded-md p-2 text-ink-secondary hover:bg-surface-muted hover:text-ink"
            >
              <Menu aria-hidden className="size-5" />
            </button>
            <span className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-md bg-accent-600 text-white">
                <SquareKanban aria-hidden className="size-4" />
              </span>
              <span className="text-sm font-semibold tracking-tight text-ink">TaskFlow</span>
            </span>
          </header>

          <main id="main-content" tabIndex={-1} className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <div className="mx-auto w-full max-w-5xl">
              <Outlet />
            </div>
          </main>
        </div>
      </div>

      {/* Mobile navigation drawer (only mounted while open) */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div aria-hidden="true" className="absolute inset-0 bg-ink/30" onClick={() => setMobileNavOpen(false)} />
          <div
            id="mobile-navigation"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="absolute inset-y-0 left-0 w-64 shadow-popover"
          >
            <Sidebar
              className="h-full border-r border-line"
              onNavigate={() => setMobileNavOpen(false)}
              actions={
                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Close navigation"
                  className="rounded-md p-2 text-ink-secondary hover:bg-surface-muted hover:text-ink"
                >
                  <X aria-hidden className="size-4" />
                </button>
              }
            />
          </div>
        </div>
      )}
    </div>
  )
}
