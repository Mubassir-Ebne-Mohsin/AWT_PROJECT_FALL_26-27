# STRESSFORGE — Region Lab Confirmatory Runner Remediation & Inactive Packet P6 Review (`R1-P6`)

**Date:** 2026-12-26  
**Status:** **INACTIVE P6 — READY FOR INDEPENDENT REVIEW** (`BLOCKED_PENDING_OPTION_C_STORAGE_POLICY_SIGNOFF_AND_LIVE_WIRING`)  
**Packet ID:** `rl-sv-confirmatory-r1-p6`  
**Packet SHA-256:** `33075a5b5de0c8db719fdf0f145119eaa6f3d33882e4bcdebaa087abef7ca8e0`  
**Main Approval Receipt (INACTIVE):** `ddb205b856312d81cef54dec2100da64c6f00b21a964ade9b9ef74c49ead8a53` (`authorized: false`, `attemptsAuthorized: 0`, `authorizedPhysicalCaptures: 0`, `authorizedProbes: 0`, `authorizedOfflinePredictions: 0`, `optionCStoragePolicyApproved: false`)  
**Supersedes:** P5 packet `rl-sv-confirmatory-r1-p5` (`3919b55766504ee1c643d150081a8743234c088761c8ce4ed8595b4258c2d73a`, archived under `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p5/`, manifest `c888bbdd3195ed7e47397f9a1d0809cf04ee1604f661e58e47aa51f2977d8e16`, preserving `mutations-p5-run1.json` `006ea4d3...`)

No predictions, prediction screens, simulator calls, physical workloads, captures, host or drift probes, native compilation/loading, live V6 wiring, external calls, standalone qualification runs, real receipt activation, real attempt consumption, storage-policy approval, gate changes, commits, or pushes were performed.

---

## 1. Pre-Fix & Post-Fix Reproduction of Both P5 Blockers

Pre-fix reproductions against unmodified P5 source are saved in `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p5-blockers.json` (`93ad3c83661f2134da4707b7b7e8bf9ed83bc2e6198a762dacca2ddfd39806bc`).

| Blocker Path | Pre-Fix (P5 unmodified) | Post-Fix (P6 verified, Tests 29–31) |
|---|---|---|
| **A1. Physical `fit-1 → fit-2`** (`renameSync` `+5,001 ms` + `ENOSPC` on `fit-1.finalization-conflict.json`, fresh store reopen, sentinel worker) | `fit1`: `FAILED` (`FINALIZATION_RENAME_WALL_ALLOWANCE_EXCEEDED:5001`, `finalizationSha256: null`, `eligibleForContinuation: false`). On disk: `fit-1.finalization.json` said `FINALIZED_VERIFIED` / `eligibleForContinuation: true`, `conflictFileExists: false`. Reopened disk verifier ACCEPTED it; `fit-2` consumed `attempt.fit-2.json` (`attemptConsumed: true`) and hit sentinel (`fit2SentinelDispatchCount: 1`). | `fit1`: `FAILED`, `eligibleForContinuation: false`, `finalizationSha256: null`, `observerAckSha256: null`. On disk: `fit-1.finalization.json` is strictly `PROVISIONAL_AWAITING_OBSERVER` / `eligibleForContinuation: false`; `observer-ack.json` absent; `conflict` absent. Reopened disk verifier throws `PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:fit-1`. `fit-2` returns `REJECTED_PREFLIGHT`, `attemptConsumed: false`, sentinel dispatch `0`. |
| **A2. Fit reconstruction** (`fit-1` rename overrun + failed conflict write, `fit-2` clean) | `loadAndVerifyPersistedFitSegments()` ACCEPTED failed `fit-1` (`reconstructedCSampleCount: 4020`, `reconstructedVSampleCount: 4020`). | Throws `PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:fit-1` (both `loadAndVerifyPersistedFitSegments()` and `verifyAndAdmitRemainingStudyStorage()`). |
| **A3. Offline `offline-1 → offline-2`** (`renameSync` `+5,001 ms` + `ENOSPC` on `offline-1.finalization-conflict.json`, fresh store reopen, sentinel engine) | `off1`: `FAILED` (`finalizationSha256: null`). Reopened store allowed `offline-2` to consume `attempt.offline-2.json` (`attemptConsumed: true`) and invoke the throwing sentinel engine (`off2SentinelEngineCalls: 250`, zero real predictions). | `off1`: `FAILED`, `eligibleForContinuation: false`, `observerAckSha256: null`. Reopened store rejects `offline-2` with `REJECTED_PREFLIGHT`, `attemptConsumed: false`, `sentinelEngineCalls: 0`, `PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK:offline-1`. |
| **B. Collection replacement after verification read** (`readFileSync` armed to swap `fit_C_1.collection.json` to empty `rows: []` after obtaining genuine bytes) | `faultFired: true`, `disposeResult.disposed: true`, `rawExistsAfterDispose: false`, `persistedRowCountAfterDispose: 0`. Controls: already-empty threw preserving raw; untouched 1-row disposed cleanly with 1 persisted row. | `disposeAfterVerifiedCommit()` never calls `readFileSync` (reads strictly from pinned `colFd` via `readSync` loop). Write-once immutability (`COLLECTION_ALREADY_EXISTS`) + `0o444` read-only attribute block overwrite/rename on Windows. Pre-unlink `beforeUnlinkHook` same-size `SUCCESS → TIMEOUT` swap throws `COLLECTION_MODIFIED_BEFORE_STDOUT_UNLINK`, preserving raw stdout with exact original bytes (`disposed: false`). Live mode without verified non-deletable pin provider throws `COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE`. |

