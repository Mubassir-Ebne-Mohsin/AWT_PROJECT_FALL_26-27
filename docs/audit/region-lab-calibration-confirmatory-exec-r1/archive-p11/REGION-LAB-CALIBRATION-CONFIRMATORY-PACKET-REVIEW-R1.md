# STRESSFORGE — Region Lab Confirmatory Runner Architectural Remediation & Inactive Packet P11 Review (`R1-P11`)

**Date:** 2026-12-27  
**Status:** **INACTIVE P11 — READY FOR INDEPENDENT REVIEW** (`BLOCKED_PENDING_OPTION_C_STORAGE_POLICY_SIGNOFF_AND_LIVE_WIRING`)  
**Packet ID:** `rl-sv-confirmatory-r1-p11`  
**Packet SHA-256:** `d7c793d125daf73f2fd9b4e6f2c6955c6b0fdac73d1ee41d663f8705f8625ccd`  
**Main Approval Receipt (INACTIVE):** `1e6d430c863b64db9da70e6cc1db6f185219012510d4e19db583d0a465059212` (`authorized: false`, `attemptsAuthorized: 0`, `authorizedPhysicalCaptures: 0`, `authorizedProbes: 0`, `authorizedOfflinePredictions: 0`, `optionCStoragePolicyApproved: false`, `automaticRetry: false`)  
**Authoritative Commit Point:** `CONTINUATION_GRANT_ATOMIC_RENAME`  
**Required Collection Pin Contract:** `RL_SV_CONFIRMATORY_COLLECTION_PIN_V1` (exact positive signal: `PIN_INTACT_CONFIRMED`)  
**Supersedes:** P10 packet `rl-sv-confirmatory-r1-p10` (`b090a86bd8fcfa9d9332ac606319f41c3878cda99aa33547c3a11751bdc8185d`, archived untouched under `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p10/`, manifest `5a25857a61e071405ff00b4a5ab0bcf3c44718b193127379261337830cedcda7`, 45/45 files verified, `badCount: 0`).

No predictions, prediction screens, simulator/engine calls, physical workloads, captures, host or drift probes, standalone qualification runs, external calls, native compilation/loading, live V6 wiring, receipt activation, real attempt consumption, storage-policy approval, gate changes, commits, or pushes were performed. Option C sign-off remains deferred.

---

## P11 Summary — Both P10 Independent-Review Blockers Eliminated Architecturally

1. **Pre-fix reproduction against untouched P10 (`repro-p10-blockers.json` `8988e7cbc13694b413411327ef97944ad374f6f85a006c02fe939c2cb900f4b1`, `allReproduced: true`):**
   - **Blocker 1 (Negative conflict check):** `fit-1` returned `FAILED` with `fit-1.finalization-conflict.json` and `fit-1.observer-ack.json` on disk. Clean reopen threw `PREDECESSOR_FINALIZATION_CONFLICT:fit-1`. Making **one** `lstatSync` lookup return `ENOENT` for `fit-1.finalization-conflict.json` during `fit-2` preflight allowed `fit-2` to consume its attempt (`attemptConsumed: true`) and call the worker sentinel once (`sentinelCalls: 1`).
   - **Blocker 2 (In-memory raw reservations):** P9 cleanup fault preserved the `194`-byte raw file and recorded `origReserved: 2025`. After reopening, `reopenedReserved: 0`. With `readdirSync` omitting `fit_C_1.stdout.ndjson`, `reserveBytes(67108447, 'OVER_CAP_BY_1B')` succeeded despite `actualDiskBytes + requestedBytes = 67,108,865` (`64 MiB + 1 B`).

