# TaskFlow Technology Stack

Technology choices are initial decisions and may be revisited through an explicit decision record. Do not add or replace technologies without discussing the reason and trade-offs.


## Frontend

### React
Component-based UI library. Use functional components and hooks; avoid unnecessary component complexity.

### TypeScript
Use strict typing where practical. Define clear types for props, application state, API data, and domain entities. Avoid `any`; use `unknown` and narrow types when data is not known.

### Vite
Development server and build tool for the frontend.

### Tailwind CSS
Utility-first styling for a distinctive, consistent, responsive UI. Use shared patterns and design tokens where appropriate; do not produce arbitrary, inconsistent class combinations throughout the application.

### Redux Toolkit
Use for shared client/application state that genuinely needs to be accessed across features or components. Do not put every form field, dropdown, modal, or local interaction in Redux.

### RTK Query
Potentially use for API data fetching, caching, and request state. Evaluate when the API layer is introduced. Avoid maintaining duplicate server data in multiple state systems.

## Backend

### Node.js
JavaScript runtime for server-side code.

### Express
HTTP framework for REST API routes and middleware.

### TypeScript
Shared language and typing discipline with the frontend. Configure and use types for request validation, domain logic, and API boundaries without assuming TypeScript alone validates runtime data.

## Database

### MongoDB
Document database for application data.

### Mongoose
Schema definitions, model operations, indexes, and database interaction. Use appropriate references/embedded structures based on access patterns and data ownership.

## Planned technologies (not yet approved for implementation)
- Socket.IO: real-time collaboration and notifications
- Recharts: analytics visualizations
- Cloudinary or similar: attachment storage
- Testing tools: select when testing infrastructure is introduced
- Docker: later development/deployment convenience
- GitHub Actions: later CI automation
- LLM provider/LangGraph: evaluate for AI assistant after core product is working

## Styling decision: Tailwind vs Bootstrap
TaskFlow will use Tailwind CSS. Bootstrap is not part of the project stack. Learning Bootstrap separately is optional and should not add a second styling framework to TaskFlow.

## State management decision
Use React local state for local UI concerns and Redux Toolkit for shared state. Reassess whether RTK Query should handle server state once API requirements are known.

## Dependency policy
- Prefer established, maintained packages.
- Check compatibility and maintenance status before adopting a package.
- Add packages only for a clear use case.
- Explain package purpose and alternatives.
- Avoid overlapping packages.
- Do not use deprecated libraries when a maintained alternative is practical.
