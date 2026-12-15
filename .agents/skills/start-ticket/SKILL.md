---
name: start-ticket
description: Execute an assigned single-module Splittel ticket end-to-end (or pick the next READY task via `next` / `/run-task`) with verification, atomic commit, HANDOFF.md update, and anti-duplicate Drive sync.
---

# Start Ticket (Splittel)

1. Read `AGENTS.md`, `HANDOFF.md`, and `.agents/project.conf`.
2. Run `scripts/drive-relay.sh status` (`0`/`2` = Drive mode; `3` = safe fallback without Drive).
3. Select task: explicit Issue/ticket → `gh issue list --repo andreizav/Splittel --label ready --state open` → Drive `projects/splittel` (`1i-f9zwYO5qKsK5nruLfRqMS17Hrz8t-B`) `NEXT_TASK*` → `HANDOFF.md` / `SPEC.md`.
4. Implement in 1 isolated module/slice (`Zero-Seed`, `Action-First`, Smoke-Only UI).
5. Run project typecheck/tests/build.
6. Update `HANDOFF.md` (≤ 40 lines), commit (`Closes #<id>` for Issues), `git pull --rebase`, `git push origin main`.
7. In Drive mode, update `HANDOFF.md` in place (`scripts/drive-relay.sh push HANDOFF.md` or `gdrive mutate update`, never duplicate). Output compact `HANDOFF REPORT` (≤ 25 lines).
