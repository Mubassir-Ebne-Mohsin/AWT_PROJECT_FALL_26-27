# Region Lab Confirmatory — Stage 5C Offline-Slot Runner R1.2 (Source-Only, Inactive)

**Date:** 2026-12-30  
**Status:** `PASS_STAGE5C_OFFLINE_R1_2_OFFLINE_VERIFIED` — **SOURCE-ONLY, INACTIVE** (`runnerActive: false`, `liveExecutionAuthorized: false`, `qualificationGapsOpen: true`, `0/252` offline predictions, calibration verdict **`PENDING`**).  
**Supersedes:** Stage 5C R1 (`docs/audit/region-lab-calibration-confirmatory-stage5c-offline-r1/`) and Stage 5C R1.1 (`docs/audit/region-lab-calibration-confirmatory-stage5c-offline-r1.1/`), both preserved untouched.  
**Independent Stage 5C R1.1 Re-Review Verdict:** `HOLD_FIX_REQUIRED` (subagent `69ac893e-03fa-432f-8443-9f564079c77a`; closed `9/10` original R1 findings and flagged `1` High, `2` Medium, `3` Low newly introduced issues in R1.1).  
**Independent Stage 5C R1.2 Re-Review:** **`APPROVE_INACTIVE_CANDIDATE`** (subagent `d4698a59-390e-48be-bb83-0b5d85aece73`; `6/6` R1.1 findings `CLOSED`, `10/10` original R1 findings `CLOSED`, `0` High / `0` Medium new issues; `4` non-blocking Low notes disclosed below).

---

## 1. Scope & Preservation

- **Zero** edits to Stage 5C R1 (`9/9` + report), Stage 5C R1.1 (`9/9` + report), frozen `r1.4/` (`18/18`), `stage5-prep-r1/` (`9/9`), frozen P12 (`a72af3d5...`), frozen P14 (`8e755d51...`), `exec-r2-p14/`, `exec-r3-p14/` (inactive offline templates `c8db2348...`, `f3919618...`), `confirmatory-r1`/`r2`/`r3`, Stage 5A R1..R1.2-live, Stage 2A/2B/3, Design R10, `OwnedHostTreeV6.cs`, V6 DLL (`dc936f93...`), `calibration/region-lab/native/` (clean), or Stage 8/9 evidence.
- **Zero** native compilation/loading, live broker/helper/worker launches, Job Objects, live engine calls, predictions, physical captures, receipt activation, commits, or pushes (`HEAD` remains `1ae9a75`).

---

## 2. R1.1 Re-Review Findings & R1.2 Fixes

| # | Severity | R1.1 Finding | R1.2 Fix | Regression / Mutant |
|---|---|---|---|---|
| 1 | High | `createLiveDuringHostMonitor` called `JSON.parse()` on plain-text stdout from `timing-r2-win32-power-status-v2.exe` (`"Online"` / `"Offline"`), guaranteeing failure after attempt consumption | Added exported `parsePowerHelperStdout(stdout)` accepting ONLY literal `'Online'` or `'Offline'` after BOM/whitespace trim (returning `'UNKNOWN'` otherwise; never calls `JSON.parse`), matching `stage5-host-gate.mjs:372` and `Invoke-V6PhysicalUnit.ps1:115-119,202-204` | `S5C-20`, `s5c-run-power-json-parse-bug` |
| 2 | Medium | `createLiveDuringHostMonitor` did not kill or guard in-flight `execFile` after `stop()` | Tracked `stopped` and `activeChild`; `stop()` sets `stopped = true`, calls `activeChild?.kill()`, clears handle, and callback short-circuits on `stopped` with `try/catch` around `clock.nowMs()` | `S5C-20`, `s5c-run-monitor-stop-no-kill` |
| 3 | Medium | `persistSlotOutputsSafe` used `getTotalBytesUsed()` instead of `getEffectiveChargedBytes()`, omitted `.tmp.*` overhead, and lacked `&& slotResult?.studyLockRetained !== true` on canonical writes | Switched to `getEffectiveChargedBytes()` (fallback `getTotalBytesUsed()`), included transient atomic write peak overhead (`max(cur + 2*sum, cur + sum + 2*prop)` for canonical; `cur + 2*sum` for failed diagnostic), and required `studyLockRetained !== true` on canonical branch | `S5C-20`, `s5c-run-persist-skip-effective-bytes` |
| 4 | Low | `validateDuringHostSampleBatch` could pass with `sampleCount === 0` on a short `< 1,000 ms` slot | Added `requireAtLeastOneSample = false` option (`check(state.sampleCount >= 1, 'DURING_HOST_NO_SAMPLES_COLLECTED')`), enabled on the final post-loop `duringHostMonitor.stop()` check | `S5C-20`, `s5c-core-skip-require-at-least-one-sample` |
| 5 | Low | `validateWorkerOutcomeFrame` did not cross-check `frame.compactBytes` against serialized `frame.record` length | Imports `serializeCompactCanonical` from frozen `r1.4/storage-store.mjs` and asserts `frame.compactBytes === serializeCompactCanonical(rec).length` | `S5C-12`, `s5c-core-skip-compact-bytes-parity` |
| 6 | Low | Minor items: `ensureBrokerTerminatedAfterAbruptThrow` ran even when `observed != null`, `createStage5cLiveCompletionObserver` lacked explicit non-reentrancy guard, `S5C-10` omitted `aliveBefore === false`, `S5C-16` tested observer & reconcile separately | Inner `finally` invokes `ensureBrokerTerminatedAfterAbruptThrow` only when `port != null && observed == null` (preserving Design R10 at-most-one-kill while retaining lock whenever `observed?.brokerTerminationVerified !== true`); explicit `inFlight` non-reentrancy guard in `createStage5cLiveCompletionObserver`; added `aliveBefore === false` case to `S5C-10` and wired `obs` directly into `reconcileObserverCompletionForTestOnly` in `S5C-16` | `S5C-10`, `S5C-16`, `s5c-core-skip-abrupt-broker-cleanup` |

