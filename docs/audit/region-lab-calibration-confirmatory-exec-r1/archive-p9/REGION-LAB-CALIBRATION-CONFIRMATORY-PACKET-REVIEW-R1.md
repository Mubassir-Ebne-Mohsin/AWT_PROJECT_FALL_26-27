# STRESSFORGE — Region Lab Confirmatory Runner Remediation & Inactive Packet P9 Review (`R1-P9`)

**Date:** 2026-12-27  
**Status:** **INACTIVE P9 — READY FOR INDEPENDENT REVIEW** (`BLOCKED_PENDING_OPTION_C_STORAGE_POLICY_SIGNOFF_AND_LIVE_WIRING`)  
**Packet ID:** `rl-sv-confirmatory-r1-p9`  
**Packet SHA-256:** `a24b8b8bea7b94f64a9b30be8004004f2629acb212031241ab12cf432abb8ac9`  
**Main Approval Receipt (INACTIVE):** `749d90fbef6be26a0a1d64b94c9881541f1a4a139080a97db34bfcca59a27aa3` (`authorized: false`, `attemptsAuthorized: 0`, `authorizedPhysicalCaptures: 0`, `authorizedProbes: 0`, `authorizedOfflinePredictions: 0`, `optionCStoragePolicyApproved: false`)  
**Authoritative Commit Point:** `OBSERVER_ACK_ATOMIC_RENAME`  
**Required Collection Pin Contract:** `RL_SV_CONFIRMATORY_COLLECTION_PIN_V1` (exact positive signal: `PIN_INTACT_CONFIRMED`)  
**Supersedes:** P8 packet `rl-sv-confirmatory-r1-p8` (`3924a4335b9c0bdd01da7e8518ac57625e8a88438f6ef2f569f255a7c31a3a65`, archived untouched under `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p8/`, manifest `61f6acf61fa958069cb24a426fd701b2d3cb7bf43de15b3ae0fd9ff193e73dc3`, 40/40 files verified, `badCount: 0`).

No predictions, prediction screens, simulator/engine calls, physical workloads, captures, host or drift probes, standalone qualification runs, external calls, native compilation/loading, live V6 wiring, receipt activation, real attempt consumption, storage-policy approval, gate changes, commits, or pushes were performed. Option C sign-off remains deferred.

---

## 1. Pre-Fix vs Post-Fix Outcomes for Both P8 Review Blockers

Pre-fix reproduction against unmodified P8: `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p8-blockers.json` (`2aa2f396207018498d49f071707fae20d041bb5dc358d6229f0838f3747eb62d`, `allReproduced: true`).