2. **P11 Architectural Fixes (`calibration/region-lab/pilots/service-variability-confirmatory-r1/`):**
   - **Positive-only continuation proof (`CONTINUATION_GRANT_ATOMIC_RENAME`):**
     - `contract.mjs`: added `CONTINUATION_GRANT_FORMAT` (`RL_SV_CONFIRMATORY_CONTINUATION_GRANT_R1`), `RAW_RESERVATION_FORMAT` (`RL_SV_CONFIRMATORY_RAW_RESERVATION_R1`), `RAW_RESERVATION_MAX_BYTES = 512`, and set `AUTHORITATIVE_COMMIT_POINT = 'CONTINUATION_GRANT_ATOMIC_RENAME'`.
     - `storage-store.mjs`: `writeObserverAck` now enforces `eligibleForContinuation === false` (attestation only, never standalone continuation authorization). Added `verifyObserverAckForGrant`, `writeContinuationGrant` (atomic rename strictly AFTER on-disk verification & `verifyStudyIntegrity()`), and 4-probe `corroborateContinuationGrantAbsence`. `verifyAuthoritativeUnitCompletion` unconditionally requires a valid, bound `continuation-grant.json` (`PREDECESSOR_CONTINUATION_GRANT_MISSING_ON_DISK`), so transient `ENOENT` on `finalization-conflict.json` or complete conflict deletion still fails closed. `getInvocationMetadataBytes` now includes `<safe>.continuation-grant.json` and uses `statIfPresent` (no `existsSync` bypass).
     - `runner.mjs`: `verifyContinuationApproval`, `verifyPredecessorOnDisk`, `verifyCompletedUnitForContinuation`, and all 6 continuation templates bind `priorContinuationGrantSha256`. `reconcileObserverCompletion` publishes `continuation-grant.json` only after `verifyObserverAckForGrant` + `verifyStudyIntegrity()` succeed; pre-grant failures never create a grant and record a verified conflict (or retain `study.lock.json`); ambiguous post-grant-rename errors reconcile from disk if valid, otherwise retain `study.lock.json` and throw `UNRECONCILABLE_CONTINUATION_GRANT_STORAGE_FAILURE`.
   - **Durable write-ahead raw storage reservations (`storage-reservations/<safe>.raw-reservation.json`):**
     - `storage-store.mjs`: `createBoundedStdoutWriter` writes a self-hashed `RAW_ACTIVE` reservation (`<= 512` B) **before** opening the raw stdout file, updates it on `close()`, retains it on any failed/uncertain disposal (even if the update hits `ENOSPC`), and unlinks it only after clean verified disposal + post-unlink pin/collection verification. `loadPersistedRawReservations()` reloads `storage-reservations/` (failing closed on `EIO`, symlinks, unexpected files, or tampered hashes) and runs a direct-probe fallback from `captures/` and `tmp-stdout/` (guarded against `tmp-stdout/` `readdirSync` `EIO` so a faulted raw dir cannot mask healthy reservations). `sumDirBytesTracked` tracks resolved paths via `Map` (`path -> size`), `getUncertainRawReservedBytes()` returns the persisted + in-memory floor, and `getEffectiveChargedBytes()` adds `max(0, floor - seenSize)` so `readdirSync` omission of raw files or reservation listings can never under-charge. `admitFittingPhaseStorage`, `verifyAndAdmitRemainingStudyStorage`, and `runner.mjs` fallback/offline admission all charge `getEffectiveChargedBytes()`.