All 10 original Stage 5C R1 findings are now **CLOSED** (with `GAP-5C-5` closed in R1.1 and `GAP-5C-6` closed in R1.2).

---

## 3. Open Blocking Qualification Gaps (`qualificationGapsOpen: true`)

- **`GAP-5C-1` (`OPEN_BLOCKING`):** `rho=0.80` `PeakJobCommitBytes` unverified inside `V6WatchdogBroker.exe` (`--max-old-space-size=128`).
- **`GAP-5C-2` (`OPEN_BLOCKING`):** `stage5-offline-worker.mjs` (`5df25f1c...`) lacks a live V6 smoke test and omits top-level `profileFitHash`/`rateAnchorFitHash`.
- **`GAP-5C-3` (`OPEN_BLOCKING`):** 252-role 2-slot wall-time budget risk under one cold `V6WatchdogBroker.exe` per role (6× `node.exe` SHA-256 hashes/role => `~1,512` hashes across 252 roles vs `2 × 225 s = 450 s` effective work window).
- **`GAP-5C-4` (`OPEN_BLOCKING`):** Live during-slot host RAM (`>= 1,536 MiB`), AC (`Online`), and monitor-gap (`<= 1,000 ms`) enforcement across a `300 s` multi-role offline slot under `V6WatchdogBroker.exe` remains unqualified.

---

## 4. Exact SHA-256 Hashes (`docs/audit/region-lab-calibration-confirmatory-stage5c-offline-r1.2/`)

| File | SHA-256 |
|---|---|
| `stage5c-offline-slot-core.mjs` | `77d7e6ec0a169fc205a8b8fe34cf4413e1b723c10db41274e3eb20f7f0dc56ce` |
| `stage5c-offline-runner.mjs` | `35601c0a9bf37fb7f8d82f79403b687800bc0f940a49e5ed2ebce19c633f4c77` |
| `stage5c-offline-r1.2.test.mjs` | `f12c0a2295ce8660dc1a21021915ac32af3bc693ecfa65d232e03b2058ef9a1d` |
| `mutation-check-stage5c-r1.2.mjs` | `136c9b5cc23d4fcbdbc10bb7a199630d2433d5db3d3338007537013486113d33` |
| `run-stage5c-r1.2-verify.mjs` | `983e90b98eaee0cae394d30ac97feab143278dfb090f7dd2db10a2bee6043722` |
| `stage5c-offline-r1.2.tap` | `60f12e0660bad4d862731045b0238b5ae2297896a495c9abfdf2f85beeb6b492` |
| `mutations-stage5c-r1.2.json` | `4c35ee7e8038c9ead98b980b176407536255c8f62fa6cdf6103da8e7302c766d` |
| `verification.json` | `cc827a0e982294a401745bbde2b06b806e3cb04774155038cc1253424fd0cdcb` |

---

## 5. Verification Results (First Run Clean — `task-9469`)

