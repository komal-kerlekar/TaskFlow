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
│       ├── services/         # API client and service utilities
│       ├── store/            # Redux store and shared state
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

Current middleware order in `createApp` (Phase 3, Milestone 2): request logging → security headers → JSON body parsing → session middleware → routes (the health endpoint today) → not-found handler → centralized error handler. Later Milestone 2 tasks add cross-cutting middleware (CSRF, CORS) within this pipeline.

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
- Session data is kept to the minimum: only `userId` (a string) is planned, declared via TypeScript session-data augmentation in `server/src/types/express-session.d.ts`. No user object is stored in the session, so permission changes and account deletion take effect on the next request.
- The session middleware is created by a factory (`server/src/middleware/session.ts`) and mounted in `createApp` after body parsing and before routes.
- Known limitations: sessions share the application database (acceptable at this scale; a dedicated store is a deployment-time consideration); production behind a TLS-terminating reverse proxy requires Express `trust proxy` configuration before secure cookies are emitted.
