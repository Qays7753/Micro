# Phase 6: Complete Deletion (M6.1 – M6.7)
> **Execution Mode:** CONTINUOUS & AUTONOMOUS. After the owner authorizes Phase 6, continue from the first incomplete task through M6.7 without routine pauses. Do not stop at task or internal wave boundaries to ask for permission. Stop only for the explicit blockers below.

## 0. Mission and authoritative sources

This phase removes the obsolete Manage financial implementation after the server-side Manage v2 replacement is in place. The objective is deletion and proof of deletion, not redesign, reorganization, or new financial behavior.

Read these sources before writing anything:

- `docs/manage-v2/PLAN.md` — Phase 6 scope and definition of done.
- `docs/manage-v2/TRACKER.md` — the only task-status source of truth.
- `docs/manage-v2/REVIEW.md` — review gates and forbidden boundaries.
- `docs/manage-v2/DELETION-MANIFEST.md` — the pre-existing, authoritative and closed deletion inventory. If it is absent, incomplete, ambiguous, unstaged, or inconsistent with the tracker, **do not delete anything**; report `BLOCKED` and wait for an owner-approved manifest update.
- `docs/manage-v2/OWNERSHIP-AND-TRUTH-REGISTRY.md` — ownership and source-of-truth registry.
- `docs/manage-v2/00-document-index.md` — documentation index.
- `docs/manage-v2/IMPACT.md` — component boundaries.
- `docs/manage-v2/micro-manage-spec-final.md` v1.1 and `micro-manage-ux-final.md`.
- `docs/manage-v2/SECURITY-EVIDENCE.md`.
- The shared security findings register, especially `MNG-LOCAL-01`, `MNG-LOCAL-02`, `MNG-LOCAL-03`, `MNG-LOCAL-04`, `MNG-LOCAL-05`, `MNG-LOCAL-06`, `SRV-03`, and `SRV-07`.

## 1. Live-state preflight and resumption

1. Fetch the current remote `feature/manage-v2` and report the exact full SHA.
2. Confirm branch `feature/manage-v2`; `main` is forbidden.
3. Report `git status --short`, untracked files, stashes, and any active process/WIP.
4. Read the tracker and identify the first Phase 6 task that is not actually `DONE`.
5. Preserve legitimate existing work. Never use `reset`, `clean`, destructive checkout, blind revert, force-push, or reclone-over-work.
6. If the live state materially differs from the tracker, report `STATE_DRIFT` and stop before deletion.
7. Before the first deletion, read and validate the existing manifest. Do not create, expand, or reinterpret its deletion scope during this run. Every candidate must already be classified in the manifest as exactly one of: `DELETE_NOW`, `PRESERVE`, `DEFER`, or `OUT_OF_SCOPE`.
8. Freeze the manifest deletion set at the start of the run. A newly discovered candidate, a `knip` result, a guard failure, or an apparently unused file is **not** authorization to add it to `DELETE_NOW`.
9. Do not delete anything based only on a filename or a broad directory pattern. Prove consumers/imports/routes/storage references first.
10. If any manifest entry lacks an exact path, owner, reason, allowed task, consumer/reference evidence, or rollback boundary, report `BLOCKED` before any deletion. Classify the item as `DEFER` only through a separately owner-approved manifest update; never silently decide it in code.

## 2. Non-negotiable deletion and safety rules

- Delete only items explicitly authorized by the approved `DELETION-MANIFEST.md` and the task's allowed scope.
- The manifest is a closed allowlist, not a discovery checklist. No file, directory, route, store, test, table, migration, export, or symbol may be deleted unless its exact deletion unit is present as `DELETE_NOW` before this run begins.
- Do not add or promote an item to `DELETE_NOW` in the same execution that deletes it. If the manifest is missing or needs any scope change, stop with `BLOCKED`, commit no deletion, and request a separate owner-approved manifest update.
- Before each deletion commit, generate a deletion-diff checklist containing the exact paths/objects being removed and verify that every one is a pre-existing `DELETE_NOW` entry. If one item is not an exact match, do not commit or push the deletion.
- A failed test, `knip` report, guard, import scan, or dead-code signal can justify investigation only; it can never expand the deletion allowlist.
- Do not change financial semantics, ledger rules, operation behavior, formulas, UI product decisions, or shared money-function semantics in this phase.
- Do not perform structural refactoring, bulk file moves, renaming campaigns, or unrelated code organization.
- Do not touch Market, Delivery, or Ask Micro behavior. Preserve `ask-history` and all non-Manage application stores exactly as required.
- Do not delete shared code merely because it is old-looking. If ownership or usage is unclear, leave the pre-existing manifest classification unchanged, report the exact consumer/ambiguity, and stop with `BLOCKED` if deletion would be required to continue.
- Do not delete a database table until a repository-wide read/write search proves no remaining reader/writer and the migration order is safe.
- Never delete `manage_record` before removing all readers/writers and adding the new migration that drops the table.
- For IndexedDB, remove only the approved Manage stores through a version upgrade and `deleteObjectStore`; preserve `ask-history` and application stores.
- Remove tests only when their covered code is actually deleted and no surviving behavior needs that coverage. Preserve tests for shared, Market, Delivery, Ask, and Manage v2 behavior.
- No secrets, credentials, production changes, deployment, merge to `main`, or real-data operations.
- No hidden fix for an unrelated security finding. Track every relevant finding as `OPEN`, `FIXED-VERIFIED`, `DEFERRED-BY-OWNER`, or `NOT-APPLICABLE` with evidence.

