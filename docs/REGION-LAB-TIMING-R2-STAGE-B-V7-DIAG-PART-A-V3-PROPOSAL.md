# Part A Telemetry-Only Bounded Phase-1 Diagnostic Stop-Gate Revision (v3)

- **Date:** 2026-12-02
- **Author / Role:** `Antigravity` (sole Stage 8 implementation owner), returned for `Codex` source re-review
- **Review Basis:** [docs/CODEX-R2-V7-DIAG-PART-A-V2-REVIEW-2026-12-02.md](CODEX-R2-V7-DIAG-PART-A-V2-REVIEW-2026-12-02.md) (`d93c359a2dceb44371e9d374c7d90af5f518c642622b7d68f1af4e5263326025`)
- **Freshly Pinned Non-Executable v3 Packet:** [timing-feasibility-r2-stage-b-v7-diag-part-a-v3.proposed.json](../calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v3.proposed.json) (`0b9815a8bf457a52f51034ef95d0e0323668b49c801501be7e5f3e334c6ca11a`)
- **Complete 36-File Closure Inventory SHA-256:** `7032d91ea5a02c4142cac2e66a981aede0fda4776ad6e617cfb95850c8df5234` (`33` preserved V7 pins + `3` additive Part A files; `31` local ESM modules, `0` missing)
- **Exclusive Verification & 16-Mutation Audit:** [diag-part-a-v3-verification.json](audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-v3-20261202/diag-part-a-v3-verification.json) (`a7a345ad769ae4135ff3d9b7d5394118d3063c81f79cc5c617c74fdb674aca4e`)
- **Status:** **PROPOSED FOR CODEX RE-REVIEW — NOT APPROVED — NOT EXECUTABLE — ZERO NATIVE EXECUTION, ZERO REBUILD, ZERO RECEIPT ACTIVATION, ZERO 50 MS PART B DRAIN, ZERO COMMIT/PUSH**
- **Milestone / Stage 8 Status:** `S8-M1` remains **ACTIVE** (awaiting Codex v3 re-review -> separate exact owner diagnostic authorization). Stage 8 remains **incomplete** (`29 passed, 9 failed, 4 inconclusive of 42`).

---

## 1. Narrow v3 Stop-Gate Corrections (Additive Part A Modules Only)

Archived the reviewed v2 baseline (`timing-r2-diag-part-a-observer.mjs` `4b2fd0c0...`, `timing-feasibility-r2-stage-b-v7-diag-part-a.mjs` `072d7f8a...`, `timing-r2-diag-part-a.test.mjs` `9aaf132b...`, v2 packet `3b48bf0e...`, v2 audit `0cf6f077...`) under `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-v3-20261202/baseline/`. Preserved all 33 pinned V7 files (`65c1d1f3...`), frozen V7 binaries (`f515a59e...`, `2ccd7299...`), V7 receipts/markers/evidence, and v1/v2 packets/guides/audits untouched byte-for-byte.

### Fix 1 — Strict Diagnostic AC Online Enforcement (`[P2]`)
- `DiagnosticWireCapturingBrokerClientV4.handleBrokerMessage` inspects every `job-exited` event with unmodified `parsePowerStatusOutputV2` (without modifying V7 base acceptance semantics or manufacturing `true` from `null`).
- Whenever `parsed.ok && parsed.acPower !== true` (`Offline` -> `false` or `Unknown` -> `null`), the observer records `powerViolations` and latches a diagnostic stop (`DIAGNOSTIC_POWER_OFFLINE` / `DIAGNOSTIC_POWER_UNKNOWN`).
- After the active sample completes verified owned cleanup cleanly (`activeJobIds.size === 0`), `_diagScheduleStopSignal()` invokes `onDiagnosticStop` on a `0ms` timer turn (after `onTick` saves `samples[i]`, before tick `i + 1`), locking a write-once immutable `5000ms` `sharedCleanupDeadlineAt` and aborting `runStageBPhase1SequentialR2`'s `AbortController` via `runDiagnosticPartAPhase1R2`.
- Defense-in-depth: `launchContainedQuery` immediately rejects any post-stop launch RPC (`rejectedPostStopLaunches++`, zero new child launches on the wire).
- `classifyPartADiagnosticSessionR2` rejects `INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES` whenever any sample has `acPower !== true`, classifying `Offline` and `Unknown` sessions as `HOST_POWER_OVERLAP_OR_WATCHDOG_STOP` with explicit `diagnosticPowerGateViolation`.