| Fault Case | Unmodified P8 (Reproduced) | P9 (Post-Fix, Tests 39–40) |
|---|---|---|
| **1a. Transient `lstatSync` `ENOENT` on `fit-1.process-transcript.json` after observer-ack rename** | `fit-1` returned `FAILED` (`PUBLICATION_INVALID_ON_DISK`, `PREDECESSOR_TRANSCRIPT_MISSING_ON_DISK:fit-1`). Reopened accepted; `fit-2` consumed attempt, sentinel `1`. | `isDeterministicValidationError` excludes `*_MISSING_ON_DISK` / `*_INCOMPLETE_ON_DISK`; `reconcileObserverCompletion` unconditionally revokes ack (`RECONCILIATION_FAILED_ACK_REMOVED`). Reopened throws `PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:fit-1`; `fit-2` returns `REJECTED_PREFLIGHT`, `attemptConsumed: false`, sentinel `0`. |
| **1b. Transient `lstatSync` `ENOENT` on `fit-1.finalization.json` after observer-ack rename** | `fit-1` returned `FAILED` (`PUBLICATION_INVALID_ON_DISK`, `PREDECESSOR_FINALIZATION_MISSING_ON_DISK:fit-1`). Reopened accepted; `fit-2` consumed attempt, sentinel `1`. | Unconditionally removes ack (`RECONCILIATION_FAILED_ACK_REMOVED`). Reopened rejects; `fit-2` returns `REJECTED_PREFLIGHT`, `attemptConsumed: false`, sentinel `0`. |
| **1c. Transient `lstatSync` `ENOENT` on `attempt.fit-1.json` & `offline-1.process-transcript.json`** | Same unrevoked `PUBLICATION_INVALID_ON_DISK` path. | Both unconditionally revoke ack (`RECONCILIATION_FAILED_ACK_REMOVED`); reopened rejects; successor returns `REJECTED_PREFLIGHT`, `attemptConsumed: false`, sentinel `0`. |
| **1d. Combined transient transcript `ENOENT` + observer-ack unlink `ENOENT`** | Split-brain risk if unlink returned `existedBefore: false`. | Writes durable `fit-1.finalization-conflict.json` (`RECONCILIATION_FAILED_CONFLICT_RECORDED`); reopened throws `PREDECESSOR_FINALIZATION_CONFLICT:fit-1`; `fit-2` returns `REJECTED_PREFLIGHT`, `attemptConsumed: false`, sentinel `0`. |
| **2a. `unlinkSync` deletes raw stdout then throws `SIMULATED_IO_AFTER_RAW_UNLINK`** | Threw `SIMULATED_IO_AFTER_RAW_UNLINK`, `rawDeleted: false`, `disposed: false`, `cleanupOutcome: null`, `rawExistsAfter: false`, `persistedRowsAfter: 1`. | Wraps `unlinkSync` while collection pin is still held, probes raw via `statIfPresent`, confirms raw gone (`rawDeleted: true`, `rawState: "RAW_DELETED_DESPITE_UNLINK_ERROR"`, `rawDeletionUncertain: false`), runs full post-unlink pin + collection verification, returns `disposed: true`, `cleanupOutcome: "DISPOSED_RECOVERED_AFTER_POST_UNLINK_THROW"`, `postUnlinkDiagnostic` preserving `SIMULATED_IO_AFTER_RAW_UNLINK`, `rows: 1`. Runner records `cleanupOutcome`, `rawState`, `rawDeletionUncertain`, `postUnlinkDiagnostic` on `completedUnits`. |
| **2b. Genuine pre-deletion `unlinkSync` failure (`PRE_UNLINK_EPERM`)** | Threw `PRE_UNLINK_EPERM`, `rawDeleted: false`. | Probes raw (`exists: true`), sets `rawDeleted: false`, `rawState: "RAW_STILL_PRESENT"`, `rawDeletionUncertain: false`, `cleanupOutcome: "UNLINK_FAILED_RAW_RETAINED"`, verifies pin intact, re-throws `PRE_UNLINK_EPERM` with original raw bytes intact. |
| **2c. Uncertain post-unlink state (`unlinkSync` throws & `lstatSync` on raw throws `EIO`)** | Unhandled ambiguity reporting `rawDeleted: false`. | Sets `rawDeleted: null`, `rawDeletionUncertain: true`, `rawState: "RAW_DELETION_UNCERTAIN"`, `cleanupOutcome: "UNLINK_ERROR_RAW_STATE_UNCERTAIN"`, checks `verifyPinIntact('AFTER_UNCERTAIN_UNLINK')`, throws `STDOUT_UNLINK_UNCERTAIN`, releases pin cleanly in `finally`. |
| **2d. Raw `fs` bypass tampers collection + deletes raw + throws** | Failed closed on pin breach (synthetic fixture boundary). | Still fails closed (`COLLECTION_PIN_BREACHED_DURING_STDOUT_UNLINK`, `disposed: false`, `rawDeleted: true`, `cleanupOutcome: "POST_UNLINK_PIN_BREACHED_RAW_DELETED"`, never claims `disposed: true`). Live native Win32 pin provider remains unqualified & disconnected. |

---

## 2. Exact Source Changes

- **[runner.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1/runner.mjs)**:
  - `isDeterministicValidationError`: excludes all `*_MISSING_ON_DISK` and `*_INCOMPLETE_ON_DISK` codes so transient missing-file lookups are never treated as definitive content errors.
  - `reconcileObserverCompletion`: enforces unconditional revocation invariant — NEVER returns `FAILED` without either removing `observer-ack.json` (`existedBefore === true && removed === true` -> `RECONCILIATION_FAILED_ACK_REMOVED`), confirming observer threw before ack existed (`PUBLICATION_FAILED_NO_ACK`), or writing durable `finalization-conflict.json` (`RECONCILIATION_FAILED_CONFLICT_RECORDED`), throwing `UNRECONCILABLE_OBSERVER_ACK_STORAGE_FAILURE` if both fail.
  - `completedUnits`: records `rawState` and `rawDeletionUncertain` alongside `cleanupOutcome` and `postUnlinkDiagnostic` (in-memory return metadata; `0 B` storage delta).
