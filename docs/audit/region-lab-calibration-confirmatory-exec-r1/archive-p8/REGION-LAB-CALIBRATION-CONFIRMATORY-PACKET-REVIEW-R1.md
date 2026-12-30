# STRESSFORGE — Region Lab Confirmatory Runner Remediation & Inactive Packet P8 Review (`R1-P8`)

**Date:** 2026-12-27  
**Status:** **INACTIVE P8 — READY FOR INDEPENDENT REVIEW** (`BLOCKED_PENDING_OPTION_C_STORAGE_POLICY_SIGNOFF_AND_LIVE_WIRING`)  
**Packet ID:** `rl-sv-confirmatory-r1-p8`  
**Packet SHA-256:** `3924a4335b9c0bdd01da7e8518ac57625e8a88438f6ef2f569f255a7c31a3a65`  
**Main Approval Receipt (INACTIVE):** `d0dca1ccd3a66779306d576eac81a165fc846aefa250afa56e0c3dcef025725c` (`authorized: false`, `attemptsAuthorized: 0`, `authorizedPhysicalCaptures: 0`, `authorizedProbes: 0`, `authorizedOfflinePredictions: 0`, `optionCStoragePolicyApproved: false`)  
**Authoritative Commit Point:** `OBSERVER_ACK_ATOMIC_RENAME`  
**Required Collection Pin Contract:** `RL_SV_CONFIRMATORY_COLLECTION_PIN_V1` (exact positive signal: `PIN_INTACT_CONFIRMED`)  
**Supersedes:** P7 packet `rl-sv-confirmatory-r1-p7` (`f9c9eea12cf5ee3759eb1693a4ac616f0d7f5a59df852fcc9d44bd5110aa0b32`, archived untouched under `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p7/`, manifest `377114bd17023b643e3e38a9cb997e5df9136ebcf32ef1a8c37faaada7b3dbd7`, 39/39 files verified, `badCount: 0`).

No predictions, prediction screens, simulator/engine calls, physical workloads, captures, host or drift probes, standalone qualification runs, external calls, native compilation/loading, live V6 wiring, receipt activation, real attempt consumption, storage-policy approval, gate changes, commits, or pushes were performed.

---

## 1. Pre-Fix vs Post-Fix Outcomes for Both P7 Review Blockers

Pre-fix reproduction against unmodified P7: `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p7-blockers.json` (`8b50d8eaaf92f2420bdbf765ac685659b6f7508d2594c796f8036bd7e92249b1`, `allReproduced: true`).