3. **P11 Verification & Preservation:**
   - **Syntax:** **10/10** JS files OK.
   - **Offline Fault Matrix:** `fault-matrix.json` (`2f03af5ed01b5a825d45bfbf535e1f7781ce4c90401cb7c3f6de2c4fbddcf67e`) — **70/70 AGREED, 0 DISAGREEMENTS** (`continuation_grant: 8`, `raw_deletion_cleanup: 13`, `interruption_restart: 10`, `combined: 17`, `positive_control: 8`, `excluded: 4`; covers exact P10 Blocker 1 conflict-`ENOENT` during `fit-2` preflight, exact P10 Blocker 2 reopen omit-raw & res-dir `cap+1B`, and res-dir `EIO`).
   - **Sequential Tests:** `review.tap` (`90cbf708d4de9add6bab811ab9f46a14a0acea9ec7087d6fdc09ba0518d01403`, UTF-8 LF BOM-free) — **46/46 PASS, 0 fail, 0 skip** (`165.7 s`; initial `39/46` run `review-p11-run1.tap` `9b73e1feaff160cfece1fac80d773cec3da6a5d064d98fc373127a0100067fa4` retained).
   - **Sequential Behavioral Mutations:** `mutations.json` (`96a15ca52072d72f0f618bf9d65cb1688403ccb043156578aa28da1a4289ab8d`) — **92/92 `BEHAVIORAL (TARGETED)`** (`minTestsExecuted: 1`, `maxTestsExecuted: 1`, `totalTestsExecuted: 92`, `0` survivors/equivalent/syntax/timeout/infra; initial `91/92` run `mutations-p11-run1.json` `817f7676870a22d9fa64ebb269ad2071243ea0aa527266a08d1ab971e8f812d3` retained after strengthening Test 46b to assert `RAW_ACTIVE` write-ahead file before `writeRow()`/`close()`).
   - **Frozen INACTIVE P11 Packet:** `packet.json` (`d7c793d125daf73f2fd9b4e6f2c6955c6b0fdac73d1ee41d663f8705f8625ccd`, **36/36** distinct pins), `approval.confirmatory.json` (`1e6d430c863b64db9da70e6cc1db6f185219012510d4e19db583d0a465059212`), **6** inactive continuation templates (`priorContinuationGrantSha256: null`), `verification.json` (`684e7bd36667ff779d484837e4d3388f43a4e6048a4967408f3b6ee06db37974`), `runs/` absent. Launcher fails closed (`CONFIRMATORY_PACKET_BLOCKED:BLOCKED_PENDING_OPTION_C_STORAGE_POLICY_SIGNOFF_AND_LIVE_WIRING`).
   - **Exact Option C steady-state storage peaks (0 B delta vs P10; unchanged `64 MiB` cap; all 5 admitted failure-path peaks `<= 64 MiB`):** `25/25: 47,983,679 B`, `22/22: 52,968,419 B`, `20/20: 57,139,295 B`, `20/25: 52,475,424 B`, `25/20: 52,647,550 B`, `15/15: 72,551,561 B` std / rejected.
   - **Preservation:** **12/12** archives verified (`badCount: 0`), **599/599** protected files, external V6 DLL (`dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`), **21/21** `v9` pins, **6/6** Pass 3 helpers, **912** follow-up records, `empirical-analysis.json` (`267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d`), `attempt.slot-3.json` absent, `repro-p6-blockers.json` (`d2db6e08d04da185f245e09f7560e767eaeac2eb750eea505cfde637fefffd52`) untouched, `verify-design.mjs` **27/27** checks & **45/45** invalid designs rejected (`design.json` `a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac`).
   - **Still open before any live execution:** Option C owner policy sign-off, offline-record size qualification, live V6 launcher + qualified native Win32 `FILE_SHARE_READ` pin + live parent observer wiring, independent review of inactive P11, and separate owner execution authorization per batch/transition.

---

# Prior Revision History — P10 (`R1-P10`)

**Date:** 2026-12-27  
**Status:** **SUPERSEDED BY P11** (`BLOCKED_PENDING_OPTION_C_STORAGE_POLICY_SIGNOFF_AND_LIVE_WIRING`)  
**Packet ID:** `rl-sv-confirmatory-r1-p10`  
**Packet SHA-256:** `b090a86bd8fcfa9d9332ac606319f41c3878cda99aa33547c3a11751bdc8185d`  
**Main Approval Receipt (INACTIVE):** `130ea3220892a19d99c50602052b1f69f52b964c68e79f60607688012dda4546` (`authorized: false`, `attemptsAuthorized: 0`, `authorizedPhysicalCaptures: 0`, `authorizedProbes: 0`, `authorizedOfflinePredictions: 0`, `optionCStoragePolicyApproved: false`, `automaticRetry: false`)  
**Authoritative Commit Point:** `OBSERVER_ACK_ATOMIC_RENAME`  
**Required Collection Pin Contract:** `RL_SV_CONFIRMATORY_COLLECTION_PIN_V1` (exact positive signal: `PIN_INTACT_CONFIRMED`)  
**Supersedes:** P9 packet `rl-sv-confirmatory-r1-p9` (`a24b8b8bea7b94f64a9b30be8004004f2629acb212031241ab12cf432abb8ac9`, archived untouched under `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p9/`, manifest `2e42408db1190ebc3b7d2adbca297bad04106f16ff5edf6e3d36dd36ac7b2537`, 41/41 files verified, `badCount: 0`).

No predictions, prediction screens, simulator/engine calls, physical workloads, captures, host or drift probes, standalone qualification runs, external calls, native compilation/loading, live V6 wiring, receipt activation, real attempt consumption, storage-policy approval, gate changes, commits, or pushes were performed. Option C sign-off remains deferred.