- **[storage-store.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1/storage-store.mjs)**:
  - `createBoundedStdoutWriter` / `disposeAfterVerifiedCommit`: wraps `fsOps.unlinkSync(absPath)` in `try/catch` while collection pin is still held, probes raw via `statIfPresent`, distinguishes `RAW_STILL_PRESENT`, `RAW_DELETED_DESPITE_UNLINK_ERROR` (running full post-unlink pin + collection verification, including combined post-unlink throw + read EIO recovery), and `RAW_DELETION_UNCERTAIN` (`rawDeleted: null`, `rawDeletionUncertain: true`, `STDOUT_UNLINK_UNCERTAIN`), and exposes `rawDeleted`, `rawState`, `rawDeletionUncertain`, `cleanupOutcome`, and `postUnlinkDiagnostic` on both the return value and `writer.getStats()`.

---

## 3. Regressions & Sequential Behavioral Mutations

- **Syntax (`node --check`):** **8/8** PASS; **72/72** unique mutation anchors pre-verified.
- **Sequential test suite (`--max-old-space-size=256 --test-concurrency=1`):** [review.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/review.tap) (UTF-8 LF, BOM-free, `d2c61ba566a4c88b00a22ef3075d9e7ce32cee305530308ce7b7f032659f652c`) — **40/40 PASS** (`0` fail/cancelled/skipped/todo, `254,755 ms`, first run).
- **Sequential behavioral mutations:** [mutations.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/mutations.json) (`19e523c673c83b57b803ba5e4447d66db5c0cc92a3b7c90dbe5a0ac67c99ad61`) — **72/72 `BEHAVIORAL (TARGETED)`** (`concurrency: 1`, `oldSpaceMiB: 256`, baseline `192,723 ms`, `0` survivors/equivalent/syntax/timeout/infra).
- **Test-count reporting:** `minTestsExecuted: 1`, `maxTestsExecuted: 2`, `totalTestsExecuted: 73` — **`RM_25_ADMIT_STORAGE_AFTER_ATTEMPT_CONSUMPTION` ran 2 tests** (matching `pattern: '^(19|20)\\.'`), while the other 71 mutants ran 1 test each.
- **All 6 new P9 mutants (`RM_67`–`RM_72`, all `BEHAVIORAL` / `TARGETED` / `testsExecutedCount: 1`):**
  - `RM_67_TREAT_TRANSCRIPT_MISSING_AS_DEFINITIVE_WITHOUT_REVOCATION` (Test 39, 1466 ms)
  - `RM_68_TREAT_FINALIZATION_MISSING_AS_DEFINITIVE_WITHOUT_REVOCATION` (Test 39, 1021 ms)
  - `RM_69_SKIP_UNLINK_ERROR_DISK_RECONCILIATION` (Test 40, 792 ms)
  - `RM_70_REPORT_RAW_DELETED_FALSE_AFTER_POST_UNLINK_THROW` (Test 40, 972 ms)
  - `RM_71_MASK_UNCERTAIN_RAW_PROBE_AS_FALSE` (Test 40, 1019 ms)
  - `RM_72_SKIP_PIN_CHECK_ON_RECOVERED_POST_UNLINK_THROW` (Test 40, 1614 ms)
- **Updated existing mutant anchor:** `RM_54_BYPASS_RECONCILIATION_REVOCATION_ON_READ_ERROR` (Test 34, 1450 ms, `BEHAVIORAL`) and `RM_58_RELEASE_PIN_BEFORE_RAW_UNLINK` (Test 35, 778 ms, `BEHAVIORAL`) updated to match the refactored lines while preserving exact behavioral intent.

---

## 4. Storage Projections (0 B Delta vs P8) & Preservation

