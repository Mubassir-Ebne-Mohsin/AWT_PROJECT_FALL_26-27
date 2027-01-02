# Region Lab Confirmatory — Stage 5C Offline-Slot Runner R1.1 (Source-Only, Inactive)

**Date:** 2026-12-30  
**Status:** `PASS_STAGE5C_OFFLINE_R1_1_OFFLINE_VERIFIED` — **SOURCE-ONLY, INACTIVE** (`runnerActive: false`, `liveExecutionAuthorized: false`, `qualificationGapsOpen: true`, `0/252` offline predictions, calibration verdict **`PENDING`**).  
**Supersedes:** Stage 5C Offline-Slot Runner R1 (preserved untouched in `docs/audit/region-lab-calibration-confirmatory-stage5c-offline-r1/` and [REGION-LAB-CALIBRATION-CONFIRMATORY-STAGE5C-OFFLINE-R1.md](REGION-LAB-CALIBRATION-CONFIRMATORY-STAGE5C-OFFLINE-R1.md)).  
**Independent Stage 5C R1 Review Verdict:** `HOLD_FIX_REQUIRED` (subagent `e28411d1-f2a8-48be-a56e-960bd079b05b`; 5 High, 4 Medium, 1 Low, plus `GAP-5C-5`, `GAP-5C-6`, and `GAP-5C-3` amplification note).  
**Independent Stage 5C R1.1 Re-Review:** Pending (to be recorded upon completion).

---

## 1. Strict Scope & Preservation

- **Zero** edits to Stage 5C R1 (`9/9` files + report), frozen `r1.4/` (`18/18`), `stage5-prep-r1/` (`9/9`), frozen P12 (`a72af3d5...`), frozen P14 (`8e755d51...`), `exec-r2-p14/`, `exec-r3-p14/` (including inactive `continuation.heldout-3-to-offline.json` `c8db2348...` and `continuation.offline-1-to-offline-2.json` `f3919618...`), `confirmatory-r1`/`r2`/`r3`, Stage 5A R1..R1.2-live, Stage 2A/2B/3, Design R10, `OwnedHostTreeV6.cs`, V6 DLL (`dc936f93...`), `calibration/region-lab/native/` (clean), or Stage 8/9 evidence.
- **Zero** native compilation/loading, live broker/helper/worker launches, Job Objects, live engine calls, predictions, physical captures, receipt activation, commits, or pushes (`HEAD` remains `1ae9a75`).

---

## 2. R1 Review Findings & R1.1 Corrections