### Fix 2 — Diagnostic Stop After Capture-Budget Failure (`[P2]`)
- `_diagAccountBytes` latches `DIAGNOSTIC_WIRE_LOG_BUDGET_EXCEEDED` into `_diagLatchStop(...)` when the unchanged `1 MiB` wire-log cap (or isolated synthetic test cap) is exceeded.
- Cleanup verification and broker shutdown RPCs are **never** cancelled; the active sample finishes bounded owned cleanup (`unresolvedContainers === 0`, `cleanupProof.cleanupComplete === true`, `brokerShutdown.exitCode === 0`), subsequent ticks are cancelled before launching sample `i + 1`, all 4 exclusive `wx` partial-evidence artifacts are persisted, and classification is strictly `INVALID_OR_INCOMPLETE_DIAGNOSTIC`.

---

## 2. Additive v3 Source Closure (Exact SHA-256)

| File | SHA-256 |
|---|---|
| [timing-r2-diag-part-a-observer.mjs](../calibration/region-lab/lib/timing-r2-diag-part-a-observer.mjs) | `adcce786c208f11d0a18d8b0d2375eaf04e8fa2578649f34b6c5295695a08ed3` |
| [timing-feasibility-r2-stage-b-v7-diag-part-a.mjs](../calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a.mjs) | `36cfbe0e675d559aadc7b734dcc7394c22f431b988e480116c8e8df932e70611` |
| [timing-r2-diag-part-a.test.mjs](../calibration/region-lab/test/timing-r2-diag-part-a.test.mjs) | `416555782567e75f93e4ba19c28926dfa2271807aeaa3ebda5b921b294919e5d` |
| **Complete 36-File Closure Inventory** (`33` V7 + `3` additive; `31` local ESM modules, `0` missing) | `7032d91ea5a02c4142cac2e66a981aede0fda4776ad6e617cfb95850c8df5234` |

---

## 3. Verification, Regression & Mutation Evidence

Executed via [run-diag-part-a-v3-checks.mjs](audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-v3-20261202/run-diag-part-a-v3-checks.mjs) -> exclusive [diag-part-a-v3-verification.json](audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-v3-20261202/diag-part-a-v3-verification.json) (`a7a345ad...`):
- **Syntax Checks:** `3/3` PASS.
- **Part A Test Suite (`9/9` PASS, disposable immutable in-memory receipts only):**
  - `DA-1`..`DA-4`, `DA-6`, `DA-7` unchanged and PASS.
  - `DA-5` (owner-approved update per `AGENTS.md` after proving unmodified `DA-5` failed solely on obsolete `completedCount === 5`): asserts bounded stop after sample 0 (`completedCount === 1`, `totalLaunchRpcs === 1`, `sampleTelemetry[0].initialVerify.rawReplyBeforeNormalization === null`, `unresolvedContainers === 0`, `cleanupProof.cleanupComplete === true`, `brokerShutdown.exitCode === 0`, `INVALID_OR_INCOMPLETE_DIAGNOSTIC`).
  - `DA-8` (new): strict AC Online enforcement through actual `executeDiagnosticPartACliR2` path — `Online` 30-sample positive control, `Offline` at sample 0 (`1` launch), `Unknown`-from-first (`1` launch, `acPower: null`), `Online`-to-`Unknown` at sample 2 (`3` launches, zero sample 3 launch), and direct 30-sample all-`Unknown` classifier guard.
  - `DA-9` (new): otherwise-clean budget-only regression (zero H1/timeout failure) through actual `executeDiagnosticPartACliR2` (`completedCount === 1`, `totalLaunchRpcs === 1`, `4` exclusive partial-evidence files written, `unresolvedContainers === 0`, `brokerShutdown.exitCode === 0`, `INVALID_OR_INCOMPLETE_DIAGNOSTIC`) plus direct observer `launchContainedQuery` fence without external `abortSignal` (`totalLaunchRpcs === 1`, `rejectedPostStopLaunches === 1`).
- **Assertion Mutations (`16/16` caught via `AssertionError`, `exitStatus=1`, `timedOut=false`):**
  - `11/11` runtime mutations (`DPM1`–`DPM8` + new `DPM9_ALLOW_UNKNOWN_POWER_INCONCLUSIVE`, `DPM10_SKIP_POWER_STOP_GATE`, `DPM11_SKIP_BUDGET_STOP_GATE`) + `5/5` finalized v3 packet mutations (`PM1`–`PM5`).
- **Live Deferred CLI Check:** Exits `2` with `{"allowed":false,"error":"TIMING_R2_DIAG_PART_A_RECEIPT_MISSING","r2LedgerExists":false}` and empty stderr.
- **Full Preservation Verified:** `33/33` V7 pins, `36/36` v3 closure pins, v1 & v2 packets/guides/audits, archived v2 baseline, `2/2` frozen V7 binaries, `13/13` saved V7 files, activated V7 receipt (`eecf342e...`), absent diagnostic receipt & run dir, absent R2 ledger, frozen Broker V1/V2, `13/13` `screen1` manifest files, and `44/44` frozen V4 pins intact. Existing `58/60` live-tree R2 test state remains visible and unaltered.