All six execution-order scenarios match P8 to the exact byte (`0 B` delta; unchanged `64 MiB` = `67,108,864 B` cap; `65,536 B` invocation metadata cap; dual-copy infeasible at `22/22 ms`):
- `25/25`: `47,983,679 B` (`45.76 MiB`, `+19,125,185 B`, **YES**)
- `22/22`: `52,968,419 B` (`50.51 MiB`, `+14,140,445 B`, **YES**)
- `20/20`: `57,139,295 B` (`54.49 MiB`, `+9,969,569 B`, **YES**)
- `20/25`: `52,475,424 B` (`50.04 MiB`, `+14,633,440 B`, **YES**)
- `25/20`: `52,647,550 B` (`50.21 MiB`, `+14,461,314 B`, **YES**)
- `15/15`: `72,551,561 B` (`69.19 MiB`, `−5,442,697 B`, **NO**)

**Preservation (`badCount: 0`):** **599/599** protected files, **1/1** external V6 DLL (`dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`, hash only), **21/21** `v9` packet pins (`353f304e...`), **6/6** Pass 3 helpers, **912** follow-up records, `empirical-analysis.json` (`267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d`), `attempt.slot-3.json` absent, confirmatory `runs/` absent, Codex's `repro-p6-blockers.json` untouched, `verify-design.mjs` **27/27** (`design.json` `a242cc97...`, **14/14** design mutations `e8d2c3ce...`), and all **10/10** archives (`archive-r1-initial`, `archive-r1-v2`, `archive-p1`..`archive-p8`, incl. `archive-p8/manifest.json` `61f6acf6...` 40/40).

### Frozen INACTIVE P9 Packet Hashes (`32/32` Distinct Pins; `runs/` Absent)

| Artifact | SHA-256 |
|---|---|
| `packet.json` (`rl-sv-confirmatory-r1-p9`, 32 distinct pins) | `a24b8b8bea7b94f64a9b30be8004004f2629acb212031241ab12cf432abb8ac9` |
| `approval.confirmatory.json` (INACTIVE) | `749d90fbef6be26a0a1d64b94c9881541f1a4a139080a97db34bfcca59a27aa3` |
| `continuation.fit-1-to-fit-2.json` (INACTIVE template) | `0f3c5d0e0e1f513f534aa5b92b65a8ea646d587b1aa85eb07304ba92eefc82be` |
| `continuation.fit-2-to-heldout-1.json` (INACTIVE template) | `d6366b2efe7e0fb9e7bddb3348b98bab2837448790e2963b412e42444c3671bf` |
| `continuation.heldout-1-to-heldout-2.json` (INACTIVE template) | `cd004c89895a2c2dadb96cdb36b5cdeac6fe0f818dd12ff2c9ad5e0e9b6bb2e7` |
| `continuation.heldout-2-to-heldout-3.json` (INACTIVE template) | `3ffa157c9902c2b8c44fc3b2d1f3a812ef9471b22374861ca17a39305cdd992d` |
| `continuation.heldout-3-to-offline.json` (INACTIVE template) | `9518f46e817fe84db9e80054c353ca7dcd9a679cd656caba835e7f23dbf9f627` |
| `continuation.offline-1-to-offline-2.json` (INACTIVE template) | `f4443271377dc4163045e493bb2c83b4fa78788b83cc8f9653f453a4e346117b` |
| `verification.json` | `1c27c91e8b98a7edd0329e93c5c17abaa1fb23f8089e5a71fa4a139e96261879` |
| `repro-p8-blockers.json` | `2aa2f396207018498d49f071707fae20d041bb5dc358d6229f0838f3747eb62d` |
| `archive-p8/manifest.json` (40 files) | `61f6acf61fa958069cb24a426fd701b2d3cb7bf43de15b3ae0fd9ff193e73dc3` |

---

## 5. Residual Open Items

1. Independent read-only review of **INACTIVE P9 (`rl-sv-confirmatory-r1-p9`)**.
2. Live parent observer process (`LIVE_PARENT_OBSERVER`) — disconnected.
3. Qualified native Windows Win32 `CreateFileW(FILE_SHARE_READ)` non-deletable/non-writable pin provider (`RL_SV_CONFIRMATORY_COLLECTION_PIN_V1`) — unqualified & disconnected (synthetic JS fixture limits explicitly verified in Test 40d).
4. Option C storage policy owner sign-off (deferred; `optionCStoragePolicyApproved: false`).
5. Real serialized 2-node offline-record size qualification (`<= 16,384 B`).
6. Live V6 wiring and separate explicit owner execution approvals per batch and continuation transition.
