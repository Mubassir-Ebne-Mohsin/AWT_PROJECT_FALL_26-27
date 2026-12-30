# Independent Review: V4 Timing Harness Integration Checkpoint

- **Date:** 2026-12-01
- **Reviewer:** Antigravity (independent review per `docs/ANTIGRAVITY-V4-INTEGRATION-REVIEW-ASSIGNMENT-2026-12-01.md`)
- **Repository HEAD reviewed:** `f22701d` (uncommitted V4 candidate files preserved read-only)
- **Decision:** **CHANGES REQUIRED** before final source freeze, final registration package, or requesting owner authorization for the physical timing preflight / 9-cell screen.
- **Next owner:** Codex (scoped corrective implementation + regression tests on the V4 integration candidate; canonical implementation files were left strictly untouched by this review).
- **Execution boundary honored:** Zero native broker/worker workloads executed; zero physical preflight or 9-cell timing screen executed; zero canonical implementation, test, broker, receipt, protocol, calibration, or Codex audit files modified; Stage 8 remains **incomplete**.

---

## 1. Independent Verification Baseline & Evidence

All cryptographic hashes, replay checks, and zero-process synthetic reproductions were executed independently by:

- **Repro script:** `docs/audit/antigravity-v4-integration-independent-review-20261201/reproduce-v4-integration-review.mjs` (`SHA-256: 5adb6644d02bdcff5eb847eacde5734681c24d530223d69e5a0d6d19a317accf`)
- **Evidence JSON:** `docs/audit/antigravity-v4-integration-independent-review-20261201/review-evidence.json` (`SHA-256: b0ce0d816f335e05b1dd63f87598952e4c62a66bebf308135dfeea443a4e1e08`)

### Verified Hashes & Preservation

- `docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/verification-final.json`: `f5ad15178480d0a39224740db38159f622616c0bcb5d36c827a4615010e92183` (matches)
- **All 6 V4 candidate/audit files verified against `verification-final.json`:**
  - `calibration/region-lab/lib/timing-r1-integration-v4.mjs`: `51c6de6866e5a59f47087fe9b7245012e6594f814837ad70911d494fc3a68c74`
  - `calibration/region-lab/lib/timing-r1-harness-v4.mjs`: `ee351abf47691fb9ac0d23f31030efdf5866abe4baa8d09fa1971c38cc7663f2`
  - `calibration/region-lab/lib/timing-r1-resource-worker-v4.mjs`: `00632dbeaf71211d86f18a38ac4013a0c834f91f62c879ef72c286757a060eae`
  - `calibration/region-lab/timing-feasibility-v4.mjs`: `809095c9a7fe58b38334953d347bec898a6dac675c40e4e7e94a90a26b3ce778`
  - `calibration/region-lab/test/timing-r1-integration-v4.test.mjs`: `d3f0d8e1a517ce6d92002173f2509d44ef0e9b86dad4841fd2a7c4fbcdece685`
  - `docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/run-checks.cjs`: `ccaf7c31aa4b3f23025b0b0a9d686b76af3679081bf8abb589d383e3a225c324`
- **Key frozen V4 / broker / protocol artifacts verified unchanged:**
  - `calibration/region-lab/timing-feasibility-r1-win32-containment-v4.proposed.json`: `4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3`
  - `calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json`: `c5a8cb1605a04fa6f682b17c99e9d21f32b66776caeb29ae6111f7cebaf24777`
  - `calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs`: `145b476fb0c23937d1e40a15ccd79b8eff34e4276781bdfb5c327f6b4b30e7e8`
  - `calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe`: `3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f`
  - `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/broker-v2-build-provenance.json`: `ae5ab963ab49461b35532913b132df9cf7899208ed1a7fde44e242b38b0f91c0`
  - `calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs`: `324ac41dc1625bc7546b327e0e64213020b6b521fbe684ec3353acc7a5fbe233`
- **Additional baseline preservation:** 10 frozen diagnostic sources verified, 22 saved PG artifacts verified, and `calibration/region-lab/approval.timing-feasibility-r1.json` remains deferred (`measurementExecution: "deferred_pending_separate_authorization"`, `attemptsAuthorized: 0`, `attemptConsumed: false`).
- **Independent synthetic test replay:** `node --test calibration/region-lab/test/timing-r1-integration-v4.test.mjs` -> **14/14 PASS, 0 fail** (exit `0`).

