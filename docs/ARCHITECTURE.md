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
        ├── config/
        ├── modules/
        ├── middlewares/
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

## 7. Environment separation
- Development, test, and production configuration should be separated.
- Secrets must be supplied through environment variables or an approved secret manager.
- Never commit real `.env` files.
- Provide `.env.example` with placeholder values only.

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