| Fault Case | Unmodified P7 (Reproduced) | P8 (Post-Fix, Tests 37–38) |
|---|---|---|
| **1a. Wrong callback digest** (`observerAckSha256: 'f'.repeat(64)` after valid ack saved) | `fit-1` returned `FAILED` (`PUBLICATION_INVALID_ON_DISK`, `PREDECESSOR_OBSERVER_ACK_DISK_HASH_MISMATCH:fit-1`). Reopened accepted; `fit-2` consumed attempt, sentinel `1`. | `reconcileObserverCompletion` verifies strictly from disk (never passes callback digest/timing). Returns `VERIFIED_COMPLETED`, `eligibleForContinuation: true`, true disk SHA-256, `postPublishDiagnostic` set, `outcome: "RECONCILED_PUBLISHED_AFTER_CALLBACK_RETURN_MISMATCH"`, matching reopened store. |
| **1b. Mismatched callback elapsed time** (`observedPostAckElapsedMs: 123` vs `0` on disk) | `fit-1` returned `FAILED` (`PUBLICATION_INVALID_ON_DISK`, `PREDECESSOR_OBSERVER_ACK_TIMING_MISMATCH:fit-1:expected=123:actual=0`). Reopened accepted; `fit-2` consumed attempt, sentinel `1`. | Returns `VERIFIED_COMPLETED`, `eligibleForContinuation: true`, true disk timing `0`, `postPublishDiagnostic` set, matching reopened store. |
| **1c. Temporary `existsSync` returning `false` after rename** | `fit-1` returned `FAILED` (`PUBLICATION_FAILED_NO_ACK`, `PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:fit-1`). Reopened accepted; `fit-2` consumed attempt, sentinel `1`. | `verifyAuthoritativeUnitCompletion` uses direct `lstatSync` (`statIfPresent`), never `existsSync`. Returns `VERIFIED_COMPLETED`, `eligibleForContinuation: true`, matching reopened store. |
| **1d. Transient `lstatSync` `ENOENT` (with `existsSync=false`)** | `fit-1` returned `FAILED` (`RECONCILIATION_FAILED_ACK_REMOVED`); reopened rejected (`PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:fit-1`). | `removeUnverifiedObserverAck` unlinks directly without gating on `existsSync`, confirming absence via `statIfPresent` → `FAILED` (`RECONCILIATION_FAILED_ACK_REMOVED`), reopened rejects, `fit-2` sentinel `0`. When both `lstat` and `unlink` report `ENOENT` despite callback success, writes `finalization-conflict.json` (`RECONCILIATION_FAILED_CONFLICT_RECORDED`), reopened rejects (`PREDECESSOR_FINALIZATION_CONFLICT`), `fit-2` sentinel `0`. |
| **2a. Post-unlink read `EIO`** (raw deleted, collection still holds `1` row) | Threw `EIO_AFTER_UNLINK`, `disposed: false`, `rawExistsAfter: false`, `persistedRowsAfter: 1`. | Transient `EIO` recovers via already-open pinned `colFd` (`disposed: true`, `rawDeleted: true`, `cleanupOutcome: "DISPOSED_RECOVERED_AFTER_POST_UNLINK_READ_ERROR"`, `verificationBasis: "POST_UNLINK_RECOVERY_HASH_VERIFIED"`, `postUnlinkDiagnostic` preserved, `rows: 1`). Persistent `EIO` confirms continuous pin + `(dev, ino, size)` identity (`disposed: true`, `rawDeleted: true`, `cleanupOutcome: "DISPOSED_PIN_CONFIRMED_POST_UNLINK_READ_ERROR"`, `verificationBasis: "PRE_UNLINK_HASH_PLUS_CONTINUOUS_PIN_CONFIRMED"`, `rows: 1`). Runner records `cleanupOutcome` & `postUnlinkDiagnostic` on `completedUnits`. |
| **2b. Raw `fs` bypass inside `unlinkSync`** (synthetic fixture boundary) | Threw `COLLECTION_PIN_INTACT_CHECK_FAILED:fit/C/1:AFTER_UNLINK`, `disposed: false`, `rawExistsAfter: false`, `persistedRowsAfter: 0`. | Still fails closed (`COLLECTION_PIN_BREACHED_DURING_STDOUT_UNLINK`, `disposed: false`, `rawDeleted: true`, `cleanupOutcome: "POST_UNLINK_PIN_BREACHED_RAW_DELETED"`, never claims `disposed: true`). Explicitly documents the JS synthetic fixture's boundary; live Windows native pin provider remains unqualified & disconnected. |

---

## 2. Exact Source Changes (`file:line`)