## 3. Sequential tasks

Execute these tasks in order, beginning with the first incomplete task. Each task must have tests or deterministic proof appropriate to deletion, an updated tracker entry in the same task commit, and an immediate push to `feature/manage-v2`.

### M6.1 — Delete old financial domains and files

- Identify and remove obsolete Manage financial domain/application/storage files listed in `DELETION-MANIFEST.md`.
- Prove that no surviving code imports deleted paths.
- Preserve `src/domain/manage/**`, the server Manage v2 operations, read model, invariants, export/import, and all shared code still consumed by other products.
- Verify with repository-wide import searches and the relevant tests.

### M6.2 — Delete old pages/routes and reduce obsolete capabilities

- Remove obsolete pre-v2 Manage pages, routes, handlers, and capability references listed in the manifest.
- Preserve all Phase 5 Manage v2 screens and their server API contracts.
- Do not change bottom navigation except the already approved `مشروعي الآن` decision.
- Verify no route, navigation entry, feature flag, or import points to deleted surfaces.

### M6.3 — Remove old local Manage stores safely

- Implement the approved IndexedDB version upgrade and `deleteObjectStore` behavior for old Manage stores.
- Preserve `ask-history` and all application stores.
- Keep any read-only cache explicitly permitted by the owner only as a server-derived cache; no local financial source of truth and no local financial write path.
- Prove store deletion and preservation with focused lifecycle tests and source scans.

### M6.4 — Delete tests belonging only to deleted code

- Remove tests only for code proven deleted in M6.1–M6.3.
- Do not remove or weaken surviving Manage v2, Market, Delivery, Ask, shared, security, or regression tests.
- Update test maps/registries only when the deleted test is genuinely obsolete.

### M6.5 — Remove `manage_record` families and then drop the table

- Remove all `manage_record` readers, writers, types, adapters, and related code families.
- First prove repository-wide zero reads/writes/references outside historical documentation where a reference is explicitly retained as historical.
- Add a new safe migration that drops the `manage_record` table only after the proof.
- Verify migration ordering, fresh setup, existing-schema upgrade path, and absence of orphan references.
- Do not alter the new ledger tables or unrelated database tables.

### M6.6 — Update documentation, ownership registry, and index

- Do not change the manifest's deletion allowlist in this task. Add only execution evidence, commit SHAs, and status for entries already present; any new scope or classification change is `BLOCKED` and requires a separate owner-approved update.
- Update `OWNERSHIP-AND-TRUTH-REGISTRY.md`, `00-document-index.md`, `IMPACT.md`, and relevant reports.
- Do not rewrite historical reports to hide what existed; mark historical references clearly.
- Record all deferred items, assumptions, rollback boundaries, and security statuses.

### M6.7 — Execute the manifest and prove no dead code remains

- Run the final manifest verifier, import/reference scans, deleted-path guards, and `knip`.
- Confirm the definition of done: no imports of deleted paths, no old Manage local store, no `manage_record`, and no unowned deleted surface.
- If a guard fails, diagnose and fix only the root cause within this phase; never weaken or delete a guard to obtain green status.
- If `knip` is environmentally broken, reproduce it on the clean committed tree, record the exact failure, use the repository-approved fallback, and do not claim `knip` green.

## 4. Verification cadence and gates

After each task:

1. Run focused tests/proof for that task.
2. Run affected regression tests whenever a shared contract, route, migration, store lifecycle, or guard changes.
3. Update `TRACKER.md` in the same commit.
4. Commit with the task ID and push immediately.
5. Add a concise repository progress comment or commit-linked note for the completed task, containing the task, full SHA, checks, and any deferred item. Do not use chat attachments.

At the end of M6.7, run the full Phase 6 gate on the exact final SHA:

- `corepack pnpm guards`
- `corepack pnpm test`
- `corepack pnpm --filter @micro/prototype-web test`
- `corepack pnpm typecheck`
- `corepack pnpm format:check`
- `corepack pnpm knip`
- `corepack pnpm check` if available in the repository
- Manifest/deleted-path/import scans
- IndexedDB lifecycle tests
- Migration/setup and Manage v2 regression tests
- Market, Delivery, Ask, and shared regression tests

Do not report a check as green unless its command actually ran on the exact final SHA. Preserve and disclose any environmental failure.

## 5. Stop conditions

Stop and report `BLOCKED` only for a real specification contradiction, an unclear ownership/deletion decision, material state drift, a migration/data-safety risk that cannot be resolved safely, a forbidden-area dependency, or a required gate that cannot be fixed without changing scope. Do not stop for routine test failures; fix them and continue.

After the final report, stop. Do not start Phase 7 automatically and do not merge to `main`.

## 6. Final Arabic report

Create and commit `docs/manage-v2/reports/PHASE-6-report-AR.md` containing:

- exact repository, branch, base SHA, final SHA, and task commits;
- every deleted, preserved, deferred, and out-of-scope item;
- proof for each deletion and the remaining reference scans;
- IndexedDB stores deleted and stores preserved;
- `manage_record` proof and migration evidence;
- exact commands, counts, results, and tested SHA;
- security register status for every relevant finding;
- limitations, environmental failures, rollback boundaries, and owner decisions needed;
- explicit confirmation that Market, Delivery, Ask Micro, shared money semantics, and `main` were not changed.

The report must be stored in GitHub with full SHA-pinned links. No chat attachments.