---

## 1. Authoritative Completion & Cleanup Decision Table (Section 3)

Shared root cause in P9: uncertain filesystem responses (`obsErr`, single `ENOENT`, `EIO`, missing conflict file) could be interpreted as definite outcomes. P10 enforces agreement across the runner, persisted disk evidence, reopened verifier, fit reconstruction, successor preflight, and storage accounting:

| State | Evidence Required | Runner Outcome | Reopened Store | Successor Eligibility | Attempt State | Cleanup State | Charged Storage Bytes |
|---|---|---|---|---|---|---|---|
| **Verified Completed** | Complete bound `attempt` + `transcript` + provisional `finalization` + valid `observer-ack` + no foreign `study.lock.json` + no active conflict + `verifyStudyIntegrity()` OK | `VERIFIED_COMPLETED` (`eligibleForContinuation: true`; callback mismatch / post-publish throw preserved in `postPublishDiagnostic`) | Accepted (identical digests & timing) | Eligible (with owner-approved continuation receipt) | Consumed (single-use) | Verified removed (`DISPOSED_VERIFIED_CLEAN`, `DISPOSED_RECOVERED_AFTER_POST_UNLINK_THROW`, or read-error recovery) | Actual disk bytes (`sumDirBytes`) |
| **Failed — Ack Removed + Defense-in-Depth Conflict** | Reconciliation failed; `removeUnverifiedObserverAck` returned `existedBefore: true, removed: true` AND `writeAndVerifyFinalizationConflict` (`REVOKED_ACK_REMOVED_DEFENSE_IN_DEPTH`) read back verified | `FAILED` (`eligibleForContinuation: false`, `conflictRecorded: true`) | Rejected (`PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK`, or `PREDECESSOR_FINALIZATION_CONFLICT` if lying unlink left ack!) | Blocked (`0` attempts, `0` sentinels) | Consumed (no retry) | N/A or retained/uncertain logged in `failedUnitCleanup` | Actual disk bytes + uncertain raw reserve |
| **Failed — Conflict Recorded (Uncertain / Contradictory Ack or `obsErr`)** | Reconciliation failed without proven ack removal; `writeAndVerifyFinalizationConflict` read back verified (`REVOKED_OBSERVER_PUBLICATION_FAILED_OR_UNVERIFIED` / `REVOKED_UNVERIFIED_OBSERVER_LOOKUP` / `REVOKED_RECONCILIATION_FAILURE`) | `FAILED` (`eligibleForContinuation: false`, `durableDecision: "FAILED_CONFLICT_RECORDED"`, `ackAbsenceProven: false`) | Rejected (`PREDECESSOR_FINALIZATION_CONFLICT`) | Blocked (`0` attempts, `0` sentinels) | Consumed (no retry) | N/A or retained/uncertain logged in `failedUnitCleanup` | Actual disk bytes + uncertain raw reserve |
| **Unreconcilable — Conflict Write/Verify Failed** | `writeAndVerifyFinalizationConflict` throws (`ENOSPC`/`EIO`/`EACCES`/read-back mismatch/metadata cap) | Throws `UNRECONCILABLE_OBSERVER_ACK_STORAGE_FAILURE`; **`study.lock.json` retained** | Rejected (`PREDECESSOR_STUDY_LOCK_UNRESOLVED`) | Blocked (`STUDY_LOCK_HELD`, `0` attempts, `0` sentinels) | Consumed (no retry) | Retained | Actual disk bytes + uncertain raw reserve |
| **Unresolved Crash / Lock Release Failure** | `study.lock.json` remains on disk (`release()` threw or process interrupted mid-flight) | Throws or leaves lock on disk | Rejected (`PREDECESSOR_STUDY_LOCK_UNRESOLVED`) | Blocked (`STUDY_LOCK_HELD`, `0` attempts, `0` sentinels) | Consumed if created (no retry) | Retained | Actual disk bytes (incl. any raw file) |
| **Cleanup — Confirmed Removal (4 Probes)** | `unlinkSync` succeeded (`!stat && !inDir`), OR `unlinkSync` threw and **all 4** independent checks (`lstat #1`, `readdir`, `open`, `lstat #2`) unanimously report absent + pin intact + collection verified | `disposed: true`, `rawDeleted: true`, `rawDeletionUncertain: false` | N/A (unit continues if other checks pass) | Depends on unit/batch completion | Normal | `RAW_DELETED` or `RAW_DELETED_DESPITE_UNLINK_ERROR` | Collection bytes only |
| **Cleanup — Confirmed Retention / Silent No-op** | `unlinkSync` threw and all 4 probes confirm present (`UNANIMOUS_PRESENT`), OR `unlinkSync` returned ok but file still exists (`UNLINK_NOOP_RAW_STILL_PRESENT`) | Throws; `disposed: false`, `rawDeleted: false`, `rawDeletionUncertain: false`; raw bytes intact | Unit failed (conflict recorded) | Blocked (`0` attempts, `0` sentinels) | Consumed (no retry) | `RAW_STILL_PRESENT` (`failedUnitCleanup` persisted in transcript & summary) | Collection + full retained raw bytes |
| **Cleanup — Contradictory / Probe Error Uncertain** | `probe1` returned `ENOENT` while `readdir`/`open`/`probe2` saw raw (`CONTRADICTORY_PRESENT`), OR any probe threw non-`ENOENT` (`PROBE_ERROR_UNCERTAIN`) | Throws `STDOUT_UNLINK_UNCERTAIN*`; `disposed: false`, `rawDeletionUncertain: true` (`rawDeleted: false` contradictory / `null` probe-error) | Unit failed (conflict recorded) | Blocked (`0` attempts, `0` sentinels) | Consumed (no retry) | `RAW_STILL_PRESENT_AFTER_CONTRADICTORY_PROBE` or `RAW_DELETION_UNCERTAIN` (`failedUnitCleanup` persisted) | Disk bytes + `uncertainRawReservations` (`max(bytesWritten, maxTotalBytes)` if unobserved) |