---

## 2. Findings (Ordered by Severity)

### Blocking P1 Findings (Reproduced Deterministically, Zero OS Processes)

#### Finding 1 [P1 — Blocking, Reproduced]: `collectTimingCellV4` and `physicalPreflightV4` close wrappers skip worker/sampler `close()` and `worker.terminate()` when `session.beginCleanup()` rejects
- **Files / lines:**
  - `calibration/region-lab/lib/timing-r1-harness-v4.mjs:36-38` (`physicalPreflightV4`)
  - `calibration/region-lab/lib/timing-r1-harness-v4.mjs:70-75` (`collectTimingCellV4`)
  - `calibration/region-lab/lib/timing-r1-integration-v4.mjs:46-50` (`TimingBrokerSessionV4.beginCleanup`)
  - `calibration/region-lab/lib/timing-r1-collector-v3.mjs:455-460` (`collectTimingCellV3` calls `resource.close`, `echo.close`, `parentSampler.close` inside `try/catch`)
- **Trigger:** The broker dies or refuses `setCleanupCutoff` (`{ ok: false, reason: 'CLEANUP_ALREADY_EXPIRED' }` or `BROKER_NOT_RUNNING`) before/at cell cleanup. In `collectTimingCellV4`, each endpoint's `.close` is wrapped as:
  ```js
  endpoint.close = async (opts) => {
    await session.beginCleanup(opts.cleanupDeadlineEpochMs);
    return original.call(endpoint, opts);
  };
  ```
  Because `beginCleanup` throws `TIMING_R1_BROKER_CUTOFF_REFUSED` before `original.call(endpoint, opts)` is called, `collectTimingCellV3:458-459` catches the error without ever invoking `original` (`resource.close`, `echo.close`, or `parentSampler.close`) and therefore never calls `worker.terminate()` or stops active worker/sampler loops.
- **Consequence:** Under a crashed/refusing broker, **both Node worker threads and the parent sampler are orphaned without `close()` or `terminate()`**, breaking the bounded-cleanup and no-orphan invariant.
- **Reproduced evidence (`repro1_workerCloseBypassOnBeginCleanupFailure`):**
  - `resourceCloseCalls: 0`, `echoCloseCalls: 0`, `parentCloseCalls: 0`
  - `resourceExited: false`, `echoExited: false`
  - `resourceFailure: "TIMING_R1_BROKER_CUTOFF_REFUSED"`, `echoFailure: "TIMING_R1_BROKER_CUTOFF_REFUSED"`, `parentFailure: "TIMING_R1_BROKER_CUTOFF_REFUSED"`
  - `brokerCleanupComplete: false`
- **Minimal correction:** In the `collectTimingCellV4` close wrapper, catch/suppress the `beginCleanup` rejection before invoking `original.call(endpoint, opts)` (e.g., `await session.beginCleanup(opts.cleanupDeadlineEpochMs).catch(() => {}); return original.call(endpoint, opts);`) — `beginCleanup` already records `this.lockError` and pushes to `this.faults`, so `session.close()` still fails closed and invalidates the cell while guaranteeing workers and parent sampler still execute `close()` / `terminate()`. Apply the same non-short-circuiting guard before `sampler.close(...)` in `physicalPreflightV4:36-38`.

#### Finding 2 [P1 — Blocking, Reproduced]: `TimingBrokerSessionV4.attachWorkerPort` permanently deadlocks `inFlight = true` after any failed or rolled-back resource launch
- **Files / lines:**
  - `calibration/region-lab/lib/timing-r1-integration-v4.mjs:81-91, 103-108`
- **Trigger:** On `broker-launch`, line 84 sets `inFlight = true` before `await this.backend.launchContained(...)`. If `launchContained` throws (e.g., transient `ASSIGN_TO_JOB_FAILED_ROLLED_BACK` with verified rollback `rolledBack: true, verified: true, remainingPids: []`), line 91 (`owned.set(...)`) never executes. `inFlight` is **only** cleared inside the `broker-verify` handler (line 104).
- **Consequence:** Even when rollback succeeds cleanly with zero unresolved containers and zero unresolved rollbacks, the worker port is permanently locked (`inFlight === true`) for the remainder of the cell: every subsequent `broker-launch` fails immediately with `TIMING_R1_RESOURCE_LAUNCH_CLOSED_OR_BUSY`.
- **Reproduced evidence (`repro2_inFlightPermanentDeadlockAfterRolledBackLaunch`):**
  - `firstLaunchError: "ASSIGN_TO_JOB_FAILED_ROLLED_BACK"`
  - `secondLaunchError: "TIMING_R1_RESOURCE_LAUNCH_CLOSED_OR_BUSY"`
  - `brokerLaunchAttempts: 1`, `coordinatorUnresolved: 0`, `backendUnresolvedRollbacks: 0`
