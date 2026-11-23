# TaskFlow Development Workflow

## 1. Development philosophy
TaskFlow is being built with AI coding assistance, but the developer is responsible for understanding, reviewing, testing, and approving all code. The agent is a coding assistant—not an autonomous project owner.

## 2. Standard task cycle
1. **Define:** Write a small task and acceptance criteria.
2. **Inspect:** Agent reads the relevant existing files and documentation.
3. **Plan:** Agent proposes a short plan and files likely to change.
4. **Approve:** Developer approves or adjusts the plan.
5. **Implement:** Agent makes only the approved changes.
6. **Explain:** Agent summarizes code and decisions, file by file.
7. **Review:** Developer and assistant inspect the implementation.
8. **Verify:** Run relevant build, lint, tests, and manual checks.
9. **Fix:** Address failures and repeat verification.
10. **Commit:** Developer commits the verified milestone.
11. **Advance:** Move to the next task only after explicit approval.

## 3. Prompt scope
Each coding prompt should define:
- Project context
- Current implemented state
- Exact task/objective
- Requirements and acceptance criteria
- Files or areas allowed to change (when known)
- Restrictions and out-of-scope work
- Tests/checks required
- Expected agent report

## 4. Agent behavior
- Inspect before editing.
- Ask when a requirement is ambiguous.
- Do not create speculative future features.
- Do not scaffold the entire app at once.
- Do not automatically install extra packages.
- Do not change the stack.
- Do not overwrite developer-created files without explaining why.
- Do not silently change configuration or security behavior.
- Do not claim tests passed unless they were actually executed.
- Stop after the requested task.

## 5. Testing and acceptance
Every task must have observable acceptance criteria. At minimum, the developer should run the required manual test steps. Automated tests should be added for behavior appropriate to the current phase.

## 6. Git practices
- Commit after each tested milestone.
- Use descriptive commit messages.
- Prefer small commits.
- Avoid committing secrets, generated junk, build output, or temporary files.
- Do not rewrite published history or force-push unless explicitly approved.

Suggested commit format (simple, not mandatory):
- `chore: initialize frontend tooling`
- `feat: add user registration validation`
- `fix: handle invalid login response`
- `test: add workspace service tests`

## 7. Learning/review checklist
Before accepting an implementation, the developer should be able to answer:
- What does each changed file do?
- What is the data flow?
- Why was this approach used?
- What alternatives exist?
- What errors or edge cases are handled?
- How was it tested?
- What remains incomplete?