---

## 2. Architecture, Exact `file:line` References & Windows Filesystem Guarantees

### Blocker A — Provisional Finalization + Mandatory Independent Post-Rename Observer Acknowledgment

- **Format constant:** `contract.mjs:23` (`OBSERVER_ACK_FORMAT = 'RL_SV_CONFIRMATORY_OBSERVER_ACK_R1'`).
- **Cumulative metadata accounting:** `storage-store.mjs:1173` (`getInvocationMetadataBytes` now sums `attempt`, `process-transcript`, `finalization`, **`observer-ack`**, `finalization-conflict`, and `rejected` inside the unchanged `65,536 B` per-invocation cap).
- **Exclusive observer-ack writer:** `storage-store.mjs:1317` (`writeObserverAck` enforces exclusive creation, `authority: INDEPENDENT_POST_RENAME_OBSERVER`, `status: OBSERVER_VERIFIED_COMPLETED`, `eligibleForContinuation: true`, `observerMode`, non-empty `observerId`/`observerClockDomain`, 64-hex `packetSha256`/`attemptSha256`/`transcriptSha256`/`finalizationSha256`, finite timings in `[0, 5000]`, self-hash `ackHash`).
- **Unified authoritative verifier (used by EVERY consumer):** `storage-store.mjs:1370` (`verifyAuthoritativeUnitCompletion`):
  - Rejects `finalization.json` unless `authority === 'WORKER_PROVISIONAL_FINALIZER'`, `status === 'PROVISIONAL_AWAITING_OBSERVER'`, and **`eligibleForContinuation === false`** (any self-certified `finalization.json` fails with `PREDECESSOR_FINALIZATION_SELF_CERTIFIED_FORBIDDEN`).
  - Rejects any existing `finalization-conflict.json`.
  - Requires `observer-ack.json` (`PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK`) bound to exact `packetSha256`, `unitId`, `invocationId`, `attemptSha256`, `transcriptSha256`, `finalizationSha256`, `workerStatus === 'PROVISIONAL_COMPLETED'`, `workerOutcome === 'WORKER_CLEAN_PENDING_FINALIZATION'`, finite timings in `[0, 5000]`, optional `expectedObservedPostAckMs`, `observerMode === 'LIVE_PARENT_OBSERVER'` in live mode (rejects `SYNTHETIC_TEST_OBSERVER`), and self-hash `ackHash`.