- **Minimal correction:** On `broker-launch` failure, clear `inFlight = false` if and only if no unresolved container or unresolved rollback was created (`!owned.has(message.scopeId) && !this.coordinator.containers.has(internalScope) && this.backend.unresolvedRollbacks.length === unresolvedBefore`). Keep `inFlight = true` only if rollback failed/left an unresolved container.

#### Finding 3 [P1 — Blocking, Reproduced]: Strict cross-origin `requestDeadlineEpochMs` check rejects normal `GuardedHostSamplerV3` per-query verification under positive worker-vs-parent `timeOrigin` skew
- **Files / lines:**
  - `calibration/region-lab/lib/timing-r1-integration-v4.mjs:96-99, 148-157`
  - `calibration/region-lab/lib/timing-r1-native-v3.mjs:748-786` (`GuardedHostSamplerV3.cleanupScope` computes `deadlineAt = now() + 5000`)
- **Trigger:** On a normal per-query cleanup inside the resource worker thread, `GuardedHostSamplerV3` passes `deadlineAt = workerNow + 5000`. `ResourceBrokerProxyV4.verifyContainerExited` converts this to `requestDeadlineEpochMs = workerTimeOrigin + deadlineAt`. In Node `worker_threads`, a worker's `performance.timeOrigin + performance.now()` can legitimately sit slightly ahead of the parent's `performance.timeOrigin + performance.now()` by 1–5+ ms (different thread-creation epoch / wall-clock sampling). Parent line 97 rejects any `requested > this.timeOrigin + this.now() + 5000` with `TIMING_R1_RESOURCE_REQUEST_DEADLINE`.
- **Consequence:** Even with `+2 ms` worker `timeOrigin` skew and zero timeout/delay, normal per-query `verifyContainerExited` is rejected with `TIMING_R1_RESOURCE_REQUEST_DEADLINE`, marking the valid sample invalid (`CLEANUP_INCOMPLETE`) **and leaving the container unresolved in `coordinator.containers`** (`coordinatorUnresolvedAfterFailedVerify: 1`).
- **Reproduced evidence (`repro3_crossOriginResourceRequestDeadlineRejection`):**
  - `workerOriginOffsetMs: 2`
  - `sampleValid: false`, `sampleCleanupComplete: false`
  - `sampleReasons: ["TIMING_R1_RESOURCE_REQUEST_DEADLINE", "CLEANUP_INCOMPLETE"]`
  - `coordinatorUnresolvedAfterFailedVerify: 1`
- **Minimal correction:** For finite per-query `requestDeadlineEpochMs` (when `!this.cutoffLocked`), conservatively clamp to parent monotonic bounds (`const capped = Math.min(requested, this.timeOrigin + this.now() + 5000)`) — matching the existing `resolveWorkerCleanupDeadline` pattern in `timing-r1-workers-v3.mjs:32` — while still rejecting non-finite / invalid values and still enforcing the exact immutable `this.cutoffEpoch` once cell cleanup begins (or pass relative `remainingBudgetMs` clamped to `[0, 5000]` instead of cross-origin epoch timestamps).

#### Finding 4 [P1 — Blocking, Reproduced]: Verified rollback after `onPreResume` registration (e.g., failed `broker.resume()` or post-registration cutoff expiry) leaves a ghost entry in `coordinator.containers`
- **Files / lines:**
  - `calibration/region-lab/lib/timing-r1-integration-v4.mjs:86-89` (`attachWorkerPort` `onRollback`)
  - `calibration/region-lab/lib/timing-r1-native-v3.mjs:500-516` (`createParentSampler` `onRollback` via `GuardedHostSamplerV3` / `ContainerCoordinatorV3`)
  - `calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs:690-738` (`rollbackJobStrict`)