| # | Severity | R1 Finding | R1.1 Fix | Regression / Mutant |
|---|---|---|---|---|
| 1 | High | Synchronous throw after `brokerPortFactory()` leaks live `V6WatchdogBroker.exe` and releases `study.lock.json` | Added `ensureBrokerTerminatedAfterAbruptThrow(port)` (Design R10: skip kill if strictly `false`, else kill once and re-check `isBrokerAlive() === false`); inner `finally` always invokes it when `port != null && observed?.brokerTerminationVerified !== true` and latches `retainStudyLock = true` if exit unverified | `S5C-10` (both `killSucceeds=true/false`), `s5c-core-skip-abrupt-broker-cleanup` |
| 2 | High | `validateWorkerOutcomeFrame` allowed omitted `frame.record`, weak cap/bytes checks, and skipped `frame.metrics` vs `frame.record.metrics` parity | Requires `frame.record`, `frame.withinRecordCap === true`, safe-integer bounded `frame.compactBytes`, exact `hash(frame.metrics) === hash(rec.metrics)` on `SUCCESS`, and null metrics on `ERROR` | `S5C-12`, `s5c-core-skip-frame-cap-flag`, `s5c-core-allow-missing-frame-record`, `s5c-core-skip-frame-metrics-parity` |
| 3 | High | `REJECTED_PREFLIGHT` clobbered canonical summary & proposal files without lock ownership or storage reservation | Added `buildCompactSlotSummary` (omitting redundant 252-element `processedRoleKeys`) and `persistSlotOutputsSafe`: writes **zero** files on `REJECTED_PREFLIGHT`; reserves byte-cap headroom on `VERIFIED_COMPLETED`; writes non-clobbering `failed-<batch>-<inv>.summary.json` (no proposal) on `FAILED` only when lock not retained and within cap | `S5C-03`, `S5C-07`, `S5C-08` (incl. `STUDY_LOCK_HELD`), `s5c-run-clobber-summary-on-rejected-preflight` |
| 4 | High | Undisposed `pin-sync-worker.mjs` thread from `createLiveQualifiedWindowsPinBridge` hung live CLI exit (`GAP-5C-5`) | Removed unused `hasVerifiedNonDeletablePinProvider()` requirement for offline slots (matching frozen `r1.4/runner.mjs:1644-1647`) and removed `createLiveQualifiedWindowsPinBridge` instantiation from `runStage5cOfflineSlot` | `S5C-01` (source check + pinless offline store across all tests); **`GAP-5C-5` CLOSED** |
| 5 | High | Continuation outer-timing check (`priorObservedPostAckMs`) silently disabled by `observedPostAckMs` vs `observedPostAckElapsedMs` mismatch | Added `extractRequiredPriorObservedPostAckMs` accepting either field (rejecting missing/invalid or conflicting values) and passed through all 4 call sites + explicit disk equality assertion `abs(cont.priorObservedPostAckMs - priorOnDisk.observedPostAckElapsedMs) <= 1e-9` | `S5C-02`, `S5C-14`, `s5c-core-revert-prior-postack-elapsed` |
| 6 | Medium | Synchronous between-role `duringHostSample()` cannot satisfy `monitorMaxGapMs <= 1000 ms` across `1.8–45 s` live roles (`GAP-5C-6`) | Replaced with `duringHostMonitor` (`{ start, drainSamples, stop }`) + `validateDuringHostSampleBatch` (RAM `>= 1,536 MiB`, AC `Online`, monotonicity, gap `<= 1,000 ms`, stall check vs `referenceEndMs`) and `createPeriodicHostMonitor` (`450 ms` cadence) + `createLiveDuringHostMonitor` (non-blocking `os.freemem()` + async power refresh) | `S5C-11` (3 multi-second roles + gap/stall/regression/RAM/AC), `s5c-core-skip-monitor-gap-check`, `s5c-core-skip-monitor-stall-check`; **`GAP-5C-6` CLOSED** |
| 7 | Medium | Live `completionObserver` always triggered `OBSERVER_CALLBACK_RETURN_MISMATCH_DISK` | Added `createStage5cLiveCompletionObserver` wrapping `createLiveStandaloneCompletionObserver` (preserving proof & `<= 5,000 ms` check) and returning `observerAckSha256` & `observedPostAckElapsedMs` from `recordIndependentObserverAck` | `S5C-16` (`PUBLISHED_CLEAN`, `postPublishDiagnostic: null`) |
| 8 | Medium | `DEFAULT_STAGED_MANIFEST_PATH` unused & `inspectStudyReadOnly` skipped `heldout-1..3` completion checks | Aligned `resolveArtifactCheck` with Stage 5A R1.2 (`manifestPath` -> `DEFAULT_STAGED_MANIFEST_PATH` -> `verifyNativeArtifacts`); `inspectStudyReadOnly` now calls `verifyAuthoritativeUnitCompletion` for all 5 physical batches (`fit-1..heldout-3`) and checks `heldout-1..3` `planIdentityHash === adm.planIdentityHash` | `S5C-13` (`physicalBatchesVerified: 5`, deleted `heldout-3` grant fails, default manifest parity), `s5c-run-skip-heldout-completion-inspect` |
| 9 | Medium | Test/mutation blind spots (`launchSpec`/`role-spec.json`, `reconcileObserverCompletion`, live path gates, `evaluator.mjs`) | Added `S5C-15` (real `runOfflineRoleSpec` round-trip over `launchSpec` & on-disk `role-spec.json`), `S5C-16`/`S5C-19` (observer throw, grant write failure absent & unreconcilable lock retention), `S5C-01`/`S5C-02` (direct live `runStage5cOfflineSlot` receipt/count/Option C/continuation checks + `assertStage5cLiveAuthorized`), `S5C-05` (end-to-end frozen `r1.4/evaluator.mjs` primary + diagnostics) | `S5C-01`, `S5C-02`, `S5C-05`, `S5C-15`, `S5C-16`, `S5C-19`, `s5c-run-enable-live-flag`, `s5c-run-bypass-qual-gaps-gate`, `s5c-run-live-skip-receipt-check`, `s5c-run-live-skip-continuation-check`, `s5c-core-skip-grant-unreconcilable-lock-retain` |
| 10 | Low | Receipt & `planIdentityHash` tightening | Requires `authorizedOfflinePredictions === 252` and `optionCStoragePolicyApproved === true` on live path (runner + core); requires non-null `HEX64_RE` `planIdentityHash` on `priorOnDisk.transcript` and `heldout-1..3` transcripts | `S5C-02`, `S5C-17`, `S5C-18`, `s5c-run-live-weaken-offline-count-252`, `s5c-run-live-skip-optionc-check`, `s5c-core-skip-prior-plan-id-required` |

