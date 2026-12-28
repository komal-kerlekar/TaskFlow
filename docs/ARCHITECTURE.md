# TaskFlow Architecture

## 1. Architectural approach
TaskFlow will begin as a **modular monolith**: one frontend application and one backend application, with the backend divided into feature modules. This is simpler to develop, test, deploy, and explain than microservices for the project's scope.

## 2. High-level architecture

```text
Browser
  |
  v
React + TypeScript + Vite frontend
  |  UI / feature components / routes / state / API client
  |
  | HTTPS REST API (initially)
  v
Node.js + Express + TypeScript backend
  |  routes -> middleware -> controllers -> services -> repositories/models
  |
  v
MongoDB via Mongoose

Later additions:
- Socket.IO for real-time events
- External object storage for file attachments
- External AI API for optional assistant features
```

## 3. Frontend architectural principles
- Organize code by feature/domain where appropriate.
- Keep shared UI components separate from feature-specific components.
- Keep API communication in service/API modules rather than scattered through UI components.
- Use local React state for local UI state (forms, open dialogs, temporary selections).
- Use Redux Toolkit selectively for shared client/application state.
- Consider RTK Query for server-data fetching/caching when API needs are established; decide before adopting.
- Avoid giant components and premature abstraction.
- Keep routing, layouts, feature logic, and reusable UI concerns distinct.

## 4. Backend architectural principles
Each feature module should own its routes, controller, service, validation, and model where applicable. The exact structure should be introduced gradually and should not be scaffolded wholesale at project initialization.

Responsibilities:
- Routes: URL/method mapping and route-level middleware
- Middleware: authentication, authorization, validation, error handling, and other cross-cutting concerns
- Controllers: translate HTTP requests/responses and delegate work
- Services: business rules and orchestration
- Models: database schemas and model-level behavior
- Validation: request input schemas
- Shared utilities: small, genuinely shared helpers

Avoid putting business logic in controllers or creating abstractions without a clear need.

Authentication is split deliberately: the `users` module owns user data access — including `findUserCredentialsByEmail`, the sole source of password hashes — while the `auth` module owns credential policy (`authenticate()` in `server/src/modules/auth/auth.service.ts`: verification, dummy verification for unknown emails, and fail-closed handling of unusable stored hashes). Controllers and other application-facing code receive only `SafeUser` data and never a credential object.

## 5. Proposed repository structure

```text
TaskFlow/
├── AGENTS.md
├── README.md
├── docs/
├── client/
│   └── src/
│       ├── app/              # app setup, providers, routing
│       ├── assets/
│       ├── components/       # shared UI and common components
│       ├── features/         # domain-specific features
│       ├── hooks/
│       ├── layouts/
│       ├── pages/            # route-level screens (login, register, …)
│       ├── services/         # API client and service utilities
│       ├── store/            # Redux store and shared state
│       ├── test/             # frontend test setup and render helpers
│       ├── types/
│       └── utils/
└── server/
    └── src/
        ├── config.ts
        ├── middleware/
        ├── modules/
        ├── types/
        ├── utils/
        ├── app.ts
        └── server.ts
```

This is a proposed target structure. Create directories and files only when the current implementation step needs them.


## 6. Request lifecycle (backend)
1. Client sends request.
2. Express route matches it.
3. Middleware performs relevant parsing, authentication, authorization, and validation.
4. Controller handles HTTP-specific details.
5. Service performs business logic.
6. Model/database operation is performed as needed.
7. Result returns through controller using consistent response/error conventions.

Current middleware order in `createApp` (Phase 3 — CSRF, CORS, and authentication APIs; the Google OAuth routes were added in Milestone 4): request logging → security headers → CORS (answers preflight `OPTIONS` with 204 and short-circuits before body parsing and sessions) → JSON body parsing → session middleware → CSRF (needs the session; validates unsafe requests before any route) → routes (the authentication APIs under `/api/v1/auth`, with login and registration rate-limited; then the Google OAuth routes when Google is configured; plus the health endpoint) → not-found handler → centralized error handler.

## 7. Environment separation
- Development, test, and production configuration should be separated.
- Secrets must be supplied through environment variables or an approved secret manager.
- Never commit real `.env` files.
- Provide `.env.example` with placeholder values only.
- Required environment variables are validated at startup and documented in `server/.env.example`; `SESSION_SECRET` (the session-cookie signing secret, at least 32 characters) is required in every environment and is never logged.

## 8. Future real-time architecture
Socket.IO may be introduced after core REST functionality is stable. Events must be authenticated and scoped to authorized workspace/project rooms. The server remains the source of truth; clients must not be trusted to authorize events or mutate protected data.

