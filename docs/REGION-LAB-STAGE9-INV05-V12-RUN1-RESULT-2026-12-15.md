# Stage 9 `INV-05 V12` `run1` Read-Only Saved-Evidence Review & Acceptance (2026-12-15)

- **Scope:** Read-only offline review and preservation of owner-executed standalone isolated release rehearsal `INV-05 V12` (`s9-m7-rehearsal-20261215-run1`). Zero edits to `INV-05 V12`, `INV-04 V4–V6`, `INV-05 V4–V11`, source files, or tests; zero Docker/builds/rehearsal/native/activation/commit/push actions.
- **Verdict:** **`ACCEPTED_INV05_ISOLATED_REHEARSAL_ONLY`** (**`19/19` registered checks PASSED & verified**; attempt **CONSUMED** — do not rerun `INV-05 V12`).
- **Scope Boundary:** This acceptance closes the isolated release rehearsal (`INV-05`) and the real-auth HTTPS browser half of `M4-G2` (`M4-G2` backend + browser portions are now both evidenced) for the exact bound `INV-04 V6` immutable images. It does **not** claim production calibration (`productionCalibrated: false`), live production deployment, or automatic Stage 9 completion (`stage9Complete: false`); `MAN-01` manual accessibility checks, final source/image identity reconciliation, release-gate review, and documented Stage 9 closure decision remain.
- **Stage 8:** `COMPLETE` (`1baef714...`, unchanged). **Stage 9:** `INCOMPLETE`. **`productionCalibrated: false`**.

## 1. Official Fail-Closed Verification & Exact Identities

| Artifact | Value / SHA-256 |
| --- | --- |
| `INV-05 V12` packet | `docs/audit/s9-m7-inv05-v12-20261215/release-packet.proposed.json` (`177035871e781d8f5dfae7faa7894e71206e4c087e67a3eb1254b8d694c8b6f5`) |
| Active receipt | `docs/audit/s9-m7-inv05-v12-20261215/approval.active.json` (`5b2039e702994b60898df8037c2613d04eaefa261412f5b86e5021db98cf3d42`) |
| `rehearse-release.cjs --verify-saved` | **PASS (`exit 0`, `verified: true`)** — `19/19` checks `passed: true`, `resourcesClean: true`, `cleanupComplete: true`, `hostCleanupPending: false`, `status: REHEARSAL_CHECKS_PASSED_REQUIRES_REVIEW` |
| Bound `INV-04 V6` images (`--no-build`) | `api` `sha256:f9f27a341adb108ae8f55e61659eb06981f8a4a9f6f7b1bddca2a82b9d217ea8` (`node`); `web` `sha256:7250a91f6624f142bde69fd72061fccd30d70e77d02b73a3cd802b20f776971d` (`node`); `proxy` `sha256:cd5fe614a58493d97d94a9968c650781ca4b250b560c21bdafa7381038e570f5` (`1000:1000`); `imageSourceHash` `e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81` |
| Preserved `INV-05 V12` inventory | `docs/audit/s9-m7-inv05-v12-run1-result-20261215/artifact-inventory.json` (`b1678643724890c6eba1a5b5dc50b1a7541cc620b1dd2c43218d0eda0ac66c01`, `160` files) |
| Audit verification JSON | `docs/audit/s9-m7-inv05-v12-run1-result-20261215/result-verification.json` (`cd82c206b4cc7272568f7a6619fb8645cb6cde656b56611b2d929ecf1872dd53`) |
| Preserved `INV-04 V6` manifest | `592b5db9134ff9dad3dc9b906af1555b6a685d8f951ddf16312066a22d170d30` (intact) |
| Preserved `INV-03 V9` saved hashes | `495/495` verified intact |
| Unbound `INV-05 V4` | `approval.active.json` absent (untouched/inactive) |

## 2. All `19/19` Verified Rehearsal Checks & Saved Artifacts

