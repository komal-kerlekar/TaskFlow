import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

/**
 * Vitest setup for component tests: unmounts the DOM tree between tests.
 * Registered here because the project uses explicit vitest imports
 * (no `globals: true`), so RTL's built-in auto-cleanup never runs.
 */
afterEach(() => {
  cleanup()
})
