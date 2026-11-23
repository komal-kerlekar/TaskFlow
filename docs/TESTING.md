# TaskFlow Testing Strategy

Testing will be introduced progressively. The project should not rely exclusively on manually clicking through the application.


## 1. Testing goals
- Catch regressions early.
- Verify business rules and permissions.
- Confirm API behavior and validation.
- Verify critical user journeys.
- Make refactoring safer.

## 2. Test levels
### Unit tests
Test small, isolated functions and service/business logic. Examples: validation helpers, task-priority rules, permission checks.

### Integration tests
Test interactions between components such as API routes, middleware, services, and database operations using an appropriate test setup.

### Frontend component tests
Test meaningful component behavior, interactions, form validation, and state changes.

### End-to-end tests
Later, test critical user journeys from the browser: registration/login, workspace creation, project creation, and task management.

## 3. Testing principles
- Test behavior, not implementation details.
- Cover successful paths and relevant failure paths.
- Include unauthorized and forbidden cases for protected resources.
- Test input validation and edge cases.
- Avoid brittle tests tied to internal component structure.
- Keep tests deterministic; avoid dependence on live external APIs.
- Use test configuration and test data separate from development/production data.
- Never run tests against a production database.

## 4. Minimum verification for a coding task
Depending on the task, run:
- TypeScript type checking
- Linting
- Build
- Relevant unit/integration tests
- Manual test steps

Do not report a check as passed if it was not run. Record any unavailable check and why.

## 5. Test data
Use clearly identified test fixtures or seed data. Do not use real personal information or secrets. Clean up test-created data safely and only in the test environment.

## 6. Tool selection
Testing libraries and scripts will be chosen during implementation based on compatibility, project needs, and maintainability. Avoid installing a large testing stack before it is needed.
