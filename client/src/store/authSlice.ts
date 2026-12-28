import { createAsyncThunk, createSlice } from '@reduxjs/toolkit'
import { ApiError } from '../services/api.ts'
import {
  login as loginRequest,
  logout as logoutRequest,
  me as meRequest,
  register as registerRequest,
} from '../services/authApi.ts'
import type {
  LoginInput,
  RegisterInput,
  SafeUser,
  ValidationErrorDetail,
} from '../types/auth.ts'
import type { RootState } from './index.ts'

/**
 * Authentication state (Milestone 3 Phase 2).
 *
 * What lives here — and only this:
 * - `user`: the signed-in user (server SafeUser), or null.
 * - `restoreStatus`: the boot-time session-restore lifecycle, which drives the
 *   Phase 3 routing decision (spinner while pending, full-page error + Retry
 *   when failed).
 *
 * What deliberately does NOT live here (component-local or server-side):
 * - form values and submission errors → login/register pages (D4/D5 display);
 * - passwords, session IDs, CSRF tokens → never in Redux or localStorage;
 *   authentication is the server-side session cookie's job alone.
 *
 * Errors flow out of thunks as the serializable `RejectedAuthError` payload:
 * `status` present = HTTP error from the server, absent = network failure —
 * so pages can render server messages for HTTP errors and a generic message
 * for network failures.
 */

export type RestoreStatus = 'idle' | 'pending' | 'succeeded' | 'failed'

export interface AuthState {
  /** The signed-in user, or null when signed out. */
  user: SafeUser | null
  /** Boot restore lifecycle: idle → pending → succeeded | failed. */
  restoreStatus: RestoreStatus
}

const initialState: AuthState = {
  user: null,
  restoreStatus: 'idle',
}

/** Serializable rejection payload shared by all auth thunks. */
export interface RejectedAuthError {
  /** HTTP status — present for server errors, absent for network failures. */
  status?: number
  message: string
  details?: ValidationErrorDetail[]
  /** Retry-After hint in whole seconds (429 responses), when the server sent one. */
  retryAfter?: number
}

/**
 * Converts any thrown value into the serializable rejection payload.
 * Exported so non-thunk callers (the Settings link form, M4.4) can feed
 * the same errors through `describeAuthError`.
 */
export function toAuthError(error: unknown): RejectedAuthError {
  if (error instanceof ApiError) {
    return {
      status: error.status,
      message: error.message,
      details: error.details,
      retryAfter: error.retryAfter,
    }
  }
  if (error instanceof Error) {
    return { message: error.message }
  }
  return { message: 'Something went wrong' }
}

interface AuthThunkConfig {
  state: RootState
  rejectValue: RejectedAuthError
}

/**
 * Restores the session from the server-side cookie on app boot (GET /auth/me).
 *
 * - 200 → user stored, `succeeded`.
 * - 401 → no session: a normal signed-out outcome, also `succeeded` (the
 *   visitor simply sees the login page — not an error).
 * - network / 5xx / anything else → `failed`, which Phase 3 renders as a
 *   full-page error with a Retry button (D4).
 *
 * Single-flight guard: while a restore is pending — or one already succeeded —
 * further dispatches are ignored (this defeats StrictMode's double-mount).
 * Dispatching after a failure is allowed so Retry works.
 */
export const restoreSession = createAsyncThunk<SafeUser | null, void, AuthThunkConfig>(
  'auth/restoreSession',
  async (_, { rejectWithValue }) => {
    try {
      return await meRequest()
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        return null
      }
      return rejectWithValue(toAuthError(error))
    }
  },
  {
    condition: (_, { getState }) => {
      const status = getState().auth.restoreStatus
      return status === 'idle' || status === 'failed'
    },
  },
)

/** Signs in; on success the server session cookie + user are established. */
export const login = createAsyncThunk<SafeUser, LoginInput, AuthThunkConfig>(
  'auth/login',
  async (input, { rejectWithValue }) => {
    try {
      return await loginRequest(input)
    } catch (error) {
      return rejectWithValue(toAuthError(error))
    }
  },
)

/** Registers and auto-logs-in (same session lifecycle as login, ADR-010). */
export const register = createAsyncThunk<SafeUser, RegisterInput, AuthThunkConfig>(
  'auth/register',
  async (input, { rejectWithValue }) => {
    try {
      return await registerRequest(input)
    } catch (error) {
      return rejectWithValue(toAuthError(error))
    }
  },
)

/**
 * Signs out (D5):
 * - 204 → session destroyed, user cleared.
 * - 401/403 → the session is already gone or unusable server-side → clear too.
 * - network / 5xx → we don't know whether the session survived → KEEP the user
 *   and reject so the page shows an error instead of pretending to be signed out.
 */
export const logout = createAsyncThunk<void, void, AuthThunkConfig>(
  'auth/logout',
  async (_, { rejectWithValue }) => {
    try {
      await logoutRequest()
    } catch (error) {
      return rejectWithValue(toAuthError(error))
    }
  },
)

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(restoreSession.pending, (state) => {
        state.restoreStatus = 'pending'
      })
      .addCase(restoreSession.fulfilled, (state, action) => {
        state.user = action.payload
        state.restoreStatus = 'succeeded'
      })
      .addCase(restoreSession.rejected, (state) => {
        // A condition-skipped dispatch never reaches the reducer (RTK does not
        // dispatch it), so only genuine failures land here.
        state.restoreStatus = 'failed'
      })
      .addCase(login.fulfilled, (state, action) => {
        state.user = action.payload
      })
      .addCase(register.fulfilled, (state, action) => {
        state.user = action.payload
      })
      .addCase(logout.fulfilled, (state) => {
        state.user = null
      })
      .addCase(logout.rejected, (state, action) => {
        const status = action.payload?.status
        if (status === 401 || status === 403) {
          state.user = null
        }
        // network / 5xx (or missing status): keep the user — session unknown.
      })
  },
})

export const authReducer = authSlice.reducer