### Filesystem Guarantees & Fault Model
- Assumes POSIX/NTFS single-file atomic `renameSync` within the same directory after `writeAllSync` + `fsyncSync`, and exclusive `openSync(..., 'wx')` creation for `study.lock.json`, attempts, and collections.
- **Does NOT assume** a thrown exception, single `ENOENT`, `existsSync`, or absent conflict file proves what happened on disk; **does NOT assume** a JS synthetic pin enforces OS-level locking (live Windows native `CreateFileW(FILE_SHARE_READ)` provider remains unqualified & disconnected).
- **Explicitly excluded from offline simulation** (recorded in `fault-matrix.json`): (1) power loss mid-OS page flush, (2) real Win32 `FILE_SHARE_READ` kernel enforcement, (3) physical workload / V6 subprocess crashes, and (4) true multi-PID concurrent `SIGKILL` OS scheduling races.

---

## 2. Pre-Fix vs Post-Fix Outcomes (Both Exact P9 Failures)

Pre-fix reproduction against unmodified P9: [repro-p9-blockers.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p9-blockers.json) (`e0ad4bb6303f1a66eefd1fb00e334329dbe0bc9a5625d25ac84e4e6abb205fdc`, `allReproduced: true`).

| Case | Unmodified P9 (Reproduced) | P10 (Post-Fix, Tests 41–44 & Fault Matrix) |
|---|---|---|
| **A1. `fit-1 → fit-2` post-rename throw + `ENOENT` on `lstat`/`unlink`/post-remove `lstat`** | `fit-1` returned `FAILED` / `PUBLICATION_FAILED_NO_ACK` (`ackExists: true`, `conflictExists: false`); reopened accepted; `fit-2` consumed attempt & hit sentinel (`1`). | `fit-1` returns `FAILED` (`durableDecision: "FAILED_CONFLICT_RECORDED"`, `conflictRecorded: true`, `ackAbsenceProven: false`); reopened rejects (`PREDECESSOR_FINALIZATION_CONFLICT:fit-1`); `fit-2` `REJECTED_PREFLIGHT`, `attemptConsumed: false`, sentinel `0`. |
| **A2. Control (`EIO` readback + contradictory `ENOENT`)** | Wrote conflict (`RECONCILIATION_FAILED_CONFLICT_RECORDED`); reopened rejected; `fit-2` `attemptConsumed: false`, sentinel `0`. | Preserved passing control (`PREDECESSOR_FINALIZATION_CONFLICT:fit-1`, `0` attempts, `0` sentinels). |
| **A3. `offline-1 → offline-2` post-rename throw + all `ENOENT`** | `offline-1` returned `FAILED` / `PUBLICATION_FAILED_NO_ACK`; reopened accepted; `offline-2` consumed attempt & hit sentinel (`1`). | Verified conflict persisted; reopened rejects (`PREDECESSOR_FINALIZATION_CONFLICT:offline-1`); `offline-2` `REJECTED_PREFLIGHT`, `attemptConsumed: false`, sentinel `0`. |
| **A4. Fit reconstruction with failed `fit-1`** | Accepted failed `fit-1`, reconstructed `4020/4020` fits. | Rejects with `PREDECESSOR_FINALIZATION_CONFLICT:fit-1`. |
| **A5. Conflict write `ENOSPC` / read-back `EIO`** | Not retained. | Throws `UNRECONCILABLE_OBSERVER_ACK_STORAGE_FAILURE`; retains `study.lock.json`; reopened rejects (`PREDECESSOR_STUDY_LOCK_UNRESOLVED`); `fit-2` rejects (`STUDY_LOCK_HELD`, `0` attempts, `0` sentinels). |
| **B1. `fit/C/1` pre-unlink `EIO` (raw untouched) + single misleading `lstatSync` `ENOENT`** | Returned `disposed: true`, `rawDeleted: true`, `rawDeletionUncertain: false`, `DISPOSED_RECOVERED_AFTER_POST_UNLINK_THROW`, while raw remained (`194 B`, exact original bytes, `rows: 1`). | 4-probe `corroborateRawAbsence` detects `CONTRADICTORY_PRESENT`; throws `STDOUT_UNLINK_UNCERTAIN_CONTRADICTORY_PROBE`; `disposed: false`, `rawDeleted: false`, `rawDeletionUncertain: true`, `rawState: "RAW_STILL_PRESENT_AFTER_CONTRADICTORY_PROBE"`, raw intact (`194 B`), `rows: 1`, `failedUnitCleanup` saved in transcript & runner summary, uncertain bytes reserved. |
| **B2. Positive controls (`normal`, `del-then-throw`, `read-eio`, `pre-fail`)** | All 4 passed. | All 4 preserved passing. |