- **Fit reconstruction:** `storage-store.mjs:1610` (`loadAndVerifyPersistedFitSegments` delegates `fit-1` and `fit-2` to `verifyAuthoritativeUnitCompletion` and includes `observerAckSha256` in `fitEvidenceHash`).
- **Worker/finalizer (strictly provisional):** `runner.mjs:356` (`finalizeConfirmatoryUnitInvocation` writes only `PROVISIONAL_AWAITING_OBSERVER` / `eligibleForContinuation: false`; post-rename overrun writes best-effort conflict record and returns `FAILED` — even if conflict persistence fails, `observer-ack.json` is absent and `finalization.json` is non-eligible!).
- **Observer helpers:** `runner.mjs:277` (`createSyntheticTestObserver`, tagged `isSyntheticTestOnly = true`), `runner.mjs:300` (`recordIndependentObserverAck`), `runner.mjs:531` (`verifyCompletedUnitForContinuation`, verifying `observerAckSha256` and reconciling `outerObservedPostAckElapsedMs` against disk).
- **Continuation consumers (ZERO optional/null-hash loopholes):**
  - `runner.mjs:176` (`verifyContinuationApproval` always requires 64-hex `priorAttemptSha256`, `priorTranscriptSha256`, `priorFinalizationSha256`, `priorObserverAckSha256`, and finite `priorObservedPostAckMs` in `[0, 5000]`).
  - `runner.mjs:259` (`verifyPredecessorOnDisk` unconditionally passes `requiredOnDisk: true` and all digests + `observedPostAckMs` to `verifyAuthoritativeUnitCompletion`).
  - `runner.mjs:626` (`runConfirmatoryPhysicalBatch`, continuation check at `:672`) and `runner.mjs:965` (`runConfirmatoryOfflineSlot`, continuation check at `:1008`) both reject missing or synthetic `completionObserver` in live mode BEFORE consuming any attempt.
- **Residual live integration requirement:** Live execution stays disconnected; the future live parent supervisor must run in a separate process with its own monotonic clock domain (`LIVE_PARENT_OBSERVER`), observe child exit + post-rename completion inside `5,000 ms`, and persist `observer-ack.json`.

### Blocker B — Write-Once Read-Only Immutable Collection & Pinned Disposal Verification

- **Helpers & store ownership:** `storage-store.mjs:45` (`readAllFromFd`), `:60` (`sameFileIdentity`), `:602` (`createConfirmatoryStore` accepting optional `collectionPinProvider`), `:612` (`hasVerifiedNonDeletablePinProvider`), `:621` (`isOwnedStdoutWriter` backed by private `WeakMap`).
- **Write-once read-only collection:** `storage-store.mjs:742` (`writePhysicalCollection` rejects existing canonical path with `COLLECTION_ALREADY_EXISTS` and sets `chmodSync(absPath, 0o444)` immediately after atomic rename).
- **Empirical Windows NTFS probe finding (Node v24.14.1, Windows):**
  - An open Node `fs.openSync(p, 'r')` handle alone allows `fs.writeFileSync(p, ...)` while blocking `fs.renameSync(tmp, p)` with `EPERM`.
  - Adding `chmodSync(p, 0o444)` (`FILE_ATTRIBUTE_READONLY`) blocks **both** `writeFileSync` (`EPERM`) and `renameSync` (`EPERM`), **but** still allows `unlinkSync(p)` (because Node opens with `FILE_SHARE_DELETE`).
  - Therefore, on Windows, **live single-copy disposal MUST fail closed** unless a verified native Win32 `CreateFileW(FILE_SHARE_READ)` non-deletable pin provider (`guaranteesNonDeletableReadLock === true && syntheticTestOnly !== true`) is supplied.
- **Pinned fd-only disposal:** `storage-store.mjs:857` (`disposeAfterVerifiedCommit`):
  - Live gate: `requireNonDeletablePin` fails closed without a verified non-deletable pin provider (`COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE`).
  - Holds `pin` / `colFd` across reading, verification, optional `beforeUnlinkHook`, pre-unlink identity/hash re-verification (`fstatSync` + `lstatSync` `(dev, ino, size)` + fresh `verifyFd` content hash), and `fsOps.unlinkSync(absPath)`; releases `pin` / closes `colFd` in `finally` strictly AFTER unlink.
  - Reads raw stdout via `openSync('r')` + `readAllFromFd` and collection exclusively via `readAllFromFd(colFd, fsOps)` (never `readFileSync(path)`).
  - Runner enforcement in `runConfirmatoryPhysicalBatch()` (`runner.mjs:626`): live mode requires verified non-deletable pin provider preflight and `outcome.stdoutWriter != null` (`STDOUT_WRITER_REQUIRED_IN_LIVE_MODE`); any supplied writer must satisfy `store.isOwnedStdoutWriter(writer, unit.unitId)` (`STDOUT_WRITER_NOT_STORE_OWNED`), be closed, and finish `disposed === true`.
- **Storage consequence if raw cannot be safely disposed:** Dual-copy retention exceeds the unchanged `64 MiB` cap (`feasibleUnderSchemaDualCopyAt22Ms: false`, `90.26 MiB` at `22 ms`), so disposal failure blocks batch completion and retains raw stdout safely instead of silently assuming single-copy deletion.

---