---

## 3. Qualification Gaps Status

### Closed in R1.1
- **`GAP-5C-5` (`CLOSED_IN_R1_1`):** Pin-bridge worker thread leak / CLI hang on offline slots removed.
- **`GAP-5C-6` (`CLOSED_IN_R1_1`):** Synchronous between-role host sampling replaced with async periodic during-slot monitor architecture.

### Remaining Open Blocking Gaps (`qualificationGapsOpen: true`)
- **`GAP-5C-1` (`OPEN_BLOCKING`):** `rho=0.80` `PeakJobCommitBytes` unverified inside `V6WatchdogBroker.exe` (`--max-old-space-size=128`). Stage 3 `E-Q3` exercised only `V/0.20/D` (`164.60 MiB / 192 MiB`, `27.40 MiB` headroom).
- **`GAP-5C-2` (`OPEN_BLOCKING`):** `stage5-offline-worker.mjs` (`5df25f1c...`) lacks a live V6 smoke test, and its stdout JSON omits top-level `profileFitHash`/`rateAnchorFitHash` expected by frozen `r1.4/runner.mjs:1767-1778`.
- **`GAP-5C-3` (`OPEN_BLOCKING`):** 252-role 2-slot wall-time budget risk under one cold `V6WatchdogBroker.exe` per role — **amplification note:** under frozen `createLiveQualifiedWindowsV6BrokerPort` + `V6WatchdogBroker.exe`, each role SHA-256 hashes `node.exe` **6 times** (1× port creation, 2× JS pre/post verify, 1× C# ctor, 2× C# pre/post `verify_bindings`) => `~1,512` hashes of `node.exe` across 252 roles, further tightening the `2 × 225 s = 450 s` effective work window.
- **`GAP-5C-4` (`OPEN_BLOCKING`):** Live during-slot host RAM (`>= 1,536 MiB`), AC (`Online`), and monitor-gap (`<= 1,000 ms`) enforcement over a `300 s` multi-role offline slot under `V6WatchdogBroker.exe` remains unqualified.

---

## 4. Exact SHA-256 Hashes (`docs/audit/region-lab-calibration-confirmatory-stage5c-offline-r1.1/`)

| File | SHA-256 |
|---|---|
| `stage5c-offline-slot-core.mjs` | `d7e3c5aa5b9f84e6917886050bd48aa330222f9722f922505e9f78a3c13464bc` |
| `stage5c-offline-runner.mjs` | `8f8f23c772406319ee2b74604914e12ffef99f81c2679a72ecbae487fcc1087c` |
| `stage5c-offline-r1.1.test.mjs` | `3b56717b59794d58e240e41644b094639349ad3915178e6bcac312fbd2734e6f` |
| `mutation-check-stage5c-r1.1.mjs` | `08d0a17cb7b4bc0d3662d483c4327d34d9224f1b6b70b6d322319bee119887cf` |
| `run-stage5c-r1.1-verify.mjs` | `e4f28b0e790057ca3a5acf58aa5162dbf4ce33f771668b8da693570b61344eca` |
| `stage5c-offline-r1.1.tap` | `e2d7269d078b25656876063186c4e70ac9763ae1465579b7d921f2b65a478e25` |
| `mutations-stage5c-r1.1.json` | `3c041a61a4007cba952b76ed44e25a8fcc05bec880d6b8534e276106e5ab8de1` |
| `mutations-stage5c-r1.1-run1.json` | `62dd893993735cbba5becfabd0e26771cac7618af9fb965366f1cbda1e869f37` |
| `verification.json` | `b44da6a0138d96a828a6b122326e061d0aa63746c0dbcf0e4095df5958dd3578` |

Pinned worker unchanged: `stage5-prep-r1/stage5-offline-worker.mjs` (`5df25f1cee5e2cb79c40e0c17d112418a046eeb018b4e1a0c7520bf9f93a6940`).

---

## 5. Offline Verification Results & Disclosed Initial Runs

- **Final verifier run (`task-9426`, exit `0`, `freeMiB: 1,953.8`, unchanged `180/30/120 s` / `256 MiB` / concurrency `1`):**
  - `overallVerdict`: **`PASS_STAGE5C_OFFLINE_R1_1_OFFLINE_VERIFIED`**
  - Syntax checks: `5/5` `.mjs` PASS
  - Strict TAP (`stage5c-offline-r1.1.tap`): **`19/19 PASS`** (`68,186.347 ms <= 180,000 ms`, `0` fail/skip/todo)
  - Mutations (`mutations-stage5c-r1.1.json`): **`35/35 BEHAVIORAL`** (`0` survivors, `0` non-behavioral, `baselineElapsedMs: 69,850.4 ms`, `totalWallMs: 221,910.6 ms`)
  - CLI checks: `--verify-only` PASS (`runnerRevision: R1.1`, `runnerActive: false`, `liveExecutionAuthorized: false`, `qualificationGapsOpen: true`, `offlineReceiptsInactive: true`, `physicalBatchesVerified: 5`, `livePathExecutes: false`); `--batch offline-1`, `--batch offline-2`, `--batch fit-1` all exit `1` fail-closed; `runs/` absent.
  - Preservation: **`preservation.ok: true`** (`[]` failures across Stage 5C R1 `9/9` + report, P12, P14, `exec-r2-p14`, `exec-r3-p14`, `confirmatory-r1`/`r2`/`r3`, Stage 5A R1..R1.2-live, `r1.4/` `18/18`, `stage5-prep-r1/` `9/9`, Stage 2A/2B/3, Design R10, `OwnedHostTreeV6.cs`, V6 DLL, `native/` clean, `binding.mjs` `155/155`, `verify-design.mjs` `27/27` & `45/45`, `912` records + slot-3 absent).

- **Read-only `--verify-only --manifest` outside-sandbox checks (both exit `0`; sandboxed attempt hit expected `MANIFEST_MISSING` outside workspace):**
  - Default P14 (`exec-r1-p14`): `ok: true`, `runnerRevision: R1.1`, `manifestVerified: true`, `nativeArtifactsVerified: 5`, `pinnedFilesVerified: 43`, `v2SourcesVerified: 2`, `offlineReceiptsInactive: true`, `livePathExecutes: false`, `failures: []`.
  - R3 (`exec-r3-p14` + `confirmatory-r3`): `ok: true`, `runnerRevision: R1.1`, `manifestVerified: true`, `nativeArtifactsVerified: 5`, `pinnedFilesVerified: 43`, `v2SourcesVerified: 2`, `offlineReceiptsInactive: true`, `physicalBatchesVerified: 5`, `capturesCount: 26`, `monitorsCount: 26`, `storageAdmitted: true`, `planIdentityHash: 4842ee883919a92289bea735b7459f488763ecd512d667489b66dbc6cfbd074e`, `headroomBytes: 37,763,959` (`36.01 MiB`), `livePathExecutes: false`, `failures: []`.

- **Disclosed initial runs (all test/harness fixes; zero R1.1 implementation defects):**
  1. `task-9364`: `9/19 PASS` (`12.4 s`) — discovered frozen `storage-store.mjs:673` embeds `store.studyDir` inside `planIdentityHash`, breaking `fs.cpSync` cloning of `heldout-1..3` to new paths; plus `S5C-13` and `S5C-17` referenced wrong subdirectory names (`continuation-grants/`/`transcripts/` instead of `process-evidence/`). Fixed by reusing one fixed `_sharedStudyDir` path restored from `_sharedBackupDir` and fixing paths.
  2. `task-9383`: `17/19 PASS` (`170.0 s`) — exceeded `120 s` target because 4 full 252-role runs + 8 `heldout-1..3` re-seeds ran sequentially; only `S5C-15` (`env` array format) and `S5C-17` (`_DISK_` error label) failed. Fixed under revised plan (`stepMs: 40000` in `S5C-07`/`S5C-08`, pre-advanced clock for 3 multi-second roles in `S5C-11`, same-path restore in `S5C-10`, regex fix in `S5C-17`).
  3. `task-9414`: `18/19 PASS` (`67.1 s`) — `S5C-15` asserted `'NODE_ENV,NO_COLOR,TEMP,TMP'` instead of real `'SystemRoot,TEMP,TMP,WINDIR'`. Fixed assertion.
  4. `task-9419`: `19/19 PASS` (`68.7 s`), `34/35 BEHAVIORAL` (`mutations-stage5c-r1.1-run1.json`, `62dd8939...`) — `s5c-run-live-skip-continuation-check` hit `TARGET_AMBIGUOUS_2`. Tightened target context and re-ran cleanly (`task-9426`: `35/35 BEHAVIORAL`).

---

## 6. Next Step

Run an independent read-only re-review of Stage 5C R1.1 against all 10 R1 findings. Live offline execution remains blocked pending separate owner authorization to run bounded qualification closing `GAP-5C-1` through `GAP-5C-4` before activating either offline receipt.
