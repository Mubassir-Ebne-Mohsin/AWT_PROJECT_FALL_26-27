# Stage B V3 (R3/R4 Source-Only Integration) Handoff for Codex Review

- **Date:** 2026-12-01
- **Owner:** Antigravity (sole implementation owner)
- **Scope:** R3/R4 source-only Stage B integration and freshly pinned non-executable Stage B V3 proposed packet (`docs/CODEX-R2B-CLEANUP-PROOF-REVIEW-2026-12-01.md` & `docs/CODEX-R2-STAGE-B-V2-REVIEW-2026-12-01.md`).
- **Execution Boundary:** **ZERO** C# compilation (`csc.exe`), **ZERO** native process execution, **ZERO** receipt activation (`approval.timing-feasibility-r2.json` remains deferred `9debada6...`), **ZERO** physical preflight/measurements, **ZERO** commits/pushes, **ZERO** `.env` or `m2-profile-source.json` touches.
- **Stage 8 Status:** Remains **incomplete** (latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42`).

## 1. What Was Implemented

1. **R3 — Wired Stage B CLI & Partial Evidence Persistence (`calibration/region-lab/timing-feasibility-r2-stage-b.mjs`, `calibration/region-lab/lib/timing-r2-stage-b-runner.mjs`, `calibration/region-lab/lib/timing-r2-harness.mjs`):**
   - Exported `verifyStageBPackageAndSourcesR2` and `executeStageBCliR2` (with `isMain` guard preserving `--max-old-space-size=192` respawn and deferred fail-closed exit `2`).
   - Enforces exact Stage B authorization, packet-to-receipt hash binding, `stageCPhysicalCampaignAuthorized === false`, `r2ConsumptionLedgerMustRemainAbsent === true`, compiler SHA-256 (`46809206...`) + `/warnaserror+` + `/deterministic` ban, full 30-file transitive Stage B source-closure pin verification (`verifyLocalImportClosureR2` + exact `stageBSourceClosureInventorySha256`), and absent R2 ledger BEFORE any build or broker startup.
   - Routes authorized invocations to `buildStageBBinariesR2` + `runStageBValidationR2` (Phases 1–3, `samplerKind: 'stageB'`, never Stage C).
   - `buildStageBBinariesR2` persists exclusive build provenance JSON (including `buildPassed`, `failureReason`, `exitCode`, `stdout`, `stderr`, `binaryExistsAfter`, `sourceStableAfter`) BEFORE throwing on build failure.
   - `runStageBValidationR2` persists per-phase evidence (`exclusiveResultFile`) immediately after each phase settles AND persists a failed/partial `stage-b-validation-summary.json` (attaching `err.partialSummary`) on build failure, host-gate block, timeout, or unexpected phase throw.
   - Extended `TIMING_SOURCE_ALLOWLIST_STAGE_B_R2` to all 30 Stage B source-closure files (preserving `TIMING_SOURCE_ALLOWLIST_STAGE_A_R2` 22 files untouched).
2. **R4 — Phase 3 Native Fixture Adapters, Observed Invocation Counts & Stop-on-First-Failure (`calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs`, `calibration/region-lab/lib/timing-r2-stage-b-runner.mjs`):**
   - Implemented all 10 source-derived Phase 3 checks matching pinned `timing-r2-win32-job-broker-v3.cs` (`cfbade5b...`) profiles and wire semantics (`PHASE3_ORDERED_CHECK_SPECS_R2`, `buildStageBPhase3NativeChecksR2`).
   - Non-invasive transport-level RPC observer (`createCheckTrackerR2`) counts ACTUAL child launches (`13`, including post-spawn `simulateAssignFailure` rollback replies with `pid > 0`) and ACTUAL pre-launch rejected RPCs (`6`) — never hardcoded or substituted from expected counts.
   - Each check provides a real `onAbort(ctx)` hook that shuts down every open broker under `ctx.cleanupDeadlineEpochMs` and returns an authentic affirmative or negative cleanup proof derived strictly from `broker.shutdown(...)` and `broker.activeJobIds`.
   - `runStageBPhase3ControlledSuiteR2` validates check order/identity against `expectedOrderedChecks`, rejects missing or mismatched observed launch/rejection counts, stops immediately (`break`) on the first unexpected failure/leak/count mismatch/throw, and enforces suite-level `countsVerified` (evaluated by `evaluateStageBMarginR2`).
3. **Freshly Pinned Stage B V3 Proposed Packet (`calibration/region-lab/timing-feasibility-r2-stage-b-v3.proposed.json` & `docs/REGION-LAB-TIMING-R2-STAGE-B-V3-PROPOSAL.md`):**
   - Non-executable (`stageBCompilationAndNativeAuthorized: false`, `stageCPhysicalCampaignAuthorized: false`, `attemptsAuthorized: 0`, `r2ConsumptionLedgerMustRemainAbsent: true`).
   - Pins all 30 Stage B source-closure files (`stageBSourceClosureInventorySha256: 21d31044d1159a4aeb81155f473c1bfc6518a77438683654323aa85c3cfda6fc`, 26 local ESM closure, 0 missing), unchanged host/margin/compiler gates, exclusive output dir `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v3-run-20261201/`, superseding V2 (`4965b613...`).

## 2. Changed & New Files (Exact SHA-256)

| File | Role | SHA-256 |
| --- | --- | --- |
| `calibration/region-lab/lib/timing-r2-stage-b-runner.mjs` | Modified (R3/R4) | `5293f6d80f17e9e8ea0f018e924ba37a13b4c5591051c05deb4a144a9a4902f8` |
| `calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs` | New (R4) | `daa253293d9dfc4b8f840111e95bdb754fd4788fda41af14d49b5e42698ad570` |
| `calibration/region-lab/timing-feasibility-r2-stage-b.mjs` | Modified (R3) | `8f4b494270487b818daeee28f315e2b5ea803e74ffc1576ea5fb4bcdb305dc69` |
| `calibration/region-lab/lib/timing-r2-harness.mjs` | Modified (R3) | `9c58a825bdfe720fbc5c8f0604c4ab4f4e2855eefdd1a285fafc494494207e80` |
| `calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs` | Updated mock counts + stop-on-first-failure | `08de1814ad41953747c2f584d0d981a30cc37cebd0734d48138b140d8fd90499` |
| `calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs` | Updated R2-4 check 1 mock counts only | `809e005051d0a7db63761d51d80cf9ebe280de4ac9846e4576b60e2a080e90a7` |
| `calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs` | New (R3/R4 suite) | `3e7f2d41a04fc616a30fd1927eb11253da039292acaef9e5b8a5f7a9f7e8ba51` |
| `calibration/region-lab/timing-feasibility-r2-stage-b-v3.proposed.json` | New (Stage B V3 packet) | `d823ae91e77ed51e22709e35ff109d602dc61548959c2c6caa3a0d0c5240e860` |
| `docs/REGION-LAB-TIMING-R2-STAGE-B-V3-PROPOSAL.md` | New (V3 guide) | `f04f5aecb508b6ba60399d54028502c2f71ed621167c18206d1cc09cf6d1cfb8` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v3-r3-r4-20261201/stage-b-v3-verification-v3.json` | Final clean exclusive audit | `2bc6832c5e7e06feb2434e5f12766d966098e22da74f4d103d90b3bef81a00a6` |

## 3. Initial Failures & Fixes Recorded Honestly

1. **Existing Phase 3 mock fixtures (3 expected failures after R4 enforcement):** `timing-r2-stage-b-runner.test.mjs` omitted observed counts and asserted old loop-continue `passedCount: 9`, and `timing-r2-stage-b-scheduling-watchdogs.test.mjs` (`R2-4` check 1) omitted `actualChildLaunches: 1`. Updated those 2 mock fixtures to supply observed counts and updated `p3Fail` to assert R4 stop-on-first-failure (`passedCount: 3, executedCount: 4`); zero prior watchdog/proof assertions weakened.
2. **Real integration bugs caught by `R3-1`:** (a) Phase 1/2 and `resolveBrokerFactory` did not forward `receipt` to `createBrokerClient` (`TIMING_R2_ENGINEERING_APPROVAL`); (b) `executeStageBCliR2` defaulted `samplerKind` to `'stage-b-isolated-native'` instead of `'stageB'`, falling into `OwnedHostSamplerR2`'s `stageC` branch (`TIMING_R2_PHYSICAL_NOT_AUTHORIZED`). Fixed both before pinning V3.
3. **Initial audit runs (`stage-b-v3-verification.json` `e83fbb68...` and `stage-b-v3-verification-v2.json` `8d0d92b5...`, both preserved untouched):** `v1` caught 6/8 runtime mutations (`R3M1` masked by downstream orchestrator auth; `R4M8` masked by R2b contradictory-ID rejection in `evaluateCleanupHookOutcomeR2`), ran `timing-r1-core.test.mjs` instead of the 4 R2b-compatible frozen suites, and counted top-level `screen1` entries only. Added direct `verifyStageBPackageAndSourcesR2` auth assertion in `R3-2`, updated `R4M8` to fabricate a self-consistent positive proof, repinned V3 packet (`d823ae91...`), ran the exact 4 compatible frozen suites (`53/53`), and cryptographically verified all `13/13` `screen1` `manifest.json` files + `report.json` (`076ab7ea...`) in `stage-b-v3-verification-v3.json` (`2bc6832c...`).

## 4. Final Verification Evidence (`stage-b-v3-verification-v3.json` — `2bc6832c...`)

- **Syntax (`node --check`):** `18/18` R2 `.mjs` files PASS.
- **Stage B V3 closure:** `30` pinned files, `26` local ESM closure, `0` missing, exact packet-to-live hash match (`21d31044...`).
- **Tests:** `104/104` PASS (`51/51` across all 9 R2 synthetic suites + `53/53` across 4 compatible frozen R1/V4 suites).
- **Mutations:** `15/15` caught via `AssertionError` (`8/8` R3/R4 runtime mutations `R3M1`–`R4M8`, `exitStatus: 1`, `timedOut: false`, + `7/7` Stage B V3 packet mutations `PM1`–`PM7`).
- **Live deferred CLI fail-closed:** Stage B V3 `--build-and-validate` exit `2` (`TIMING_R2_STAGE_B_NOT_AUTHORIZED`, `binariesExist: false`, `r2LedgerExists: false`); Stage C `--preflight` & `--measure` exit `2` (`TIMING_R2_PHYSICAL_NOT_AUTHORIZED`).
- **Preservation & isolation:** `0` Stage B `.exe` binaries, `0` R2 consumption ledger, `13/13` consumed `screen1` manifest files verified, `44/44` frozen V4 pins (`c857ca48...`), accepted R1a transport (`1a6974e5...`), R1a audit (`a5a2e8bf...`), accepted R2b audit (`41438052...`), archived R2b baselines, V1 (`67f42749...`) & V2 (`4965b613...`) proposals, pinned C# sources (`cfbade5b...`, `c1dc900f...`), deferred receipt (`9debada6...`), and frozen V1/V2 binaries (`04bee4e0...`, `3981d195...`) all byte-for-byte intact.

## 5. Remaining Limitations & Next Step

- All verification in this checkpoint is strictly **source-only and synthetic**; real Windows compilation (`csc.exe`), real `GetSystemPowerStatus` latency/margin, real Win32 Job Object containment, and real Phase 3 PowerShell fixtures have NOT been executed yet.
- **Next step:** Codex review of R3/R4 integration and Stage B V3 proposed packet (`d823ae91...`), followed by explicit owner Stage B authorization before any compilation or isolated native execution. Stage C 9-cell physical integration and measurement authorization remain separate future steps.