- **[storage-store.mjs:77](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1/storage-store.mjs#L77)** (`statIfPresent`): direct `lstatSync` probe treating only `err.code === 'ENOENT'` as absent and re-throwing all other errors.
- **[storage-store.mjs:1061](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1/storage-store.mjs#L1061)** (`disposeAfterVerifiedCommit`, `rawDeleted = true` at [:1222](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1/storage-store.mjs#L1222)): explicit `rawDeleted`, `cleanupOutcome`, `verificationBasis`, and `postUnlinkDiagnostic` recovery states via pinned `colFd` re-hash or continuous pin + `(dev, ino, size)` identity check on post-unlink read I/O errors; explicit failure on any pin breach or content mismatch.
- **[storage-store.mjs:1788](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1/storage-store.mjs#L1788)** (`removeUnverifiedObserverAck`): unconditional `unlinkSync` handling `ENOENT` → `existedBefore: false` and confirming absence via `statIfPresent`.
- **[storage-store.mjs:1805](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1/storage-store.mjs#L1805)** (`verifyAuthoritativeUnitCompletion`): replaced all five `existsSync` probes with `statIfPresent`.
- **[runner.mjs:385](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1/runner.mjs#L385)** (`isDeterministicValidationError`): excludes `PREDECESSOR_OBSERVER_ACK_DISK_HASH_MISMATCH` and `PREDECESSOR_OBSERVER_ACK_TIMING_MISMATCH`.
- **[runner.mjs:410](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1/runner.mjs#L410)** (`reconcileObserverCompletion`): reconciles strictly from durable disk evidence without passing untrusted callback digest/timing; distinguishes clean publish, callback-return mismatch (`RECONCILED_PUBLISHED_AFTER_CALLBACK_RETURN_MISMATCH`), post-publish throw, confirmed absent ack (`PUBLICATION_FAILED_NO_ACK`), hidden ack removed (`RECONCILIATION_FAILED_ACK_REMOVED`), and contradictory `ENOENT` conflict recorded (`RECONCILIATION_FAILED_CONFLICT_RECORDED`).
- **[runner.mjs:1152](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1/runner.mjs#L1152)**: captures `cleanupOutcome` and `postUnlinkDiagnostic` from `disposeAfterVerifiedCommit` onto `completedUnits`.

---

## 3. Regressions, Sequential Behavioral Mutations & Reporting Accuracy Fix

- **Syntax (`node --check`):** **8/8** PASS; **66/66** unique mutation anchors pre-verified.
- **Sequential test suite (`--max-old-space-size=256 --test-concurrency=1`):** [review.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/review.tap) (UTF-8 LF, `816e83d22d682721d22083adcc883ed674e897c86313297b66b0fba4bb8635ed`) — **38/38 PASS** (`0` fail/cancelled/skipped/todo, `157,603 ms`, first run).
- **Sequential behavioral mutations:** [mutations.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/mutations.json) (`126fd0b2cc7010bb11cfe1cbf0550eed0d46471f0242f2b0fe48af30982cfaca`) — **66/66 `BEHAVIORAL (TARGETED)`** (`concurrency: 1`, `oldSpaceMiB: 256`, baseline `186,109 ms`, `0` survivors/equivalent/syntax/timeout/infra).
- **Corrected test-count reporting:** `minTestsExecuted: 1`, `maxTestsExecuted: 2`, `totalTestsExecuted: 67` — **`RM_25_ADMIT_STORAGE_AFTER_ATTEMPT_CONSUMPTION` ran 2 tests** (matching `pattern: '^(19|20)\\.'`), while the other 65 mutants ran 1 test each. (Corrects the earlier P7 handoff wording that said every mutant ran 1 test.)
- **All 6 new P8 mutants (`RM_61`–`RM_66`, all `BEHAVIORAL` / `TARGETED` / `testsExecutedCount: 1`):**
  - `RM_61_PASS_UNTRUSTED_CALLBACK_DIGEST_TO_DISK_VERIFIER` (Test 37, 1065 ms)
  - `RM_62_PASS_UNTRUSTED_CALLBACK_TIMING_TO_DISK_VERIFIER` (Test 37, 1902 ms)
  - `RM_63_SKIP_CALLBACK_MISMATCH_DIAGNOSTIC` (Test 37, 915 ms)
  - `RM_64_USE_EXISTSSYNC_FOR_OBSERVER_ACK_LOOKUP` (Test 37, 2117 ms)
  - `RM_65_GATE_ACK_REMOVAL_ON_EXISTSSYNC` (Test 37, 2409 ms)
  - `RM_66_THROW_ON_POST_UNLINK_READ_IO_ERROR_DESPITE_INTACT_PIN` (Test 38, 827 ms)

---

## 4. Storage Projections (0 B Delta vs P7) & Preservation

All six execution-order scenarios match P7 to the exact byte (`0 B` delta; unchanged `64 MiB` = `67,108,864 B` cap; `65,536 B` invocation metadata cap; dual-copy infeasible at `90.26 MiB` @ `22/22 ms`):
- `25/25`: `47,983,679 B` (`45.76 MiB`, `+19,125,185 B`, **YES**)
- `22/22`: `52,968,419 B` (`50.51 MiB`, `+14,140,445 B`, **YES**)
- `20/20`: `57,139,295 B` (`54.49 MiB`, `+9,969,569 B`, **YES**)
- `20/25`: `52,475,424 B` (`50.04 MiB`, `+14,633,440 B`, **YES**)
- `25/20`: `52,647,550 B` (`50.21 MiB`, `+14,461,314 B`, **YES**)
- `15/15`: `72,551,561 B` (`69.19 MiB`, `−5,442,697 B`, **NO**)

**Preservation (`badCount: 0`):** **599/599** protected files, **1/1** external V6 DLL (`dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`, hash only), **21/21** `v9` packet pins (`353f304e...`), **6/6** Pass 3 helpers, **912** follow-up records, `empirical-analysis.json` (`267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d`), `attempt.slot-3.json` absent, confirmatory `runs/` absent, `verify-design.mjs` **27/27** (`design.json` `a242cc97...`, **14/14** design mutations `e8d2c3ce...`), and all **9/9** archives (`archive-r1-initial`, `archive-r1-v2`, `archive-p1`..`archive-p7`, incl. `archive-p7/manifest.json` `377114bd...` 39/39).

### Frozen INACTIVE P8 Packet Hashes (`31/31` Distinct Pins; `runs/` Absent)

| Artifact | SHA-256 |
|---|---|
| `packet.json` (`rl-sv-confirmatory-r1-p8`, 31 distinct pins) | `3924a4335b9c0bdd01da7e8518ac57625e8a88438f6ef2f569f255a7c31a3a65` |
| `approval.confirmatory.json` (INACTIVE) | `d0dca1ccd3a66779306d576eac81a165fc846aefa250afa56e0c3dcef025725c` |
| `continuation.fit-1-to-fit-2.json` (INACTIVE template) | `b77775179eff3c9582fe7c846d3b7a6ffc17b69d31b2f84c7bd51dba2c67c29f` |
| `continuation.fit-2-to-heldout-1.json` (INACTIVE template) | `3936bc54c4c09ed02fe3a07197158f989d61227700853e2bafcd2ef1a1467b27` |
| `continuation.heldout-1-to-heldout-2.json` (INACTIVE template) | `8767572701b188fc350e36cc791174c9d21961936ef5e2138959da2919dddba1` |
| `continuation.heldout-2-to-heldout-3.json` (INACTIVE template) | `b892e596bbe5811a7b1a708ef812181675f1ce373b72a412e0a4ad8b586f30b1` |
| `continuation.heldout-3-to-offline.json` (INACTIVE template) | `d1a2210b5cb3601a3f16ff12d53360dd049a84e9b5b24c8f9aba8853d3f3da3f` |
| `continuation.offline-1-to-offline-2.json` (INACTIVE template) | `97dfb0d2cde5d14b6a98a76263d08ce198e62b4fafe9f28b036252d4244e9b5d` |
| `verification.json` | `f2a1cc92cec29a7d3b437b99cf22efe09e9da8abf68e4b213608b5162d44dc1c` |
| `repro-p7-blockers.json` | `8b50d8eaaf92f2420bdbf765ac685659b6f7508d2594c796f8036bd7e92249b1` |
| `archive-p7/manifest.json` (39 files) | `377114bd17023b643e3e38a9cb997e5df9136ebcf32ef1a8c37faaada7b3dbd7` |

---

## 5. Residual Open Items

1. Independent read-only review of **INACTIVE P8 (`rl-sv-confirmatory-r1-p8`)**.
2. Live parent observer process (`LIVE_PARENT_OBSERVER`) — disconnected.
3. Qualified native Windows Win32 `CreateFileW(FILE_SHARE_READ)` non-deletable/non-writable pin provider (`RL_SV_CONFIRMATORY_COLLECTION_PIN_V1`) — unqualified & disconnected (synthetic JS fixture limits explicitly verified in Test 38c).
4. Option C storage policy owner sign-off (deferred; `optionCStoragePolicyApproved: false`).
5. Real serialized 2-node offline-record size qualification (`<= 16,384 B`).
6. Live V6 wiring and separate explicit owner execution approvals per batch and continuation transition.