## 9. Future AI architecture
AI functionality should be encapsulated behind a service/module. API keys must remain server-side. AI suggestions should be validated and reviewed by the user before being applied. Do not couple core project/task CRUD to an AI provider.

## 10. Architectural constraints
- No microservices initially.
- No unnecessary dependency or abstraction.
- Avoid circular dependencies.
- Feature modules should not access another module's internals without a clear interface.
- Keep security and validation at backend boundaries.
- Architectural changes require discussion and an entry in `docs/DECISIONS.md`.

## 11. Session architecture (Phase 3, Milestone 2)
- Sessions are server-side: the cookie carries only the signed session ID (`taskflow.sid`); session data lives in MongoDB. JWT-based authentication was rejected in favor of this model (ADR-008).
- Storage is a `connect-mongo` store that reuses the existing Mongoose connection via `mongoose.connection.getClient()`. There is exactly one database connection: sessions land in whichever database Mongoose is connected to (`taskflow` in development, `taskflow_test` in tests).
- Cookie configuration: HTTP-only, SameSite=Lax, Path=/, 7-day lifetime, `Secure` in production only, signed with `SESSION_SECRET`. `resave`, `saveUninitialized`, and `rolling` are all disabled.
- Session data is kept to the minimum: only `userId` (a string, written at login) and `csrfToken` (the session-bound CSRF token, written on the first safe request) are declared via TypeScript session-data augmentation in `server/src/types/express-session.d.ts`. No user object is stored in the session, so permission changes and account deletion take effect on the next request.
- Session lifecycle (Milestone 2.4): login and registration call `req.session.regenerate()` before writing `userId`, destroying the pre-authentication session ID and issuing a new one together with a fresh CSRF token (fixation defense). Logout and stale-session cleanup (`GET /me` when the account no longer exists) call `req.session.destroy()` and expire both cookies. The handlers live in `server/src/modules/auth/auth.routes.ts`, mounted after the CSRF middleware.
- The session middleware is created by a factory (`server/src/middleware/session.ts`) and mounted in `createApp` after body parsing and before routes.
- Known limitations: sessions share the application database (acceptable at this scale; a dedicated store is a deployment-time consideration); production behind a TLS-terminating reverse proxy requires Express `trust proxy` configuration before secure cookies are emitted.

## 12. CSRF and CORS architecture (Phase 3, Milestone 2)
- Two cross-cutting middleware factories: `server/src/middleware/cors.ts` (restricted to the single approved origin) and `server/src/middleware/csrf.ts` (session-bound tokens). Their exact placement in `createApp` is documented in §6; both are exported factories so tests can exercise them independently of the real app.
- `CLIENT_URL` is validated at startup (`server/src/config.ts`): origin only — scheme + host + port, no path/query/fragment/credentials. There is deliberately no origin-list system: one frontend origin, one configuration value. Missing values default to `http://localhost:5173` in development and fail fast in production.
- The authoritative CSRF token lives in the session; the readable `taskflow.csrf` cookie only transports it to frontend JavaScript. The threat model, token lifecycle, and known limitations are documented in `docs/SECURITY.md` §5.
- Deployment assumptions: frontend and backend are expected on the same *site* — subdomains of one registrable domain (e.g. `app.example.com` + `api.example.com`) or different ports on localhost. Cookies ignore ports, so local development across ports behaves like same-host; `SameSite=Lax` is site-scoped, so same-site subdomains still receive the cookies. The CSRF cookie is host-only: reading it from JavaScript requires the frontend to be served from the API's host (satisfied by a reverse-proxy, same-origin arrangement). HTTPS is required in production for `Secure` cookies; Express `trust proxy` stays unconfigured until a deployment topology is approved.