1. **Phase 1 `start-and-tls` (`6/6` — `tls-and-proxy.json`):** `https-trusted-ca`, `https-untrusted-ca-rejected`, `pg-tls-trusted`, `pg-tls-untrusted-rejected`, `pg-tls-hostname-rejected`, `proxy-csrf-and-forwarding`.
2. **Phase 2 `migrate-populated` (`3/3` — `migration-and-roles.json`):** `least-privilege` (`sf_app`), `populated-prior-schema-migration` (pre-migration user & design survived live HTTPS), `populated-rollback-refused`.
3. **Phase 3 `browser` (`3/3` — `real-auth-browser.json`):** `real-auth-region-v2-browser`, `designs-browser-smoke`, `zero-page-errors` (`schemaVersion: 2`, `completedRuns: 2`, `comparison: true`, `cancelled: true`, `pageErrors: []`; `region-run.json` `44,385 B` valid JSON, `region-run.pdf` `7,609 B` valid `%PDF-`, `region-v2-real-auth.png` `78,877 B` valid PNG, `designs-real-auth.png` `169,108 B` valid PNG).
4. **Phase 4 `restart` (`2/2` — `restart-recovery.json`):** `redis-revocation-survives-restart`, `api-worker-restart-recovery` (`revocationSurvivedRedis: true`, `queuedRunPreserved: true`, `requestReplayPreserved: true`, `singleRun: true`).
5. **Phase 5 `backup-restore` (`2/2` — `populated-backup-restore.json` + `backup.dump`):** `backup-restored-and-compared`, `safe-clone-rollback-reapply` (`backup.dump` `122,330 B`, `PGDMP` header, SHA-256 `56350c4284699d120cb33384a01b49dcf89eb841484d9dbe0efd0da73beb728e` matching receipt; all 8 populated tables — `users: 2`, `designs: 2`, `region_lab_experiments: 2`, `region_lab_versions: 3`, `region_lab_runs: 4`, `region_lab_requests: 4`, `region_lab_execution_slot: 1`, `migrations: 26` — match bit-for-bit SHA-256 between `stressforge` and `stressforge_restore`; `emptyRollbackReapply: true`).
6. **Phase 6 `operations` (`2/2` — `operations-verification.json`):** `operations-ready`, `operations-faults-rejected` (`SF_OPERATIONS_V1`, `postgres: up`, `redis: up`, `migrations: current`, `dispatcher: idle`, `backup: verified-fresh`, `ready: true`, `separateCgroup: true`; all 4 injected faults `stale-backup`, `unverified-backup`, `stale-worker`, `quarantined-worker` rejected with exit code `2` & `ready: false`, then recovered `ready: true`).
7. **Phase 7 `owned-teardown` (`1/1` — `owned-cleanup.json`, `external-cleanup.json`, `inv05-host-result.json`):** `0` owned containers, `0` owned volumes, `0` owned networks, all 6 isolated ports `[5552, 6392, 5014, 15443, 15080, 5553]` free, `errors: []`.

## 3. Host Resources & Native Job Containment Proof (`inv05-host-result.json`)

- **Duration & resources:** `132.1 s` total (limit `840 s`), `27` samples, `2,052 -> 783 -> 1,293 MiB` available RAM (preflight `>= 2,048 MiB`, mid-run min `783 >= 512 MiB`), `12` logical CPUs, AC `Online` on all `27/27` samples.
- **Native Win32 Job trees:** `2/2` verified clean (`inv05-parent` PID `3624` exit `0`, `inv05-cleanup` PID `17368` exit `0`, `rootExited: true`, `activeProcesses: 0`, `verified: true`, `hostDescendantsVerifiedEmpty: true`, `cleanupErrors: []`).

## 4. Remaining Stage 9 Closure Work

All five planned standalone physical invocations (`INV-01` V23, `INV-02` run5, `INV-03` V9, `INV-04` V6, `INV-05` V12) are now **ACCEPTED** for their declared scopes. Remaining before Stage 9 closure decision:
1. **`MAN-01`** manual accessibility session (per `docs/REGION-LAB-STAGE9-OPERATIONS-RUNBOOK-2026-12-15.md` / `M5` accessibility checklist).
2. **Final source/image identity reconciliation** & release-gate review (confirming `imageSourceHash` & non-image harness delta disclosure, clean CI/offline status, and preserved evidence).
3. **Documented Stage 9 release & closure decision** (without claiming production calibration).
