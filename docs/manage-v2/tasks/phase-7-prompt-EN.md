# Phase 7: Full Regression and Readiness (M7.1 – M7.6)

> **Execution Mode:** CONTINUOUS & AUTONOMOUS. After the owner authorizes Phase 7, execute tasks M7.1 through M7.6 sequentially without stopping. Do not pause at task boundaries to ask for permission. Test, commit, push, update the tracker, and move to the next task. Stop only if a critical blocker prevents completion.

## 0. Mission and Scope
Phase 7 is the final validation and readiness phase before merging `feature/manage-v2` into `main`. The goal is to prove that Manage v2 is functionally complete, secure, and does not break existing products (Market, Delivery, Ask Micro). 
**No feature development or structural refactoring is allowed in this phase.** Code changes are strictly limited to fixing regressions caught during these tests.

## 1. Prerequisites and Preflight
1. Ensure the working tree is clean on `feature/manage-v2`.
2. Verify that Phase 6 is marked as `DONE` in `docs/manage-v2/TRACKER.md`.
3. If there is any state drift, report it and stop.

## 2. Tasks (Execute Sequentially)

### M7.1 — Run all Manage v2 Acceptance Tests
- Execute all §13 tests (S1–S9, T1–T60) in a single unified test run.
- Ensure all tests pass. If a test fails, diagnose and fix the regression immediately in the same task.
- Commit the test run results and update the tracker.

### M7.2 — Verify Invariants (INV-1 to INV-4)
- Run property-based tests or seeded tests to verify invariants INV-1, INV-2, INV-3, and INV-4 on generated data.
- Ensure the ledger balances and formulas hold true under stress.

### M7.3 — Legacy/Shared Products Regression
- Run the full test suites for **Market**, **Delivery**, and **Ask Micro**.
- Prove that the Phase 6 deletions and Phase 2-5 implementations did not break their existing functionality.
- Do not modify Market, Delivery, or Ask Micro features. Fix only accidental breakages caused by Manage v2 boundaries.

### M7.4 — Security Review and Evidence
- Validate the closure of critical security findings:
  - **SRV-03**: Verify atomic idempotency reservation (must be within the same transaction).
  - **MNG-LOCAL-01**: Prove no local financial write paths remain (online-only enforcement).
  - **SRV-07**: Verify safe import/export behavior under v2 envelopes.
- Explicitly document the proof for these in `docs/manage-v2/SECURITY-EVIDENCE.md`. Do not close them just because CI is green; provide exact code references/test outputs.

### M7.5 — Full Project Health & PWA Build
- Run the full project checks:
  - `corepack pnpm check` (includes typecheck, lint, format).
  - `corepack pnpm knip` (document environmental issues if any, use fallback if necessary).
- Execute the production build: `corepack pnpm run build`.
- The build must succeed without fatal errors.

### M7.6 — Readiness Report and Completion
- Update `TRACKER.md` to mark Phase 7 tasks as `DONE`.
- Generate the final readiness report: `docs/manage-v2/reports/PHASE-7-READINESS-REPORT-AR.md`.
- The report must include:
  - Final SHA.
  - Test counts and results for Manage, Market, Delivery, and Ask.
  - Security sign-offs (SRV-03, MNG-LOCAL-01, SRV-07).
  - Confirmation of successful build.
  - A clear recommendation for the owner regarding the merge to `main`.

## 3. Strict Execution Rules
- **No Chat Attachments:** All evidence, reports, and code must be committed and pushed to GitHub.
- **In-Chat Completion Report:** When you finish M7.6, you MUST output your final completion report directly within the chat conversation so the owner can read it immediately. Do not just say "I uploaded the report", print the summary of the readiness report in the chat.
- **Continuous Flow:** Execute tasks sequentially. If a test fails, fix it and continue. Do not stop to ask the user unless the fix requires a product decision or a major architectural change.
- **Sub-agents:** You may use sub-agents if needed for isolated tasks, but you (the main agent) must verify their work, ensure they don't hang, and ultimately synthesize the final push and report.

## 4. End of Phase
Once M7.6 is pushed, stop and notify the owner with the in-chat summary report. Wait for the owner's explicit decision to merge.