- **Trigger:** `broker.launch` succeeds (`state: 'suspended'`); `onPreResume` registers the container in `coordinator.containers`; `broker.resume` then fails (e.g., `{ ok: false, reason: 'RESUME_REJECTED' }` or cutoff expiry before resume). `rollbackJobStrict` terminates the suspended job and obtains a verified empty proof (`rolledBack: true, verified: true, remainingPids: []`), closing the job inside broker `ActiveJobs`, and invokes `onRollback(info)`.
- **Consequence:** Neither `TimingBrokerSessionV4` nor `ContainerCoordinatorV3` unregisters the container from `coordinator.containers` on verified rollback (they only call `recordQuarantine(info)`). Because the broker already closed the job, the ghost entry remains permanently in `coordinator.containers` (a subsequent `verify` against the broker returns `UNKNOWN_OR_CLOSED_JOB`), causing `session.close()` to report `cleanupComplete: false, unresolvedContainers: 1` even though rollback was verified clean.
- **Reproduced evidence (`repro4_ghostCoordinatorEntryOnResumeRollback`):**
  - `launchError: "RESUME_REJECTED"`
  - `quarantineRolledBack: true`, `backendUnresolvedRollbacks: 0`
  - `unresolvedAfterVerifiedRollback: 1`
  - `sessionCloseCleanupComplete: false`, `sessionCloseUnresolvedContainers: 1`
- **Minimal correction:** In `TimingBrokerSessionV4` (for both resource-worker and parent-sampler `onRollback` paths), when `info?.rolledBack === true && info?.verified === true && isVerifiedExitProof(info?.proof)`, unregister the verified rolled-back container via `this.coordinator.unregisterVerified(internalScope, info.proof)` (while strictly keeping the entry in `coordinator.containers` whenever `rolledBack !== true` or proof is missing/invalid so unverified rollbacks continue to fail closed).

---

### P2 Findings (Reproduced & Source/Evidence)

#### Finding 5 [P2 — Reproduced]: Truncated `outputBudgetExceeded: true` child output (`<= 1024 B` after broker capping) is accepted as a valid sample
- **Files / lines:**
  - `calibration/region-lab/lib/timing-r1-integration-v4.mjs:145` (`ResourceBrokerProxyV4.launchContained`)
  - `calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs:740-750`
  - `calibration/region-lab/lib/timing-r1-native-v3.mjs:819-825` (`GuardedHostSamplerV3`)
- **Trigger:** The native broker enforces a 1024-byte combined stdout/stderr cap and returns truncated output (`<= 1024 B`) with `outputBudgetExceeded: true`. `ResourceBrokerProxyV4` and `Win32BrokerBackendV2` emit only the already-truncated `stdout`/`stderr` buffers via `onChunk` (`<= 1024 B`). `GuardedHostSamplerV3` only sets `outputExceeded = true` when `bytes > 1024` and never checks `result.outputBudgetExceeded`.
- **Consequence:** A power query whose stdout begins with `"Online\n"` (7 B) and emits `> 1017 B` of stderr is truncated at 1024 B by the broker (`outputBudgetExceeded: true`), yet `GuardedHostSamplerV3` marks the sample `valid: true, acPower: true, reasons: []`.
- **Reproduced evidence (`repro5_truncatedOutputBudgetExceededAccepted`):**
  - `sampleValid: true`, `sampleAcPower: true`, `sampleReasons: []`
  - `brokerReportedOutputBudgetExceeded: true`, `brokerReportedOutputBytes: 1024`
- **Minimal correction:** Propagate `outputBudgetExceeded: true` from `broker-launch` / `Win32BrokerBackendV2` so `GuardedHostSamplerV3` triggers `QUERY_OUTPUT_BUDGET` (e.g., feed an overflow byte to `onChunk` or mark completion failed when `value.outputBudgetExceeded === true`), and add a regression test for both parent and worker samplers.

#### Finding 6 [P2 — Source/Evidence]: Static source allowlist omits broker V2 test suites & `mutant-loader.mjs`, and submitted Fault #2 tripped via `TypeError` rather than cross-container ownership leak
- **Files / lines:**
  - `calibration/region-lab/lib/timing-r1-harness-v4.mjs:12-25` (`TIMING_SOURCE_ALLOWLIST_V4`)
  - `docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/verification-final.json:56-63`
  - `docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/run-checks.cjs`