## 3. Exact Execution-Order Storage Scenario Table (Unchanged 64 MiB Cap)

Cap: **`67,108,864 B` (`64.00 MiB`)**. `observer-ack.json` (~`850 B`), `attempt.json`, `process-transcript.json`, `finalization.json`, and optional `finalization-conflict.json` all fit cumulatively inside the unchanged `65,536 B` per-invocation metadata cap (`getInvocationMetadataBytes` verified `< 8,192 B` in Test 32), so peak coexistence has a **0-byte delta vs P5** across all six scenarios.

| Scenario (`C/V` ms) | Fit + held-out roots | Final persistent (B / MiB) | Peak bytes / MiB (Δ vs P5) | Headroom / Shortfall (B) | Peak step | Admitted? |
|---|---:|---:|---:|---:|---|:---:|
| **25/25** | 10,307 + 75,041 | 47,852,095 / 45.64 | **47,983,679 / 45.76** (0) | +19,125,185 | `offline-slot-2:meta` | **YES** |
| **22/22** | 10,307 + 85,251 | 52,836,835 / 50.39 | **52,968,419 / 50.51** (0) | +14,140,445 | `offline-slot-2:meta` | **YES** |
| **20/20** | 10,307 + 93,795 | 57,007,711 / 54.37 | **57,139,295 / 54.49** (0) | +9,969,569 | `offline-slot-2:meta` | **YES** |
| **20/25** | 10,307 + 84,390 | 52,343,840 / 49.92 | **52,475,424 / 50.04** (0) | +14,633,440 | `offline-slot-2:meta` | **YES** |
| **25/20** | 10,307 + 84,446 | 52,515,966 / 50.08 | **52,647,550 / 50.21** (0) | +14,461,314 | `offline-slot-2:meta` | **YES** |
| **15/15** | 10,307 + 125,047 | 72,270,029 / 68.92 | **72,551,561 / 69.19** (0) | **−5,442,697** | `heldout/V/0.80/3:capture` | **NO** |

---

## 4. Regression, Sequential Mutation & Preservation Results