## 13. Frontend authentication architecture (Milestone 3)
Authentication flows through strict layers, one direction only (decisions in ADR-011; state philosophy in ADR-004):
- **Service layer** (`client/src/services/`): `api.ts` owns the fetch envelope — relative `/api/v1` URLs, `credentials: 'include'`, `X-CSRF-Token` echoed from the `taskflow.csrf` cookie on unsafe methods only, `204 → undefined`, error envelope → `ApiError` (with `retryAfter`), network failures left raw, and an optional per-call `headers` option whose built-in headers stay authoritative on conflict (Milestone 4.4). `authApi.ts` exposes five functions: `register`, `login`, `logout`, `me`, and `startGoogleLink` (Milestone 4.4 — the XHR-marker link start).
- **State** (`client/src/store/`): the `auth` slice holds `{ user: SafeUser | null, restoreStatus }` plus the four thunks; `RootState = { auth }`; typed hooks in `store/hooks.ts`. The store also installs the DevTools action sanitizer that redacts passwords from `login`/`register` action logs (`store/index.ts`).
- **Boot gate** (`client/src/App.tsx`): dispatches `restoreSession` once on mount and renders Spinner / ErrorState + Retry / the router according to `restoreStatus`, so no route logic runs before the session is known.
- **Routes** (`client/src/app/`): pathless `RequireAuth` wraps the app shell and preserves deep links via `location.state.from`; `RedirectIfAuthenticated` wraps `/login` and `/register`; the 404 route stays inside the shell. Both guards are navigation UX only — the backend authorizes every protected request.
- **Pages** (`client/src/pages/`): login and registration forms keep all form and credential state local; `authForm.ts` holds the pure validation/error-mapping helpers that mirror the backend Zod schemas.
- **Layouts** (`client/src/layouts/Sidebar.tsx`): renders the signed-in identity from Redux and dispatches `logout`, applying the D5 outcomes — clear and redirect on `204`/`401`/`403`, retain the user and show a client-safe error on network/`5xx`.

## 14. Google OIDC architecture (Milestones 4.2–4.4)
Decisions in ADR-012; the identity rules are also summarized in ADR-008. The backend auth module gained four files, all behind the same session/CSRF/rate-limit pipeline as §11–§13:
- **`server/src/modules/auth/oidc.ts`** — Google discovery document URL, issuer, and scope (`openid email profile`), plus the discovery client builder (fetch injectable for offline tests).
- **`server/src/modules/auth/oauth.transaction.ts`** — the single-use session transaction `{ state, nonce, codeChallenge, purpose: 'sign-in' | 'link', userId?, createdAt }`: 10-minute TTL, consumed even when a callback fails, so a callback can never be replayed.
- **`server/src/modules/auth/google.routes.ts`** — `GET /api/v1/auth/google` (start: rate-limited 10/15min per IP, discovery cached per app instance with failure-eviction, `302` to Google), `GET /api/v1/auth/google/callback` (rate-limited 30/15min per IP: state match → code exchange with the PKCE verifier → ID-token validation → fixed outcomes only), and `POST /api/v1/auth/google/link` (password-gated link start). Every outcome is a fixed redirect to the frontend — the five `/?auth=` codes or success (`/?linked=1` for linking) — never provider error text. Per the approved M4.4 variant, a link start carrying `X-Requested-With: XMLHttpRequest` answers `200 { authorizationUrl }` (and a fixed `503` JSON body on discovery failure) instead of the `302`; all gates run first and the browser path is unchanged. The router is mounted by `createApp` only when `GOOGLE_*` is configured (production startup fails otherwise).
- **`server/src/modules/auth/google.service.ts`** — `extractGoogleProfile` (Zod-narrowed claims, strict `email_verified === true`), `resolveGoogleAccount` (sign-in: `googleId` first, then verified-email gates, else create `provider: 'google'` with no password hash; `displayName` refreshed on sign-in, never `email`), and `linkGoogleAccount` (same-`sub` idempotent; verified email must exactly match the account's; conditional update `{ _id, googleId: null } → { $set: { googleId } }` so an existing identity is never overwritten).

The session is established exactly like password login (`startAuthenticatedSession`: regenerate the session ID, write `userId`, fresh CSRF token), so the callback inherits the fixation defense of §11.

Frontend (Milestone 4.4):
- **Start** (`client/src/components/auth/GoogleSignInButton.tsx`): a divider plus a real anchor (`ButtonLink` from the UI kit) to `/api/v1/auth/google` on both `/login` and `/register` — a full-page navigation, because react-router cannot leave the SPA and the server answers `302`.
- **Link UI** (`client/src/pages/SettingsPage.tsx`): the "Google account" card reads `SafeUser.googleId` for the linked state; unlinked visitors confirm the current password (component-local, never Redux) and submit through `startGoogleLink`, then `client/src/services/navigate.ts#navigateAway` performs the real `window.location.assign` to the returned `authorizationUrl`.
- **Result handling** (`client/src/pages/oauthResult.ts`): pure parsing of `?auth=` / `?linked=` into five fixed messages or the linked message — unknown codes render nothing. `RequireAuth` carries the query string to `/login`; LoginPage shows a failure once and consumes the parameters (dropping the preserved `from`, which for an OAuth landing only carried them); the Overview shows the outcome (`role="alert"` for failures, `role="status"` for the linked message) and cleans the URL — a refresh never replays a message.
