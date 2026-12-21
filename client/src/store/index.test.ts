// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { sanitizeAuthAction, store } from './index.ts'

const loginPendingAction = {
  type: 'auth/login/pending',
  meta: { requestId: 'req-1', arg: { email: 'ada@example.com', password: 'correct horse battery staple' } },
}

/** Window typed with the extension's compose hook (not part of the DOM lib). */
type DevToolsGlobals = Window & {
  __REDUX_DEVTOOLS_EXTENSION_COMPOSE__?: (
    options: Record<string, unknown>,
  ) => (...enhancers: Array<(next: unknown) => unknown>) => (arg: unknown) => unknown
}

describe('store wiring', () => {
  it('includes the auth slice with its initial state', () => {
    expect(store.getState()).toEqual({ auth: { user: null, restoreStatus: 'idle' } })
  })

  it('accepts unknown actions without changing state', () => {
    store.dispatch({ type: 'test/unknownAction' })

    expect(store.getState()).toEqual({ auth: { user: null, restoreStatus: 'idle' } })
  })
})

describe('sanitizeAuthAction (DevTools credential redaction)', () => {
  it('redacts the password from login actions', () => {
    const sanitized = sanitizeAuthAction(loginPendingAction)

    expect(sanitized.meta.arg).toEqual({ email: 'ada@example.com', password: '[REDACTED]' })
    expect(JSON.stringify(sanitized)).not.toContain('correct horse battery staple')
  })

  it('redacts register actions and keeps non-secret fields visible', () => {
    const registerFulfilled = {
      type: 'auth/register/fulfilled',
      payload: { _id: 'u1', email: 'ada@example.com' },
      meta: {
        requestId: 'req-2',
        arg: { displayName: 'Ada Lovelace', email: 'ada@example.com', password: 'register-secret-1' },
      },
    }

    const sanitized = sanitizeAuthAction(registerFulfilled)

    expect(sanitized.meta.arg.password).toBe('[REDACTED]')
    expect(sanitized.meta.arg.displayName).toBe('Ada Lovelace')
    expect(sanitized.payload).toEqual({ _id: 'u1', email: 'ada@example.com' })
    expect(JSON.stringify(sanitized)).not.toContain('register-secret-1')
  })

  it('returns actions without a password untouched (same reference)', () => {
    const restorePending = { type: 'auth/restoreSession/pending', meta: { requestId: 'req-3', arg: undefined } }
    const logoutFulfilled = { type: 'auth/logout/fulfilled', meta: { requestId: 'req-4', arg: undefined } }
    const unrelated = { type: 'navigation/path', payload: '/projects' }

    expect(sanitizeAuthAction(restorePending)).toBe(restorePending)
    expect(sanitizeAuthAction(logoutFulfilled)).toBe(logoutFulfilled)
    expect(sanitizeAuthAction(unrelated)).toBe(unrelated)
  })

  it('tolerates credential-prefixed actions with no usable meta.arg', () => {
    const noMeta = { type: 'auth/login/fulfilled' }
    const nullArg = { type: 'auth/login/rejected', meta: { arg: null } }

    expect(sanitizeAuthAction(noMeta)).toBe(noMeta)
    expect(sanitizeAuthAction(nullArg)).toBe(nullArg)
  })
})

describe('store DevTools wiring', () => {
  it('passes a working actionSanitizer to the DevTools enhancer', async () => {
    const captured: Array<Record<string, unknown>> = []
    // Minimal right-to-left compose (enhancers are unary), standing in for
    // the extension's compose so store creation still works in the test.
    const fakeCompose = (options: Record<string, unknown>) => {
      captured.push(options)
      return (...enhancers: Array<(next: unknown) => unknown>) => (arg: unknown) =>
        enhancers.reduceRight((acc, enhance) => enhance(acc), arg)
    }

    const devToolsWindow = window as DevToolsGlobals
    const original = devToolsWindow.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__
    devToolsWindow.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__ = fakeCompose

    try {
      // Re-evaluate the store module so RTK's module-load-time check picks up
      // the stubbed extension, exactly like a browser with DevTools installed.
      vi.resetModules()
      const fresh = await import('./index.ts')

      expect(captured).toHaveLength(1)
      const wired = captured[0]?.['actionSanitizer'] as
        | ((action: typeof loginPendingAction) => typeof loginPendingAction)
        | undefined
      expect(wired).toBeTypeOf('function')

      const sanitized = wired?.(loginPendingAction)
      expect(JSON.stringify(sanitized)).not.toContain('correct horse battery staple')

      // The store itself must still be built and usable through this path.
      expect(fresh.store.getState().auth).toEqual({ user: null, restoreStatus: 'idle' })
    } finally {
      if (original === undefined) {
        delete devToolsWindow.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__
      } else {
        devToolsWindow.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__ = original
      }
    }
  })
})