---

## 3. Exact Source Changes & Parameterized Offline Fault Matrix

- **[storage-store.mjs](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1/storage-store.mjs)**:
  - `writeAllSync` (`:88`) used by `writeAtomicBuffer` (`:100`) and `consumeUnitAttemptAtomic` (`:1821`, cleans up partial attempt file if write fails before `fsyncSync`; retains if `fsyncSync` throws after write).
  - `computeFailurePathPeakScenario` + `failurePathPeaksByScenario` (incl. `offline-slot-{1,2}:fail-plus-meta`).
  - `corroborateRawAbsence` (4-probe read-only corroboration: `lstat #1`, `readdir`, `open`, `lstat #2`, keeping `PROBE_ERROR_UNCERTAIN` when `anyError` with neither `lstat` reporting `false` so Tests 40c & 42d pass while Failure B hits `CONTRADICTORY_PRESENT`), silent no-op `unlinkSync` check, `uncertainRawReservations`, `getUncertainRawReservedBytes`, and `getEffectiveChargedBytes` wired into `reserveBytes` and `verifyStudyIntegrity`.
  - `writeAndVerifyFinalizationConflict`, `allowedActiveLockInvocationId` propagation across `verifyAuthoritativeUnitCompletion`, `loadAndVerifyPersistedFitSegments`, and `verifyAndAdmitRemainingStudyStorage`, plus defense-in-depth conflict check rejecting lying `unlinkSync` leaving `observer-ack.json` on disk.
- **[runner.mjs](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1/runner.mjs)**:
  - Unconditional `writeAndVerifyFinalizationConflict` in `reconcileObserverCompletion` + `retainStudyLock = true` on conflict write/verify failure; `allowedActiveLockInvocationId: invocationId` passed at all active-lock verification sites.
  - `failedUnitCleanup` & `chargedStudyBytes` captured on both `transcriptPayload` and runner return summary (even if `readdirSync` throws persistent `EIO`).
