import { configureStore } from '@reduxjs/toolkit'
import type { Action } from '@reduxjs/toolkit'
import { authReducer } from './authSlice.ts'

/**
 * Redux store (docs/ARCHITECTURE.md §6 — `store/` holds Redux setup).
 *
 * Holds the `auth` slice (signed-in user + session-restore lifecycle).
 * Selective adoption — only genuinely shared state lives here
 * (PHASE_0_FINAL_DECISIONS.md §7); form state stays component-local.
 */

/**
 * Action-type prefixes whose `meta.arg` carries a password.
 *
 * createAsyncThunk stores the thunk argument on every action variant
 * (pending/fulfilled/rejected), so each prefix covers all three. Add a
 * prefix here if a future thunk ever takes a password-like argument.
 */
const CREDENTIAL_ACTION_PREFIXES = ['auth/login/', 'auth/register/'] as const

const REDACTED = '[REDACTED]'

/** Narrows an action to one whose `meta.arg` holds a password. */
function hasPasswordArg(action: Action): action is Action & { meta: { arg: { password: unknown } } } {
  if (!CREDENTIAL_ACTION_PREFIXES.some((prefix) => action.type.startsWith(prefix))) {
    return false
  }
  // `Action` itself declares only `type`; thunk actions add `meta`/`arg`.
  // Both assertions are runtime-checked (typeof / `in`) before being used.
  const meta = (action as { meta?: unknown }).meta
  if (typeof meta !== 'object' || meta === null || !('arg' in meta)) return false
  const arg = (meta as { arg: unknown }).arg
  if (typeof arg !== 'object' || arg === null || !('password' in arg)) return false
  return true
}

/**
 * Redux DevTools `actionSanitizer` (wired via `devTools` below).
 *
 * Why it exists: createAsyncThunk puts the thunk argument in
 * `action.meta.arg`, so login/register actions would otherwise print
 * passwords in the DevTools action log and in exports of it. Redux state
 * itself never contains credentials — this covers the log.
 *
 * The sanitizer runs before the extension records an action, so the stored
 * log only ever contains the redacted form. Non-secret fields (email,
 * displayName) stay visible on purpose: they help debugging and are not
 * credentials.
 *
 * Note: this protects the DevTools log only. Any future action-logging
 * middleware or transport must reuse this function as well.
 */
export function sanitizeAuthAction<A extends Action>(action: A): A {
  if (!hasPasswordArg(action)) {
    return action
  }
  const arg = action.meta.arg
  return {
    ...action,
    meta: { ...action.meta, arg: { ...arg, password: REDACTED } },
  }
}

export const store = configureStore({
  reducer: { auth: authReducer },
  devTools: { actionSanitizer: sanitizeAuthAction },
})

/** Root state type derived from the store — no hand-written duplicates. */
export type RootState = ReturnType<typeof store.getState>

/** Dispatch type including the thunk middleware's extraArgument surface. */
export type AppDispatch = typeof store.dispatch
