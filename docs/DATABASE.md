# TaskFlow Database Design Guidelines

MongoDB with Mongoose is the planned persistence layer. The final schema design will be made incrementally as feature requirements and access patterns are implemented.


## 1. Planned domain entities
Potential core entities:
- User
- Workspace
- WorkspaceMembership (or an equivalent membership representation)
- Project
- Board
- BoardColumn/status
- Task
- Comment
- Invitation
- Notification
- ActivityEvent

These are conceptual entities, not a requirement to create all models immediately. Some entities may be embedded or combined based on access patterns and requirements.

## 2. Modeling principles
- Design around access patterns and ownership boundaries.
- Avoid unbounded arrays in documents.
- Use references for independently queried or potentially large collections where appropriate.
- Embed small, bounded data when it improves atomicity and access efficiency.
- Define indexes based on actual query patterns.
- Avoid excessive indexes that increase write cost.
- Use unique constraints where required, while handling duplicate-key errors properly.
- Keep timestamps where useful.
- Validate at both request and database/schema levels as appropriate.
- Do not rely on a model reference alone for authorization.

## 3. Tenant/workspace isolation
Workspace data must be scoped correctly. Every operation involving workspace-owned data should verify the authenticated user's membership and permission. Query filters should include the relevant ownership/workspace boundary where appropriate, not only a document ID.

## 4. Ordering and Kanban movement
Board and task ordering will require a deliberate persistence strategy. Do not implement ordering with ad hoc client-only values. Discuss the ordering representation, update behavior, concurrency implications, and rollback/error behavior before implementing drag-and-drop persistence.

## 5. Schema changes
- Make schema changes only as part of an approved task.
- Explain compatibility and migration/cleanup implications.
- Never delete or transform user data without explicit approval.
- Seed data should be clearly identified as development/test data.

## 6. Privacy and data minimization
Store only data needed for the product. Define deletion/retention behavior when relevant. Avoid storing sensitive data unnecessarily.