- **[fault-matrix.mjs](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/fault-matrix.mjs)** → **[fault-matrix.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/fault-matrix.json)** (`273e884b6271c543493e53072286da196cbd948679715dba069adf7becc6f07b`):
  - **60/60 AGREED, 0 DISAGREEMENTS** (`excludedCases: 4`).
  - **By operation:** `attempt_create: 6`, `provisional_transcript: 6`, `provisional_finalization: 7`, `observer_ack: 10`, `conflict_publication: 3`, `study_lock_release: 3`, `raw_deletion_cleanup: 11`, `collection_commit: 4`, `transitions_and_controls: 10`.
  - **By phase:** `before_effect: 26`, `after_effect: 28`, `interruption_restart: 6`.
  - **By kind:** `single: 38`, `combined: 14`, `positive_control: 8` (all 6 transition templates verified positive, plus fit reconstruction `+/-`, partial offline resume, and interrupted `admitted/` marker).

---

## 4. Tests, First-Run Failures & Sequential Behavioral Mutations

- **Syntax (`node --check`):** **9/9** PASS; **82/82** unique mutation anchors pre-verified.
- **Sequential test suite (`--max-old-space-size=256 --test-concurrency=1`):** [review.tap](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/review.tap) (UTF-8 LF, BOM-free, `c80a254f0e66bc654d4af51f23785ce370a5fae9072c4c9f3e9d41a9608b1696`) — **44/44 PASS** (`0` fail/cancelled/skipped/todo, `370,768 ms`).
  - **Retained initial failure:** [review-p10-run1.tap](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/review-p10-run1.tap) (`4da39699790ab18ac5757f239bba2cbc7d95133ab46f7016e8ac5f951a07eda2`, `40/44`: Tests 40c & 42d `corroborateRawAbsence` precedence, Test 43 `offline-slot-{1,2}` metadata step in `computeFailurePathPeakScenario`, Test 44 missing `pathToFileURL` import).
- **Sequential behavioral mutations:** [mutations.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/mutations.json) (`7b5f7d4ae607fd365e1beeeaa147ef17e0c1cd598e7e272b9750e2aca4d5107f`) — **82/82 `BEHAVIORAL (TARGETED)`** (`concurrency: 1`, `oldSpaceMiB: 256`, `FULL_TIMEOUT_MS: 600000`, baseline `484,940 ms`, `0` survivors/equivalent/syntax/timeout/infra).
  - **Test-execution counts:** `minTestsExecuted: 1`, `maxTestsExecuted: 1`, `totalTestsExecuted: 82`, `multiTestMutants: []` (`RM_25` targeted cleanly to `^20\.`, verified behavioral in `19.2 s` isolated / `21.4 s` in full run; earlier combined `^(19|20)\.` hit 180 s timeout under 256 MiB pressure).
  - **All 10 new P10 mutants (`RM_73`–`RM_82`, all `BEHAVIORAL` / `TARGETED` / `1` test each):** `RM_73` (`1207 ms`), `RM_74` (`1986 ms`), `RM_75` (`5631 ms`), `RM_76` (`3225 ms`), `RM_77` (`2411 ms`), `RM_78` (`1216 ms`), `RM_79` (`2000 ms`), `RM_80` (`1160 ms`), `RM_81` (`824 ms`), `RM_82` (`17849 ms`).

---

## 5. Storage Projections, Failure-Path Peaks & Preservation

All six execution-order scenarios match P9 to the exact byte (`0 B` delta; unchanged `64 MiB` = `67,108,864 B` cap; `65,536 B` metadata cap; `16,384 B` offline record cap; dual-copy infeasible at `22/22 ms`):

| Scenario | Standard Peak (0 B Δ vs P9) | Worst-Case Failure Peak | Admitted (`<= 64 MiB`) | Worst Failure Step |
|---|---:|---:|---|---|
| `25/25` | `47,983,679 B` (`45.76 MiB`) | `47,983,679 B` (`45.76 MiB`) | **YES** | `offline-slot-2:fail-plus-meta` |
| `22/22` | `52,968,419 B` (`50.51 MiB`) | `52,968,419 B` (`50.51 MiB`) | **YES** | `offline-slot-2:fail-plus-meta` |
| `20/20` | `57,139,295 B` (`54.49 MiB`) | `57,139,295 B` (`54.49 MiB`) | **YES** | `offline-slot-2:fail-plus-meta` |
| `20/25` | `52,475,424 B` (`50.04 MiB`) | `52,475,424 B` (`50.04 MiB`) | **YES** | `offline-slot-2:fail-plus-meta` |
| `25/20` | `52,647,550 B` (`50.21 MiB`) | `52,647,550 B` (`50.21 MiB`) | **YES** | `offline-slot-2:fail-plus-meta` |
| `15/15` | `72,551,561 B` (`69.19 MiB`) | `72,682,633 B` (`69.32 MiB`) | **NO** | `heldout/V/0.80/3:retained-raw-plus-meta` |

