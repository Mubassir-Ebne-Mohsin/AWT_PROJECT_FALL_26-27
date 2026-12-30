# STRESSFORGE — Region Lab Confirmatory Runner Remediation & Inactive Packet P7 Review (`R1-P7`)

**Date:** 2026-12-26  
**Status:** **INACTIVE P7 — READY FOR INDEPENDENT REVIEW** (`BLOCKED_PENDING_OPTION_C_STORAGE_POLICY_SIGNOFF_AND_LIVE_WIRING`)  
**Packet ID:** `rl-sv-confirmatory-r1-p7`  
**Packet SHA-256:** `f9c9eea12cf5ee3759eb1693a4ac616f0d7f5a59df852fcc9d44bd5110aa0b32`  
**Main Approval Receipt (INACTIVE):** `dd51cde17c568c85c20435c77454225ce6bad4319a172627b05f6b19ab5d406c` (`authorized: false`, `attemptsAuthorized: 0`, `authorizedPhysicalCaptures: 0`, `authorizedProbes: 0`, `authorizedOfflinePredictions: 0`, `optionCStoragePolicyApproved: false`)  
**Authoritative Commit Point:** `OBSERVER_ACK_ATOMIC_RENAME`  
**Required Collection Pin Contract:** `RL_SV_CONFIRMATORY_COLLECTION_PIN_V1` (exact positive signal: `PIN_INTACT_CONFIRMED`)  
**Supersedes:** P6 packet `rl-sv-confirmatory-r1-p6` (`33075a5b5de0c8db719fdf0f145119eaa6f3d33882e4bcdebaa087abef7ca8e0`, archived untouched by Codex under `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p6/`, manifest `ff8d9ee4b0193d98b8ea9b86f22830e924e8b3f4f762aea22746a81d0c3eca53`, 36/36 files verified, `badCount: 0`; Codex's `repro-p6-blockers.json` `d2db6e08d04da185f245e09f7560e767eaeac2eb750eea505cfde637fefffd52` also preserved untouched). Owner authorized takeover after Codex's usage limit was consumed.

No predictions, prediction screens, simulator/engine calls, physical workloads, captures, host or drift probes, standalone qualification runs, external calls, native compilation/loading, live V6 wiring, receipt activation, real attempt consumption, storage-policy approval, gate changes, commits, or pushes were performed.

---

## 1. Pre-Fix vs Post-Fix Outcomes for Both P6 Blockers

Pre-fix reproductions against unmodified P6:
- Codex's retained reproduction (untouched): `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p6-blockers.json` (`d2db6e08d04da185f245e09f7560e767eaeac2eb750eea505cfde637fefffd52`).
- Complete Antigravity reproduction (adding fit reconstruction, original raw-byte SHA checks, and full reopened state): `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p6-blockers-full.json` (`2b815487e7b6dbcc3d6a2acf463941f411fd2150148cfaf6124e52f2643b8e26`, `allReproduced: true`).

| Path | Unmodified P6 (Reproduced) | P7 (Post-Fix, Tests 33–36) |
|---|---|---|
| **A1. Physical `fit-1 → fit-2`** (`renameSync` performs real rename to `fit-1.observer-ack.json`, then throws `SIMULATED_IO_AFTER_ACK_RENAME`) | `fit-1` returned `FAILED` / `OBSERVER_ACK_FAILED:SIMULATED_IO_AFTER_ACK_RENAME`, `eligibleForContinuation: false`, `observerAckSha256: null`. Reopened store accepted `fit-1` (`observerAck.eligibleForContinuation: true`, `20d28e95...`). `fit-2` consumed `attempt.fit-2.json` (`attemptConsumed: true`) and hit sentinel (`fit2SentinelCalls: 1`). | `writeObserverAck` proved all preconditions before atomic rename. `reconcileObserverCompletion` reconciles under exclusive `studyLock`: returns `VERIFIED_COMPLETED`, `eligibleForContinuation: true`, `error: null`, `postPublishDiagnostic: "SIMULATED_IO_AFTER_ACK_RENAME"`, `observerReconciliation.outcome: "RECONCILED_PUBLISHED_AFTER_POST_PUBLISH_ERROR"`, exact 4 digests + timing matching reopened store (`fit-2` continues cleanly on positive control). Pre-rename failure returns `FAILED` / `PUBLICATION_FAILED_NO_ACK`, leaving `fit-2` `REJECTED_PREFLIGHT`, `attemptConsumed: false`, sentinel `0`. |
| **A2. Fit reconstruction** (`fit-1` post-rename exception + clean `fit-2`) | Reopened `loadAndVerifyPersistedFitSegments()` accepted failed `fit-1` (`reconstructedCSampleCount: 4020`, `reconstructedVSampleCount: 4020`). | Agrees identically with reconciled `VERIFIED_COMPLETED` decision (`4020`/`4020`). Removing `fit-1.observer-ack.json` immediately throws `PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:fit-1` (verified in Test 33 and `RM_51`). |
| **A3. Offline `offline-1 → offline-2`** (`SIMULATED_IO_AFTER_ACK_RENAME` on `offline-1.observer-ack.json`) | `offline-1` returned `FAILED`, `eligibleForContinuation: false`. Reopened store accepted `offline-1`; `offline-2` consumed `attempt.offline-2.json` (`attemptConsumed: true`) and hit sentinel (`off2SentinelCalls: 1`). | `offline-1` reconciles to `VERIFIED_COMPLETED`, `eligibleForContinuation: true`, `postPublishDiagnostic: "SIMULATED_IO_AFTER_ACK_RENAME"`, matching reopened store; `offline-2` skips 2 verified records and executes remaining cleanly. |
| **B1. Default disposal (pin flag omitted)** + unlink-time collection replacement | `replaced: true`, `disposed: true`, `rawExistsAfter: false`, `persistedRowsAfter: 0`. | Rejects immediately with `COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE:fit/C/1`; explicit `requireNonDeletablePin: false` rejects with `UNPINNED_DISPOSAL_FORBIDDEN:fit/C/1`. Original raw bytes intact (`Buffer.compare === 0`), persisted rows `= 1`. |
| **B2. Ineffective / false pin + unlink-time replacement** (`assertPinIntact: () => false`) | `replaced: true`, `disposed: true`, `rawExistsAfter: false`, `persistedRowsAfter: 0`. | Untrusted plain-object provider (returning `false` OR `true`) rejects with `COLLECTION_PIN_PROVIDER_UNTRUSTED:fit/C/1` (`unlinkCalled: false`). Trusted synthetic fixture with `forcePinCheckReturnFalse`, `forcePinCheckThrow`, or `forcePrematureRelease` rejects before unlink (`unlinkCalled: false`), preserving original raw bytes and releasing pin in `finally`. Unlink-time replacement inside protected `fsOps` fails with `EBUSY:COLLECTION_PINNED_NON_DELETABLE_NON_WRITABLE:chmodSync`, preserving raw bytes and `1` persisted row. |
| **B3. Controls** | Required pin with no provider threw `COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE:fit/C/1` (raw bytes intact, `rows: 1`); untouched matching collection disposed cleanly (`rows: 1`, `rawExistsAfter: false`). | Both preserved; live mode (`allowSyntheticPinForTestOnly: false`) also rejects synthetic providers (`hasVerifiedNonDeletablePinProvider() === false`, raw bytes intact). |

---

## 2. Authoritative Commit Rule & Collection Pin Guarantee (`file:line`)

### Fix A — Single Authoritative Completion Decision (`OBSERVER_ACK_ATOMIC_RENAME`)

- **Constants:** `contract.mjs:24` (`AUTHORITATIVE_COMMIT_POINT = 'OBSERVER_ACK_ATOMIC_RENAME'`).
- **Pre-rename proof:** `storage-store.mjs:1558` (`writeObserverAck`): validates `attempt`, `process-transcript`, absence of `finalization-conflict.json`, provisional `finalization.json` (`eligibleForContinuation === false`), live/synthetic mode consistency across `attempt.executionMode` and `observerMode`, `workerStatus === 'PROVISIONAL_COMPLETED'`, `workerOutcome === 'WORKER_CLEAN_PENDING_FINALIZATION'`, monotonic timing (`observedPostAckElapsedMs >= workerPostAckElapsedMs`), `verifyStudyIntegrity()`, and passes `preCommitDeadlineCheck` into `writeAtomicBuffer` **before** creating `.tmp` or calling `renameSync`.
- **Unverified ack removal helper:** `storage-store.mjs:1707` (`removeUnverifiedObserverAck`): used strictly under `studyLock` if post-publication reconciliation read-back fails with an I/O error.
- **Unified disk verifier:** `storage-store.mjs:1717` (`verifyAuthoritativeUnitCompletion`): adds optional `expectedInvocationId`, enforces monotonic `observedPostAckElapsedMs >= workerPostAckElapsedMs` (`PREDECESSOR_OBSERVER_ACK_CLOCK_REGRESSION`), enforces live/synthetic mode consistency across attempt and observer ack, keeps every digest/conflict/provisional-only check intact, and returns `authoritativeCommitPoint`.
- **Observer pre-commit deadline:** `runner.mjs:303` (`recordIndependentObserverAck`): verifies monotonic non-regression and supplies `preCommitDeadlineCheck` (`<= 5,000 ms`) when `clock` and `postAckStartMs` are provided (`createSyntheticTestObserver` passes both).
- **Single reconciliation authority:** `runner.mjs:403` (`reconcileObserverCompletion`): executed under exclusive `studyLock` for both `runConfirmatoryPhysicalBatch` and `runConfirmatoryOfflineSlot`:
  - Post-rename/callback throw where disk verification succeeds → returns `VERIFIED_COMPLETED`, `eligibleForContinuation: true`, `postPublishDiagnostic`, `observerReconciliation.outcome = 'RECONCILED_PUBLISHED_AFTER_POST_PUBLISH_ERROR'`.
  - Ack absent on disk → returns `FAILED`, `eligibleForContinuation: false`, `PUBLICATION_FAILED_NO_ACK`.
  - Deterministic validation failure → returns `FAILED`, `eligibleForContinuation: false`, `PUBLICATION_INVALID_ON_DISK`.
  - Ambiguous I/O read-back failure → attempts `removeUnverifiedObserverAck` (`RECONCILIATION_FAILED_ACK_REMOVED`), else writes `finalization-conflict.json` (`RECONCILIATION_FAILED_CONFLICT_RECORDED`), else throws `UNRECONCILABLE_OBSERVER_ACK_STORAGE_FAILURE`. A `FAILED` return NEVER coexists with an accepted durable ack.
- **Live parent observer:** remains disconnected and unqualified; all live paths reject missing/synthetic observers before attempt consumption.

### Fix B — Mandatory Trusted Non-Deletable & Non-Writable Pin Through Deletion

- **Constants:** `contract.mjs:25` (`COLLECTION_PIN_CONTRACT_VERSION = 'RL_SV_CONFIRMATORY_COLLECTION_PIN_V1'`), `contract.mjs:26` (`PIN_INTACT_OK_TOKEN = 'PIN_INTACT_CONFIRMED'`).
- **Private provider registry:** `storage-store.mjs:607` (`TRUSTED_PIN_PROVIDERS = new WeakMap()`). No live Win32 provider is registered; `hasVerifiedNonDeletablePinProvider()` (`storage-store.mjs:791`) returns `false` for all plain objects and all synthetic fixtures.
- **Synthetic test fixture:** `storage-store.mjs:628` (`createSyntheticProtectedPinFixture`): disposable-test-only wrapper enforcing kernel-equivalent `EBUSY` denial on pinned paths across `openSync` (write flags), `writeFileSync`, `appendFileSync`, `renameSync` (from/to), `unlinkSync`, `chmodSync`, `rmSync`, and `truncateSync`. Supports fault injection (`forcePinCheckReturnFalse`, `forcePinCheckThrow`, `forcePrematureRelease`). Explicitly `syntheticTestOnly: true`, `liveWin32Qualified: false`.
- **Mandatory pinned disposal:** `storage-store.mjs:1044` (`disposeAfterVerifiedCommit`): defaults `requireNonDeletablePin = true`; rejects `requireNonDeletablePin === false` (`UNPINNED_DISPOSAL_FORBIDDEN`); rejects missing/untrusted/wrong-study/synthetic-on-live providers with zero unpinned fallback; validates exact positive `PIN_INTACT_CONFIRMED` response object (`intact === true`, `released === false`, matching `pinId`, `canonicalPath`, `dev`, `ino`, `size`, `nonDeletable: true`, `nonWritable: true`) at `AFTER_OPEN`, `BEFORE_UNLINK`, AND `AFTER_UNLINK` (still holding pin through `unlinkSync` and verifying collection hash/identity unchanged after unlink before releasing pin in `finally`).
- **Runner callsite:** `runner.mjs:1073` removes `requireNonDeletablePin: !isDryRunForTestOnly`, passing only `allowSyntheticPinForTestOnly: isDryRunForTestOnly`.
- **Live Windows pin:** unqualified and disconnected; without a qualified native Win32 `CreateFileW(FILE_SHARE_READ)` provider, live disposal fails closed and retains raw stdout.

---

## 3. Regressions, Sequential Behavioral Mutations & Fixture Migrations

- **Syntax (`node --check`):** **8/8** files PASS (7 confirmatory modules + `mutation-check.mjs`).
- **Sequential test suite (`--max-old-space-size=256 --test-concurrency=1`):** [review.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/review.tap) (UTF-8, SHA-256 `9287beb1da8b8f399305cc2ea167aab471877201712a64611591fab44b3f521e`) — **36/36 PASS** (`0` fail, `0` cancelled, `0` skipped, `0` todo, `222,917 ms`).
- **Documented fixture migrations (`AGENTS.md`):**
  - Test 18: migrated positive disposal path to `createSyntheticProtectedPinFixture` + `allowSyntheticPinForTestOnly: true`, keeping a separate negative test proving unpinned default disposal rejects and retains raw bytes.
  - Test 27: migrated positive/guard disposal sub-stores to `createSyntheticProtectedPinFixture` + `allowSyntheticPinForTestOnly: true` so `RM_38`/`RM_39`/`RM_40` and all row-count/digest/unit/symlink/tamper checks still execute.
  - Test 31: migrated 31a/31b/31c positive paths to `createSyntheticProtectedPinFixture` + `allowSyntheticPinForTestOnly: true` and asserted pin release strictly after `unlinkSync`.
- **Sequential behavioral mutations:** [mutations.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/mutations.json) (`67a0d4f6075c7df87b94cae7f918fbfe841a10f1fdd1930e0234487c92378f11`) — **60/60 `BEHAVIORAL (TARGETED)`** (`concurrency: 1`, `oldSpaceMiB: 256`, `baselinePassed: true` in `208,442 ms`, `survivorsCount: 0`, `equivalentCount: 0`, `syntaxErrorCount: 0`, `timeoutCount: 0`, `infrastructureErrorCount: 0`; every mutant verified `testsExecutedCount >= 1`).
  - *Initial P7 run retained:* `mutations-p7-run1.json` (`7566ffed365fa19cb6a66c6288a144f0b720c72942d31ae8b4a5d26541221635`, **59/60**: `RM_56` initially escaped full fallback because `typeof false === 'object'` and subsequent `status.*` checks made that replacement equivalent; tightened `RM_56` to `if (status === false) return;` and re-ran full suite cleanly).
  - **All 12 new P7 mutants (`RM_49`–`RM_60`, all `BEHAVIORAL`, `TARGETED`, `testsExecutedCount: 1`):**
    - `RM_49_RETURN_FAILED_ON_POST_RENAME_ACK_IO_ERROR` (Test 33, 1046 ms)
    - `RM_50_ACCEPT_UNCONFIRMED_ACK_WITH_MISMATCHED_INVOCATION` (Test 34, 2525 ms)
    - `RM_51_BYPASS_OBSERVER_DECISION_IN_FIT_RECONSTRUCTION` (Test 33, 1456 ms)
    - `RM_52_SKIP_OBSERVER_ACK_ATTEMPT_DIGEST_BINDING` (Test 34, 2802 ms)
    - `RM_53_SKIP_OBSERVER_MONOTONIC_TIMING_BINDING` (Test 34, 2514 ms)
    - `RM_54_BYPASS_RECONCILIATION_REVOCATION_ON_READ_ERROR` (Test 34, 1596 ms)
    - `RM_55_ALLOW_UNPINNED_DISPOSAL_BY_DEFAULT_OR_FALSE` (Test 35, 749 ms)
    - `RM_56_IGNORE_FALSE_PIN_INTACT_CHECK` (Test 35, 1245 ms)
    - `RM_57_IGNORE_THROWN_PIN_INTACT_CHECK` (Test 35, 1273 ms)
    - `RM_58_RELEASE_PIN_BEFORE_RAW_UNLINK` (Test 35, 1237 ms)
    - `RM_59_ACCEPT_INEFFECTIVE_UNTRUSTED_PIN_PROVIDER` (Test 35, 869 ms)
    - `RM_60_DELETE_RAW_AFTER_FAILED_PRE_UNLINK_CHECK` (Test 36, 997 ms)

---

## 4. Storage Projections (0 B Delta vs P6; Unchanged 64 MiB Cap)

Cap: **`67,108,864 B` (`64.00 MiB`)**. P7 adds zero new persistent files on clean or post-publish-reconciled runs; all invocation metadata (`attempt`, `process-transcript`, `finalization`, `observer-ack`, optional `finalization-conflict`) remains inside the unchanged `65,536 B` per-invocation limit, so all six scenario peaks have a **0-byte delta vs P6**. Dual-copy fallback remains infeasible (`90.26 MiB` at `22/22 ms`).

| Scenario (`C/V` ms) | Peak Bytes / MiB | Headroom / Shortfall (B) | Δ vs P6 | Admitted? |
|---|---:|---:|---:|:---:|
| **25/25** | `47,983,679` / `45.76` | `+19,125,185` | `0 B` | **YES** |
| **22/22** | `52,968,419` / `50.51` | `+14,140,445` | `0 B` | **YES** |
| **20/20** | `57,139,295` / `54.49` | `+9,969,569` | `0 B` | **YES** |
| **20/25** | `52,475,424` / `50.04` | `+14,633,440` | `0 B` | **YES** |
| **25/20** | `52,647,550` / `50.21` | `+14,461,314` | `0 B` | **YES** |
| **15/15** | `72,551,561` / `69.19` | `−5,442,697` | `0 B` | **NO** |

---

## 5. Preservation & Frozen INACTIVE P7 Packet

- **Preservation (`badCount: 0`):** **599/599** protected files, **1/1** external qualified V6 DLL (`dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`, hash only), **21/21** `v9` packet pins (`353f304e...`), **6/6** Pass 3 helpers, **912** retained follow-up records, `empirical-analysis.json` (`267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d`), `attempt.slot-3.json` absent, confirmatory `runs/` absent, `verify-design.mjs` **27/27** (`design.json` `a242cc97...`, **14/14** design mutations `e8d2c3ce...`), and all **8/8** archives (`archive-r1-initial`, `archive-r1-v2`, `archive-p1`..`archive-p6`, incl. Codex's `archive-p6/manifest.json` `ff8d9ee4...` 36/36).

| Artifact | SHA-256 |
|---|---|
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json` (`30` distinct pins) | `f9c9eea12cf5ee3759eb1693a4ac616f0d7f5a59df852fcc9d44bd5110aa0b32` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/approval.confirmatory.json` (INACTIVE) | `dd51cde17c568c85c20435c77454225ce6bad4319a172627b05f6b19ab5d406c` |
| `continuation.fit-1-to-fit-2.json` (INACTIVE template) | `73e2cb280b16704a18f43402ae301b2863a3ff2f31b45a573913649df0e5ca01` |
| `continuation.fit-2-to-heldout-1.json` (INACTIVE template) | `8de326d7b8dc6986a5995658efd0fcf8a10d56848f3edd5e6eef6b6222f71580` |
| `continuation.heldout-1-to-heldout-2.json` (INACTIVE template) | `2e9890b7ba056f3c60642028467d3c75c349b1e6b470668a2fbc6f7a5f3df4e7` |
| `continuation.heldout-2-to-heldout-3.json` (INACTIVE template) | `3e09ba3297355e65eb923425ca8fc8451aa55b6325868218664af3f5c77864c6` |
| `continuation.heldout-3-to-offline.json` (INACTIVE template) | `0e6e03399d5a949af3b4355be2a78676b219acc13442a2542b630678b2b36e35` |
| `continuation.offline-1-to-offline-2.json` (INACTIVE template) | `c5ac474401aa06724aff7b0766f592b2219d0f820f6ac3bf336b89adc1190b3f` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/verification.json` | `91b9b0ef74f91b1d1b249de0d92d7e7a3cc1e8a3e356d8738711fcb83a12833e` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p6-blockers.json` (Codex, untouched) | `d2db6e08d04da185f245e09f7560e767eaeac2eb750eea505cfde637fefffd52` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p6-blockers-full.json` | `2b815487e7b6dbcc3d6a2acf463941f411fd2150148cfaf6124e52f2643b8e26` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p6/manifest.json` (Codex, untouched) | `ff8d9ee4b0193d98b8ea9b86f22830e924e8b3f4f762aea22746a81d0c3eca53` |

---

## 6. Residual Open Items

1. Independent read-only review of **INACTIVE P7 (`rl-sv-confirmatory-r1-p7`)**.
2. Live parent observer process (`LIVE_PARENT_OBSERVER`) — disconnected & pending separate implementation/review.
3. Qualified native Windows Win32 `CreateFileW(FILE_SHARE_READ)` non-deletable/non-writable pin provider (`RL_SV_CONFIRMATORY_COLLECTION_PIN_V1`) — unqualified & disconnected.
4. Option C storage policy owner sign-off (`optionCStoragePolicyApproved: false`).
5. Real serialized 2-node offline-record size qualification (`<= 16,384 B`).
6. Live V6 wiring and separate explicit owner execution approvals per batch and continuation transition.
