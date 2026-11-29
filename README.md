# SLACKSHIFT Native — dual-agent development starter kit

This is the implementation brief and collaboration package, **not an APK or React Native app yet**. The approved HTML game and screenshot are included. Pure-engine fixture values were generated from the HTML itself. Use Codex and Google Antigravity as separate contributors, with you as product owner. No direct AI-to-AI connector is necessary; Git and handoff files are their shared memory.

## Quick start (Windows / PowerShell)
1. Extract this folder to e.g. `C:\Projects\slackshift`. Open PowerShell there. Install Git, supported Node LTS, Android Studio and SDK/JDK as described in `docs/TEST_AND_RELEASE.md`. Keep the original reference unchanged. If using your existing repo, first check status and backup, don't reinitialize or overwrite it.
2. New repo only: `git init -b main`, then `git add AGENTS.md README.md docs prompts reference scripts`, `git commit -m "docs: establish Slackshift native baseline"`. Configure Git identity if prompted. A remote private GitHub repo is optional; local Git worktrees are sufficient. Do not upload code without your decision.
3. Create foundation branch `git switch -c codex/foundation`. Open this folder in Codex and paste the first prompt below (or full `prompts/01_CODEX_FOUNDATION.md`). Wait for its actual implementation and test report, review diff and commit if satisfied. Switch main and merge after approval: `git switch main`, `git merge --ff-only codex/foundation` (if non-fast-forward, review and use a normal merge intentionally). Always check `git status` before switching. Never merge uncommitted agent edits.
4. After M1 contract is approved and merged, create isolated worktrees from same `main` commit (run from root):
```
git worktree add -b antigravity/design ../slackshift-design main
git worktree add -b codex/services ../slackshift-services main
```
   Open `slackshift-design` in Antigravity, `slackshift-services` in Codex. Paste prompts 02 and 03 respectively. Each installs its own dependencies (`npm ci` after lockfile), no shared node_modules. Keep separate Metro ports/emulator use if both running; simpler to run Android tests sequentially. Shared interface/dependency edits go through Codex/integrator. Agents report exact base SHA.
5. Review each branch using prompt 04 in the other assistant (review only). You decide whether fixes are sufficient. Commit reviewed changes. In original repo create integration branch from main, merge each approved branch sequentially, inspect conflicts and rerun tests:
```
git switch main
git switch -c integration/native-preview
git merge --no-ff codex/services
git merge --no-ff antigravity/design
```
   If conflict, stop and review; do not accept all incoming blindly. Use prompt 05 for Codex integration, prompt 06 for Antigravity final review. Never run both editing same integration branch. After fixes, repeat review. Owner approves merging and building preview APK; see release guide. Keep worktrees until their work is merged and reviewed; removal must be explicit and clean.

## Paste this first into Codex
> Read AGENTS.md, README.md, docs/PRODUCT_AND_ENGINE_SPEC.md, docs/TEST_AND_RELEASE.md, docs/HANDOFF.md and reference/slackshift-2.html. Execute prompts/01_CODEX_FOUNDATION.md fully in the current foundation branch. Preserve original gameplay, use true native React Native + Expo + Skia, run actual parity tests, and deliver a verified foundation and typed renderer contract. Do not edit reference fixtures or start unrelated features. Report blockers and stop for review.

## Paste this into Antigravity after M1 approval
> Read AGENTS.md, docs, reference HTML/screenshot and Codex M1 handoff. Execute prompts/02_ANTIGRAVITY_DESIGN.md in the isolated design worktree. Use the shared engine contract, implement polished native graphics and UX without altering gameplay, and provide visual and native test evidence. Do not edit Codex-owned files. Stop at review gate.

## Other tasks
- Codex services: `Read AGENTS.md and execute prompts/03_CODEX_SERVICES.md in this services worktree.`
- Cross-review: `Read AGENTS.md and execute prompts/04_CROSS_REVIEW.md against the specified branch; review only.` Specify base and branch.
- Integrator: `Read AGENTS.md and execute prompts/05_CODEX_INTEGRATE_RELEASE.md after I approve merges.`
- Final design QA: `Read AGENTS.md and execute prompts/06_ANTIGRAVITY_FINAL_QA.md on the integrated preview build.`

## Milestone gates
M0/M1: real engine and stable interfaces, reference fixtures pass. M2: functioning native screens and services. M3: integrated app, review and QA. M4: actual preview APK installed on your Android phone, offline playtest and baseline comparison. M5: separately approved gameplay experiments and commercial release. No milestone is complete just because an AI says so. Require evidence, no unapproved changes. For cloud builds see release guide; local Windows Android Studio is a valid alternative. No need to purchase a service merely to develop.

## Contents
- AGENTS.md: durable instructions recognized by both coding agents (confirm in your installed versions).
- docs/PRODUCT_AND_ENGINE_SPEC.md: authoritative behavior, visual and UX specification.
- docs/TEST_AND_RELEASE.md: test gates, official doc links and build instructions.
- docs/HANDOFF.md: task ledger template.
- prompts/: six task-specific, copy-ready prompts.
- reference/: immutable approved HTML, actual preview, SHA hashes, parity fixture JSON.

No native SDK versions are frozen here: agents must select and document a compatible stable set at implementation time, to avoid stale package instructions. No APK or native implementation is included. User device testing and trademark/gameplay originality investigations remain necessary before commercial release.