- **Overall verdict:** **`PASS_STAGE5C_OFFLINE_R1_2_OFFLINE_VERIFIED`** (`freeMiB: 1,560.2`, unchanged `180/30/120 s` / `256 MiB` / concurrency `1`)
- **Syntax checks:** `5/5` `.mjs` PASS
- **Strict TAP (`stage5c-offline-r1.2.tap`):** **`20/20 PASS`** (`69,396.667 ms <= 180,000 ms`, `0` fail/skip/todo)
- **Mutations (`mutations-stage5c-r1.2.json`):** **`40/40 BEHAVIORAL`** (`0` survivors, `0` non-behavioral, `baselineElapsedMs: 68,265.8 ms`, `totalWallMs: 222,233.9 ms`)
- **CLI checks:** `--verify-only` PASS (`runnerRevision: R1.2`, `physicalBatchesVerified: 5`, `inactiveBatchFailClosed: true`, `runs/` absent)
- **Preservation:** **`preservation.ok: true`** (`[]` failures incl. Stage 5C R1 `9/9` + report, Stage 5C R1.1 `9/9` + report, P12, P14, `exec-r2-p14`, `exec-r3-p14`, `confirmatory-r1`/`r2`/`r3`, Stage 5A R1..R1.2-live, `r1.4/` `18/18`, `stage5-prep-r1/` `9/9`, Stage 2A/2B/3, Design R10, `OwnedHostTreeV6.cs`, V6 DLL, `native/` clean, `binding.mjs` `155/155`, `verify-design.mjs` `27/27` & `45/45`, `912` records + slot-3 absent)
- **Outside-sandbox read-only `--verify-only --manifest` checks (both exit `0`; sandboxed run hit expected `MANIFEST_MISSING`):**
  - Default P14 (`exec-r1-p14`): `ok: true`, `runnerRevision: R1.2`, `manifestVerified: true`, `nativeArtifactsVerified: 5`, `pinnedFilesVerified: 43`, `v2SourcesVerified: 2`, `offlineReceiptsInactive: true`, `livePathExecutes: false`.
  - R3 (`exec-r3-p14` + `confirmatory-r3`): `ok: true`, `runnerRevision: R1.2`, `manifestVerified: true`, `nativeArtifactsVerified: 5`, `pinnedFilesVerified: 43`, `v2SourcesVerified: 2`, `offlineReceiptsInactive: true`, `physicalBatchesVerified: 5`, `capturesCount: 26`, `monitorsCount: 26`, `storageAdmitted: true`, `planIdentityHash: 4842ee883919a92289bea735b7459f488763ecd512d667489b66dbc6cfbd074e`, `headroomBytes: 37,763,959` (`36.01 MiB`), `livePathExecutes: false`.

---

## 6. Independent Re-Review Verdict & Non-Blocking Low Notes

Subagent `d4698a59-390e-48be-bb83-0b5d85aece73` returned **`APPROVE_INACTIVE_CANDIDATE`**:
- All `6/6` R1.1 findings (`High #1`, `Medium #1`, `Medium #2`, `Low #1`, `Low #2`, `Low #3`) and all `10/10` original R1 findings are **`CLOSED`**.
- `0` High / `0` Medium new issues.
- All hashes and preservation invariants verified (`7/7` R1.2 `fileHashes`, `8/8` report table hashes, R1 `9/9` + report, R1.1 `9/9` + report, `r1.4/` `18/18`, `stage5-prep-r1/` `9/9`, inactive `exec-r3-p14/` offline templates, clean `calibration/region-lab/native/`).
- Non-blocking Low notes for future hardening: (1) theoretical `start()`-after-`stop()` generation race on reused `createLiveDuringHostMonitor` instance (production builds one fresh monitor per slot); (2) sync-callback double assignment in injected test-double `execFileFn` (real `node:child_process.execFile` is async); (3) optional dedicated test/mutant for `LIVE_OBSERVER_REENTRANT_CALL_FORBIDDEN`, `studyLockRetained !== true`, and `* 2` `.tmp.*` multiplier; (4) cosmetic `R1.1` references in comments/trace strings (`stage5c-offline-runner.mjs:816,902`, `stage5c-offline-slot-core.mjs:78,84,114`).

## 7. Next Step

Stage 5C R1.2 is approved as an **inactive, source-only candidate**. Live offline execution stays blocked pending separate owner authorization to run bounded disposable qualification closing `GAP-5C-1` through `GAP-5C-4` before activating either offline receipt.
