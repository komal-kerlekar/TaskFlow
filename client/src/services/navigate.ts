/**
 * Full-page navigation away from the SPA (Milestone 4.4).
 *
 * The Google OAuth start is a real cross-origin navigation the browser
 * must perform itself (the backend answers 302 → accounts.google.com), so
 * a client-side route change cannot be used. It lives in its own module so
 * tests can assert the destination without touching jsdom's
 * non-configurable `window.location`.
 */
export function navigateAway(url: string): void {
  window.location.assign(url)
}