- **Details (source/evidence inspection, recorded in `evidenceAndAllowlistChecks`):**
  1. `TIMING_SOURCE_ALLOWLIST_V4` (29 files) pins all runtime transitive imports, frozen broker source/binary/provenance, and V4 proposal/receipt, **but omits** `calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs`, `calibration/region-lab/test/timing-r1-win32-broker-v2-native.test.mjs`, `calibration/region-lab/test/timing-r1-win32-positive-budget.test.mjs`, and `docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/mutant-loader.mjs`.
  2. Submitted Fault #2 (`resource ownership check removed`) failed with `TypeError: Cannot read properties of undefined (reading 'containerId')` because `owned.get('parent-q1')` returned `undefined` after removing the `if (!entry) throw` check, rather than verifying that a spoofed `broker-verify` targeting a live parent-owned `scopeId` is blocked without touching the parent container's job.
  3. `verification-final.json` reused tests/faults from `verification-v2.json` via `--lint-and-preservation-only` (honestly disclosed in the handoff, but after the P1/P2 fixes a single fresh full verification run should regenerate all test/fault/lint/preservation outputs together).
- **Minimal correction:** Add the 3 broker V2 test suites to `TIMING_SOURCE_ALLOWLIST_V4` (or keep runtime pins explicit and record test suite pins in registration readiness), strengthen Fault #2 so the mutant actually resolves a live parent container from `coordinator.containers` and verify the test catches the unauthorized cross-scope verify, and run a clean single-pass full verification after fixes.

---

### P3 Optional / Source-Only Observations (Non-Blocking)

#### Finding 7 [P3 — Source-Only]: Minor lifecycle, port-cleanup, and schema hygiene items
1. **`runTimingCampaignV4` leak on `createParentSampler` throw (`timing-r1-harness-v4.mjs:96-100`):** If `createParentSampler` throws after `createCellWorkers` already started `session`, there is no `try/catch` to close `session`. Also `generation: 'parent-' + runId` drops the V3 `-${cell.position}` suffix.
2. **`coordinator.closePorts()` bypassed by `attachPort` override (`timing-r1-integration-v4.mjs:31, 73`):** Overriding `coordinator.attachPort` pushes ports only to `session.ports` and not `coordinator.ports`, making `coordinator.closePorts()` in `collectTimingCellV3:495` and `physicalPreflightV4:41` a no-op until `session.close():63`.
3. **Oversized or non-serializable worker port message handling (`timing-r1-integration-v4.mjs:75`):** `size(message)` calls `JSON.stringify` without `try/catch`, and messages `> 8192 B` return silently without replying (forcing the worker RPC to hang for 5000 ms instead of failing fast).
4. **Guide/schema minor clarity (`docs/REGION-LAB-TIMING-R1-V4-INTEGRATION.md:10`):** Guide writes `integrationVersion4` where actual emitted field is `integrationVersion: 4`; `registration.json` and `report.json` keep V3 `kind` strings alongside `integrationVersion: 4`.

---

## 3. Direct Answers to Required Review Questions