- **Syntax (`node --check`):** **7/7** confirmatory pilot modules PASS.
- **Sequential test suite:** [review.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/review.tap) (`f2b077a375c520232b6af28198b999b16e3e5ddcc0456fbef06c81db7f9b7dbe`) — **32/32 PASS** (`0` fail, `0` cancelled, `0` skipped, `105.6 s`, `--max-old-space-size=256 --test-concurrency=1`).
  - *Initial run retained per `AGENTS.md`:* `review-p6-run1.tap` (`0033d282e8f68e1ef8d2764a6d89851bfddc95bf0fcfd3d6ced70f25b20e5bef`, **30/32**: Test 11c needed a sentinel live-shaped observer past the new live observer preflight gate; Test 27's `customFs.lstatSync` mock dropped `{ bigint: true }`).
  - *Fixture updates documented per `AGENTS.md`:* `seedObservedPredecessor()` seeds valid observer-ack quartets for isolated offline tests (Tests 7, 10, 11, 13–16, 23–24, 26, 29); `makeCont()` includes `priorFinalizationSha256`, `priorObserverAckSha256`, `priorObservedPostAckMs`; Test 18 uses a fresh sub-store for write-once stdout test; Test 22b clears `0o444` before tampering; Test 23c re-binds `finalization.json` and `observer-ack.json` for `MISSING_HASH`/`MALFORMED_HASH`; Test 27 uses a separate sub-store for `wrongIdCol`.
- **Sequential behavioral mutations:** [mutations.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/mutations.json) (`1611cbfcf422ff584a39fc9ee5de26f148b950dc17d7914d10b3c9d4445ebcbb`) — **48/48 `BEHAVIORAL`** (`SEQUENTIAL_TARGETED_WITH_FULL_FALLBACK`, `concurrency: 1`, `oldSpaceMiB: 256`, `baselinePassed: true` in `104,309 ms`, `survivorsCount: 0`, `syntaxErrorCount: 0`, `timeoutCount: 0`, `infrastructureErrorCount: 0`; `RM_41`–`RM_48` all killed in `TARGETED` mode):
  - `RM_41_SELF_CERTIFY_FINALIZATION_AS_ELIGIBLE`: `BEHAVIORAL` (459 ms)
  - `RM_42_BYPASS_OBSERVER_ACK_REQUIRED_ON_DISK`: `BEHAVIORAL` (492 ms)
  - `RM_43_BYPASS_OBSERVER_ACK_DIGEST_BINDING`: `BEHAVIORAL` (916 ms)
  - `RM_44_BYPASS_LIVE_OBSERVER_PREFLIGHT`: `BEHAVIORAL` (810 ms)
  - `RM_45_BYPASS_CONTINUATION_OBSERVER_ACK_BINDING`: `BEHAVIORAL` (938 ms)
  - `RM_46_DISPOSE_USING_STALE_PATH_READ`: `BEHAVIORAL` (382 ms)
  - `RM_47_BYPASS_LIVE_NON_DELETABLE_PIN_GATE`: `BEHAVIORAL` (514 ms)
  - `RM_48_BYPASS_RUNNER_STDOUT_WRITER_OWNERSHIP`: `BEHAVIORAL` (609 ms)
- **Design verifier & mutations:** `verify-design.mjs` read-only **27/27** positive checks PASS (`75a6d815...`), `design.json` unchanged (`a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac`), design mutations **14/14** (`e8d2c3ce5260c0cf078aa22bccfdff3e2df37c7e5e26eee74e158d9d854274f4`).
- **Preservation:** **599/599** protected files + **1/1** external qualified V6 DLL (`dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`, hash only) + **21/21** `v9` packet pins (`353f304e...`) + **6/6** Pass 3 helpers + **912** follow-up records + `empirical-analysis.json` (`267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d`) intact; `attempt.slot-3.json` absent; confirmatory `runs/` absent; all **7** archives (`archive-r1-initial`, `archive-r1-v2`, `archive-p1`..`archive-p5`) verified with `badCount: 0`.

### Fresh INACTIVE P6 Packet & Receipts

| Artifact | SHA-256 |
|---|---|
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json` (`28` distinct pinned files) | `33075a5b5de0c8db719fdf0f145119eaa6f3d33882e4bcdebaa087abef7ca8e0` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/approval.confirmatory.json` (INACTIVE) | `ddb205b856312d81cef54dec2100da64c6f00b21a964ade9b9ef74c49ead8a53` |
| `continuation.fit-1-to-fit-2.json` (INACTIVE template) | `b3c6c44b92d99eee8fd5a0a51c7cb783c887673d985aa8f031edb2317866b0a5` |
| `continuation.fit-2-to-heldout-1.json` (INACTIVE template) | `9d1f51468295a293289dc89f844949202031450a11b0293909b8946f73005cd1` |
| `continuation.heldout-1-to-heldout-2.json` (INACTIVE template) | `574feb8e2cd79da72526da56b41b49daa3a5102ea81b8429d296d79a1db968f0` |
| `continuation.heldout-2-to-heldout-3.json` (INACTIVE template) | `e3be381622ade93964534933f9075104e32e4e07d0f1ebdf839f4c3cecf5873f` |
| `continuation.heldout-3-to-offline.json` (INACTIVE template) | `4d1f78934a07ba159545e4d6476c4dd85f60c5f3492260811924af37166f73a` |
| `continuation.offline-1-to-offline-2.json` (INACTIVE template) | `9f35c948c73d566d3651f8c1479e4db87b89e8ed33a6e899f982204a5656556b` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/verification.json` | `5aab9bed80f70a4cb41e3a41374004335ed878aae9d1a5931201a32baedddaa1` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/repro-p5-blockers.json` | `93ad3c83661f2134da4707b7b7e8bf9ed83bc2e6198a762dacca2ddfd39806bc` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/archive-p5/manifest.json` | `c888bbdd3195ed7e47397f9a1d0809cf04ee1604f661e58e47aa51f2977d8e16` |

---

## 5. Remaining Blockers

1. **Independent review of inactive P6 packet** (`rl-sv-confirmatory-r1-p6`).
2. **Option C owner sign-off** (single persistent row copy + schema-derived bounds under unchanged `64 MiB` cap and 27 rules).
3. **Offline-record size qualification** confirming real 2-node confirmatory engine records stay `<= 16,384 B`.
4. **Live V6 launcher wiring**, including:
   - separate-process live parent observer (`LIVE_PARENT_OBSERVER`) writing `observer-ack.json`, and
   - native Win32 `CreateFileW(FILE_SHARE_READ)` non-deletable pin provider (`guaranteesNonDeletableReadLock: true`) for single-copy stdout disposal on Windows NTFS.
5. **Separate explicit owner execution authorization** per standalone batch and continuation transition (all authorizations currently `false`/`0`).
