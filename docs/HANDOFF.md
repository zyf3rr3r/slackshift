# Agent handoff / task ledger

Current milestone: M0 — not started. This kit contains requirements and reference fixtures, not a native app. Product owner has approved the HTML visual/gameplay baseline. No APK, native implementation, or native test execution yet.

| Task | Owner | State | Base SHA / branch |
|---|---|---|---|
| M0 scaffold, architecture, build setup | Codex | TODO | initial repo |
| M1 engine parity and runtime contract | Codex | TODO | after M0 |
| M2 native UI / Skia / materials | Antigravity | TODO | after M1 contract |
| M2 native services and lifecycle | Codex | TODO | after M1 contract |
| M3 integration and independent review | Both, sequential | TODO | merged M2 |
| M4 preview APK and device QA | Codex + owner | TODO | release candidate |

For each task add a separate handoff file under `docs/handoffs/` to avoid parallel edits to this ledger:
- Task ID, owner, branch, base SHA, result SHA, scope and changed files.
- Summary and design/engine contracts; interface changes needing approval.
- Actual commands/results, test counts, screenshots, log paths, environment.
- Known defects, not-run tests, next action, merge dependencies.
- Ready for review? yes/no, why.
Integrator updates ledger only after verifying merged result. Owner controls merges. Never confuse review with release approval.
