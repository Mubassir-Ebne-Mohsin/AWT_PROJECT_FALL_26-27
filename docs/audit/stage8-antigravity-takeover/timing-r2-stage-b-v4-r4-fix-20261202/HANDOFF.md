# Stage B V4 (Narrow R4 Fixture Blockers Fix) Handoff for Codex Re-Review

- **Date:** 2026-12-02
- **Owner:** Antigravity (sole implementation owner)
- **Scope:** Narrow source-only fix for ONLY the two `[P1]` R4 fixture blockers in `docs/CODEX-R2-STAGE-B-V3-REVIEW-2026-12-02.md` (`323dd708...`) plus freshly pinned non-executable Stage B V4 proposed packet.
- **Execution Boundary:** **ZERO** C# compilation (`csc.exe`), **ZERO** native process execution, **ZERO** receipt activation (`approval.timing-feasibility-r2.json` remains deferred `9debada6...`), **ZERO** physical preflight/measurements, **ZERO** commits/pushes, **ZERO** `.env` or `m2-profile-source.json` touches.
- **Stage 8 Status:** Remains **incomplete** (latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42`).

## 1. Exact Fixes for Both `[P1]` Blockers

1. **Blocker #1 — Emergency Cleanup Owned-Tree Exit Proof (`calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs`, `calibration/region-lab/timing-feasibility-r2-stage-b.mjs`):**
   - Removed the `emergencyExitVerified && broker.exited` cleanup bypass in `finalizeCheckCleanup`.
   - Check 10 (`containment_4096b_framing_and_stdin_eof`) NEVER treats broker exit or a cleared broker `ActiveJobs` dictionary as verified owned-tree cleanup.
   - Added `verifyEmergencyOwnedTreeExit` calling an injectable bounded `verifyOwnedEmergencyExit` verifier (default `null` -> fail-closed `EMERGENCY_CLEANUP_OWNED_TREE_PROOF_UNAVAILABLE`), validating the returned proof strictly with `isVerifiedExitProofR2(...)` plus exact handle identity match (`containerId`, `pid`, `identityToken`) and `broker.exited === true` within the cutoff.
   - `finalizeCheckCleanup` cross-checks BOTH `broker.activeJobIds` AND `rec.launchedHandles` against `rec.verifiedEmergencyExitIds`; any unverified job ID (even if the broker cleared `activeJobIds` on exit, or if an extra unverified job remains in `activeJobIds`, or if two distinct brokers emit colliding bare `job-1` IDs) is preserved in `unresolvedIds` with `cleanupComplete: false` and `passed: false`.
   - Honest native disclosure preserved in V4 packet & guide: pinned C# broker V3 (`cfbade5b...`) `EmergencyCleanupAllJobs()` does not query affirmative empty-tree proof after `TerminateJobObject`, so Check 10 fails closed with preserved debt unless an independently verified bounded owned-tree exit verifier is provided.
2. **Blocker #2 — Monotonic Abort Fencing & Late-Handle Quarantine (`calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs`, `calibration/region-lab/lib/timing-r2-stage-b-runner.mjs`):**
   - Propagated a per-check `abortSignal` and `sharedCleanupDeadlineAt` from `runStageBPhase3ControlledSuiteR2` into `check.run(...)`.
   - Replaced the catch-only `aborted` boolean with a monotonic, non-resettable per-run `abortState` locking `originalCleanupDeadlineAt` / `originalCleanupDeadlineEpochMs` write-once.
   - Fenced `openBroker`, `broker.start`, `broker.hello`, `broker.sendRpc` (allowing only cleanup RPCs `terminate`/`verify`/`shutdown`/`set-cleanup-cutoff` after abort), `broker.launchContainedQuery` (including `onPreResume`), `runContainedJobAndVerify`, Check 10 raw stdin/EOF paths, and `buildCheck` post-executor return.
   - Any late `hello()` or `launchContainedQuery()` resolving after abort is quarantined strictly under the ORIGINAL immutable cutoff (never renewing cleanup windows), retains explicit unresolved debt if expired or unverified, blocks any subsequent broker creation/launch, and never returns `passed: true`.

## 2. Changed & New Files (Exact SHA-256)

| File | Role | SHA-256 |
| --- | --- | --- |
| `calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs` | Modified (Blockers #1 & #2) | `13adf118f83e427ae9a024dc2c353a9508e9cae600a41ba3656a4226cf153787` |
| `calibration/region-lab/lib/timing-r2-stage-b-runner.mjs` | Modified (propagate per-check `abortSignal` & `sharedCleanupDeadlineAt`) | `f397bc715ada6c1fcc3d0e6832328fe8edd9ac1b1a8a4f744a23a728f95bd2c4` |
| `calibration/region-lab/timing-feasibility-r2-stage-b.mjs` | Modified (forward optional `verifyOwnedEmergencyExit`) | `29091f18be37740c3189f3c87c8a8f47da0fca34867f474d8e2f05a2c53141c1` |
| `calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs` | Modified (added `R4-3` & `R4-4` + `R3-1` positive verifier) | `26ffdf46d469d360fb5991ea718bd304ed15863a20e41881d32bd8bc612d716e` |
| `calibration/region-lab/timing-feasibility-r2-stage-b-v4.proposed.json` | New (Stage B V4 packet, 30-file closure `453b3011...`) | `39ff2bc708bfa9c4524d404afe1bca1aba0294441b32d842ea76f3d37daaf016` |
| `docs/REGION-LAB-TIMING-R2-STAGE-B-V4-PROPOSAL.md` | New (Stage B V4 guide) | `cdd0e4f37c7475c72ab7363c65c149db3f24ac210ce2b2135655150de2c4e0d5` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v4-r4-fix-20261202/stage-b-v4-verification.json` | Exclusive Stage B V4 audit | `093ea010ef4da432452d432d4307715d0daef4c91ccaeb7feb2addc31aa3f0db` |

## 3. Initial Failure & Fix Recorded Honestly

- Immediately after removing the Check 10 emergency exit shortcut, running `timing-r2-*.test.mjs` produced the expected honest failure on `R3-1` (`phase3=9/10`, `UNRESOLVED_CONTAINERS:1`) because `R3-1` did not pass a `verifyOwnedEmergencyExit` callback — AND caught a subtle multi-broker ID collision where two distinct brokers emitting bare `job-1` collapsed into a single `Set` entry. Qualified colliding unresolved IDs across distinct sessions in `finalizeCheckCleanup`, passed a synthetic `verifyOwnedEmergencyExit` in `R3-1`, and added `R4-3` (5 subcases) and `R4-4` (4 subcases) regressions.

## 4. Verification Summary (`stage-b-v4-verification.json` — `093ea010...`)

- **Syntax (`node --check`):** `18/18` R2 `.mjs` files PASS.
- **Stage B V4 closure:** `30/30` pinned files match live disk (`453b3011...`, `26` local ESM closure, `0` missing).
- **Tests:** `106/106` PASS (`53/53` across all 9 R2 synthetic suites + `53/53` across 4 compatible frozen R1/V4 suites).
- **Mutations:** `19/19` caught via `AssertionError` (`12/12` runtime mutations `R3M1`–`R4M12` with `exitStatus: 1, timedOut: false` — including `R4M9_EMERGENCY_BYPASS_ON_BROKER_EXIT`, `R4M10_SKIP_EMERGENCY_PROOF_IDENTITY_CHECK`, `R4M11_DISABLE_POST_ABORT_OPEN_BROKER_FENCE`, `R4M12_RENEW_CUTOFF_ON_EXPIRED_LATE_HANDLE` — plus `7/7` Stage B V4 packet mutations `PM1`–`PM7`).
- **Live deferred CLI fail-closed:** Stage B V4 `--build-and-validate` exit `2` (`TIMING_R2_STAGE_B_NOT_AUTHORIZED`, `binariesExist: false`, `r2LedgerExists: false`); Stage C `--preflight` & `--measure` exit `2`.
- **Preservation & isolation:** `0` Stage B `.exe` binaries, `0` R2 consumption ledger, `13/13` consumed `screen1` manifest files + `report.json` (`076ab7ea...`) verified, `44/44` frozen V4 pins (`c857ca48...`), Stage B V3 packet (`d823ae91...`), V3 guide (`f04f5aec...`), V3 audit (`2bc6832c...`), V1/V2 proposals (`67f42749...`, `4965b613...`), accepted R1a transport (`1a6974e5...`), R2b audit (`41438052...`), archived V3 baselines, pinned C# sources (`cfbade5b...`, `c1dc900f...`), deferred receipt (`9debada6...`), and frozen V1/V2 binaries (`04bee4e0...`, `3981d195...`) all byte-for-byte intact.

## 5. Remaining Limitations & Next Step

- Source-only and synthetic verification only; zero compilation or native execution performed.
- **Next step:** Codex re-review of the two R4 fixture blocker fixes and Stage B V4 proposed packet (`39ff2bc7...`) before any separate exact owner Stage B build/native authorization.