- **Q1. Authorization, receipt & synthetic-factory boundaries:** **PASS.** `timing-feasibility-v4.mjs` and `timing-r1-harness-v4.mjs` fail closed on the deferred receipt (`attemptsAuthorized: 0, attemptConsumed: false`) before any broker spawn, factory invocation, or attempt consumption, and do not write misleading registration artifacts. Physical mode rejects `brokerFactory` (`PHYSICAL_BROKER_FACTORY_FORBIDDEN`); synthetic mode requires `brokerFactory` (`SYNTHETIC_BROKER_FACTORY_REQUIRED`).
- **Q2. Single-broker ownership, parent registration & worker isolation:** **FAIL (Findings 2, 4, 5).** Core single-broker topology, parent-side fixed `POWER_COMMAND` validation, `MessageChannel` wiring, and `onPreResume` ordering on the happy path are sound. However, `inFlight` permanently deadlocks after a clean rolled-back launch (Finding 2), verified rollback after `onPreResume` leaves a ghost `coordinator.containers` entry (Finding 4), and broker-truncated `outputBudgetExceeded: true` output is accepted as valid (Finding 5).
- **Q3. Per-query vs. whole-cell cleanup deadlines:** **FAIL (Findings 1, 3).** Separating per-query `deadlineAt` from immutable cell `cutoffEpoch` works on the happy path, and cutoff immutability / unresolved rollback fail-closed checks are sound. However, `beginCleanup()` failure skips `worker.close()`/`terminate()` entirely (Finding 1), and positive worker-vs-parent `timeOrigin` skew causes normal per-query verification to fail and leak an unresolved container (Finding 3).
- **Q4. Broker exit accounting & validation fail-closed behavior:** **PASS (conditional on Finding 1 & 4 fixes).** `session.close()` shares the 5000 ms cell cleanup budget, checks `inBudgetVerified`, `allVerifiedEmpty`, `unresolvedCount`, `unresolvedRollbacks`, and `faults`, and `includeBrokerCleanupV4` properly invalidates cell validity even when `coordinator.containers` is empty.
- **Q5. Preservation, allowlist & evidence completeness:** **PARTIAL (Finding 6).** All 6 candidate hashes, `verification-final.json`, 6 key frozen broker/V4 artifacts, 10 diagnostic sources, 22 PG artifacts, and deferred timing receipt are verified intact. `TIMING_SOURCE_ALLOWLIST_V4` covers all runtime transitive imports and frozen broker artifacts, but omits the 3 broker V2 test suites and `mutant-loader.mjs`, Fault #2 tripped via `TypeError`, and `verification-final.json` reused prior test/fault results from `verification-v2.json`.
- **Q6. Readiness for final source freeze & physical screen authorization:** **NO — BLOCKED by Findings 1–4 (and Finding 5 recommended in the same corrective pass).** Do not freeze V4 candidate hashes, finalize the measurement registration packet, or request owner authorization for physical preflight/9-cell timing execution until Codex fixes Findings 1–5, adds targeted regressions + strengthened Fault #2, and re-runs a single clean verification pass for follow-up review.

---

## 4. Recommended Targeted Regressions for Codex's Corrective Pass

1. **Close wrapper resilience:** Broker refuses `setCleanupCutoff` (`CLEANUP_ALREADY_EXPIRED` / `BROKER_NOT_RUNNING`) during `collectTimingCellV4` and `physicalPreflightV4` -> verify `resource.close`, `echo.close`, and `parentSampler.close` ALL still execute (and worker threads exit), while cell validity still fails closed (`brokerCleanupComplete: false`).
2. **Post-rollback `inFlight` recovery:** First worker `broker-launch` fails with verified rollback (`rolledBack: true, verified: true`) -> verify second worker `broker-launch` succeeds cleanly (while an *unverified* rollback still keeps launches fail-closed).
3. **Positive worker `timeOrigin` skew:** `ResourceBrokerProxyV4` with `workerTimeOrigin = parentTimeOrigin + 5` performs normal per-query `verifyContainerExited` -> verify sample succeeds cleanly with `coordinator.unresolvedCount() === 0`, while cell-cleanup cutoff immutability and expired-cutoff rejection remain strict.
4. **Verified post-`onPreResume` rollback unregister:** `broker.launch` returns `suspended`, `onPreResume` registers container, `broker.resume` fails, `rollbackJobStrict` returns `rolledBack: true, verified: true, proof` -> verify `coordinator.unresolvedCount() === 0` and `session.close().cleanupComplete === true`; repeat with `rolledBack: false` and verify `coordinator.unresolvedCount() === 1` and `session.close().cleanupComplete === false`.
5. **Truncated `outputBudgetExceeded: true` rejection:** Child returns `"Online\n"` (`7 B`) + `1017 B` stderr with `outputBudgetExceeded: true` -> verify `GuardedHostSamplerV3` marks sample invalid with `QUERY_OUTPUT_BUDGET` on both worker and parent paths.
6. **Real cross-container Fault #2 mutation:** Mutate `broker-verify` to fall back to `coordinator.containers` when `!owned.has(scopeId)` and verify the ownership test catches unauthorized verification of a live parent-owned container (not `TypeError`).

---

## 5. Honest Scope Limits

- No native OS processes, frozen `timing-r1-win32-job-broker-v2.exe` runs, physical host preflight, or 9-cell timing screen were executed in this review.
- Synthetic verification does **not** prove physical timing feasibility (`<= 5 ms` p99 / `<= 50 ms` max) or host power-query latency behavior; those require a separately approved physical run after the corrective pass is verified and frozen.
- Stage 8 remains **incomplete**.
