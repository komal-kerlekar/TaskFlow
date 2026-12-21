import { Menu, SquareKanban, X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Outlet } from 'react-router-dom'
import { Sidebar } from './Sidebar.tsx'

/** Elements that can hold focus inside the drawer. */
const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Keep Tab / Shift+Tab inside the open drawer: wrap from the last element
 * to the first (and back with Shift), and recover to the first element if
 * focus is ever found outside the dialog. Attached to the dialog itself,
 * so it only runs while the drawer exists.
 */
function trapDrawerFocus(event: ReactKeyboardEvent<HTMLDivElement>) {
  if (event.key !== 'Tab') return
  const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
  if (focusable.length === 0) {
    event.preventDefault()
    return
  }
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  const active = document.activeElement
  const isInside = active instanceof HTMLElement && event.currentTarget.contains(active)
  if (event.shiftKey) {
    if (!isInside || active === first) {
      event.preventDefault()
      last.focus()
    }
  } else if (!isInside || active === last) {
    event.preventDefault()
    first.focus()
  }
}

/**
 * Application shell: desktop sidebar, mobile top bar + drawer, and the
 * routed content area.
 *
 * The drawer is only rendered while open (so hidden controls can't be
 * tabbed into), focuses its close button, traps Tab/Shift+Tab while open,
 * and marks the background inert. Focus returns to the trigger whenever
 * the drawer closes (Escape, backdrop, close button, or navigation), and
 * Escape still closes it.
 */
export function AppLayout() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const wasDrawerOpen = useRef(false)

  useEffect(() => {
    if (!mobileNavOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileNavOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    closeButtonRef.current?.focus()
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [mobileNavOpen])

  // Restore focus to the trigger on every close path — they all flip
  // mobileNavOpen (Escape, backdrop, close button, navigation).
  useEffect(() => {
    if (wasDrawerOpen.current && !mobileNavOpen) triggerRef.current?.focus()
    wasDrawerOpen.current = mobileNavOpen
  }, [mobileNavOpen])

  // The drawer lives below the lg breakpoint (1024px). If the viewport
  // crosses to desktop while it is open, close it — otherwise the inert
  // background would sit behind a CSS-hidden dialog and block the
  // desktop layout. (jsdom has no matchMedia, so this uses resize.)
  useEffect(() => {
    const closeOnDesktop = () => {
      setMobileNavOpen((open) => (open && window.innerWidth >= 1024 ? false : open))
    }
    window.addEventListener('resize', closeOnDesktop)
    return () => window.removeEventListener('resize', closeOnDesktop)
  }, [])

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <a
        href="#main-content"
        inert={mobileNavOpen}
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-ink focus:shadow-popover"
      >
        Skip to content
      </a>

      {/* Everything outside the drawer goes inert while it is open, so
          background content can't be focused or clicked. */}
      <div className="lg:flex" inert={mobileNavOpen}>
        {/* Desktop sidebar — sticky so it stays visible on long pages */}
        <div className="hidden h-dvh shrink-0 border-r border-line lg:sticky lg:top-0 lg:block lg:w-60">
          <Sidebar className="h-full" />
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile / tablet top bar */}
          <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-line bg-surface px-4 lg:hidden">
            <button
              ref={triggerRef}
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-expanded={mobileNavOpen}
              // The dialog only exists while open; when collapsed there is
              // no controlled element, so the reference is omitted rather
              // than pointing at a missing id.
              aria-controls={mobileNavOpen ? 'mobile-navigation' : undefined}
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
            onKeyDown={trapDrawerFocus}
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
