# TaskFlow — Agent Instructions

## Project context
TaskFlow is an original, modern, collaborative project-management SaaS application. It is being developed incrementally as a learning and portfolio project. The developer understands concepts and syntax and wants to understand all generated code before accepting it.

## Core working rules
1. Implement **only the specific task requested**. Do not autonomously continue to the next roadmap step or phase.
2. Make small, focused changes. Do not scaffold large portions of the application or create dozens of files in one task.
3. Before editing, inspect the relevant existing files and summarize the intended approach. If the requested scope is unclear, ask before making assumptions.
4. Follow the documented architecture, naming conventions, tech stack, security practices, and API standards.
5. Do not add dependencies unless necessary. Explain the need, alternatives, and trade-offs before adding a dependency.
6. Do not rewrite, remove, rename, or modify unrelated files or working functionality.
7. Do not invent product requirements or make major architectural decisions silently. Record significant decisions in `docs/DECISIONS.md` after approval.
8. Do not use `any` in TypeScript by default. If it is genuinely unavoidable, explain why and keep it localized.
9. Do not put secrets, credentials, private keys, tokens, or real personal data in source code, logs, screenshots, commits, or documentation.
10. Never run destructive commands, delete data, change Git history, deploy, or perform other irreversible actions without explicit approval.
11. Do not claim a test, build, lint, or command succeeded unless it was actually run and its result was observed.
12. Do not install, upgrade, or remove packages without clearly reporting the package and reason. Ask first if the action is significant or changes the agreed stack.
13. Keep the implementation understandable for a junior developer. Prefer clear code over clever abstractions or premature optimization.
14. Include appropriate loading, empty, success, and error states for user-facing features when relevant.
15. Consider accessibility, responsive behavior, and security as part of implementation—not as optional polish.
16. Do not implement features deferred in `docs/PHASE_0_FINAL_DECISIONS.md` without explicit approval.

## Required response after each coding task
Report:
- **What changed:** concise summary
- **Files created/modified:** each file and its purpose
- **Key implementation details:** explain the important concepts and decisions
- **Dependencies/commands:** what was installed or executed
- **Verification:** exact checks/tests run and results
- **Manual test instructions:** steps the developer should perform
- **Known limitations / next step:** only the next approved step, not an automatic continuation

## Developer-led workflow
The developer uses this sequence:
1. Discuss and define a small task.
2. Agent inspects and proposes a plan.
3. Developer approves the plan.
4. Agent implements only the approved scope.
5. Developer reviews and understands the code with assistance.
6. Developer manually tests.
7. Fix issues and repeat tests.
8. Developer approves the milestone and commits it.

## Source of truth
Read these documents before relevant work:
- `README.md` — project overview
- `docs/PRD.md` — product scope and requirements
- `docs/FEATURES.md` — feature behavior and acceptance criteria
- `docs/ARCHITECTURE.md` — architectural direction
- `docs/TECH_STACK.md` — approved technologies
- `docs/WORKFLOW.md` — development process
- `docs/SECURITY.md` — security requirements
- `docs/DATABASE.md` — database modeling principles
- `docs/API_STANDARDS.md` — API conventions
- `docs/TESTING.md` — testing expectations
- `docs/ROADMAP.md` — phase boundaries
- `docs/DECISIONS.md` — approved architectural decisions
- `docs/PHASE_0_FINAL_DECISIONS.md` — approved Phase 0 decisions (MVP scope, deferrals, design direction)

If documents conflict, stop and report the conflict rather than silently choosing. `AGENTS.md` and an explicit current developer instruction take precedence over general suggestions in other documents; ask if the conflict affects implementation.