**Preservation (`badCount: 0`):** **599/599** protected files, **1/1** external V6 DLL (`dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`, read-only hash only), **21/21** `v9` packet pins, **6/6** Pass 3 helpers, **912** follow-up records, `empirical-analysis.json` (`267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d`), `attempt.slot-3.json` absent, confirmatory `runs/` absent, Codex's `repro-p6-blockers.json` untouched, `verify-design.mjs` **27/27** (`design.json` `a242cc97...`, **14/14** design mutations `e8d2c3ce...`), and all **11/11** archives (`archive-r1-initial`, `archive-r1-v2`, `archive-p1`..`archive-p9`, incl. `archive-p9/manifest.json` `2e42408d...` 41/41).

### Frozen INACTIVE P10 Packet Hashes (`35/35` Distinct Pins; `runs/` Absent)

| Artifact | SHA-256 |
|---|---|
| `packet.json` (`rl-sv-confirmatory-r1-p10`, 35 distinct pins) | `b090a86bd8fcfa9d9332ac606319f41c3878cda99aa33547c3a11751bdc8185d` |
| `approval.confirmatory.json` (INACTIVE) | `130ea3220892a19d99c50602052b1f69f52b964c68e79f60607688012dda4546` |
| `continuation.fit-1-to-fit-2.json` (INACTIVE template) | `63349720707a3402f179ee207f3e7e18f749f82cb7fccf6a46321a5ceb13e18a` |
| `continuation.fit-2-to-heldout-1.json` (INACTIVE template) | `59466a966438c0c265b1028503ce5d7cc4558b9002b257a36725e73d985165f1` |
| `continuation.heldout-1-to-heldout-2.json` (INACTIVE template) | `410d73d2b2b98e5f41627c5da412a5f14f88b4fb9906a3c92be123b68a06c5c9` |
| `continuation.heldout-2-to-heldout-3.json` (INACTIVE template) | `05ea115ad8f4abfe8094bcf599bfc3bc829bc741fabe111676059ad407660bdd` |
| `continuation.heldout-3-to-offline.json` (INACTIVE template) | `b8f3d2968e094b3a00f2674f1cb6d881c96a9d8c54e74a740bc408144ec88a11` |
| `continuation.offline-1-to-offline-2.json` (INACTIVE template) | `fb3397c6e6dcb422715623feadd263aed03c329f923fc83724119ff790cd2166` |
| `verification.json` | `fbcb692121358fd8129ba677eebe523f78e1e133b69347fcfb53dc441c1672dc` |
| `fault-matrix.json` (60/60 agreed) | `273e884b6271c543493e53072286da196cbd948679715dba069adf7becc6f07b` |
| `repro-p9-blockers.json` | `e0ad4bb6303f1a66eefd1fb00e334329dbe0bc9a5625d25ac84e4e6abb205fdc` |
| `archive-p9/manifest.json` (41 files) | `2e42408db1190ebc3b7d2adbca297bad04106f16ff5edf6e3d36dd36ac7b2537` |

---

## 6. Residual Open Items

1. Independent read-only review of **INACTIVE P10 (`rl-sv-confirmatory-r1-p10`)**.
2. Live parent observer process (`LIVE_PARENT_OBSERVER`) — disconnected.
3. Qualified native Windows Win32 `CreateFileW(FILE_SHARE_READ)` non-deletable/non-writable pin provider (`RL_SV_CONFIRMATORY_COLLECTION_PIN_V1`) — unqualified & disconnected.
4. Option C storage policy owner sign-off (deferred; `optionCStoragePolicyApproved: false`).
5. Real serialized 2-node offline-record size qualification (`<= 16,384 B`).
6. Live V6 wiring and separate explicit owner execution approvals per batch and continuation transition.
