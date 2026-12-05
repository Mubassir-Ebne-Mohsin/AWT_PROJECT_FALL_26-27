# Narrow Independent Re-Review: Corrected V4 Timing Harness Checkpoint

- **Date:** 2026-12-01
- **Reviewer:** Antigravity (narrow independent re-review per `docs/ANTIGRAVITY-V4-CORRECTION-REREVIEW-ASSIGNMENT.md`)
- **Reviewed checkpoint:** `docs/REGION-LAB-V4-INTEGRATION-CORRECTION-HANDOFF.md` (`READY_FOR_NARROW_INDEPENDENT_REREVIEW`)
- **Repository HEAD reviewed:** `f22701d` (uncommitted corrected V4 candidate preserved read-only)
- **Narrow Verdict:** **CHANGES REQUIRED (1 narrow P1 blocking defect reproduced on both worker and parent paths; prior Findings 1, 2, 3, 5, and 6 verified fixed)** before final source freeze, final registration package, or requesting owner authorization for physical preflight / 9-cell timing screen.
- **Next owner:** Codex (narrow surgical fix to `timing-r1-integration-v4.mjs` + 1 focused regression + 1 strengthened mutation check; canonical implementation files remain strictly untouched by this review).
- **Execution boundary honored:** Zero native broker/worker workloads executed; zero physical preflight or 9-cell timing screen executed; zero canonical implementation, test, broker, receipt, protocol, calibration, or Codex audit files modified; Stage 8 remains **incomplete**.

---

## 1. Independent Verification Baseline & Evidence

All cryptographic hash checks, baseline diff/preservation checks, `102/102` synthetic replay, prior-finding re-checks, and new zero-process synthetic reproductions were executed by:

- **Repro script:** `docs/audit/antigravity-v4-correction-rereview-20261201/reproduce-v4-correction-rereview.mjs` (`SHA-256: d4abaeb31ea7c444c2ff4e6e684eef3e520c68674174f1249b026b44de490008`)
- **Evidence JSON:** `docs/audit/antigravity-v4-correction-rereview-20261201/rereview-evidence.json` (`SHA-256: 3257587c0ecc8a60b81ea9f6af5732341ec7fae677c2af6ca01beb6fbb2721a8`)

### Verified Hashes, Baselines, and Replay
- `docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/verification-v3.json`: `ca8b6fd29265f7037a18c754879cc14c6fb3f43ccfe65302a554a49151101cd8` (matches `ready.json`)
- **All 36 `sourceInventory` pins** in `ready.json` match disk byte-for-byte AND match live `timingSourcesV4()` output:
  - `calibration/region-lab/lib/timing-r1-integration-v4.mjs`: `f74fe593d6e25dbe1f21455384801d3f492c5f03c1f2aef1019694be86b5edeb` (changed from archived baseline `51c6de68...`)
  - `calibration/region-lab/lib/timing-r1-harness-v4.mjs`: `47d128b07cde0f64059ac991e23e7172bcbb424bd80927858820d8a928b38f1e` (changed from archived baseline `ee351abf...`)
  - `calibration/region-lab/test/timing-r1-integration-v4-correction.test.mjs`: `525e43548122e813160e95f9cab22d0d758313346962d398c4b69997fd001b1d` (NEW)
  - Unchanged V4 files match archived baseline copies byte-for-byte: `timing-r1-resource-worker-v4.mjs` (`00632dbe...`), `timing-feasibility-v4.mjs` (`809095c9...`), `timing-r1-integration-v4.test.mjs` (`d3f0d8e1...`), and original `run-checks.cjs` (`ccaf7c31...`).
- **All 6 immutable archived baseline snapshots** under `docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/baseline/` match `baseline.json` byte-for-byte.
- **All 64 frozen/prior preservation hashes** in `baseline.json` match disk byte-for-byte (including frozen broker binary `3981d195...`, C# source `145b476f...`, adapter-v2 `324ac41d...`, V4 proposal `4f616fd8...`, V4 receipt `c5a8cb16...`, build provenance `ae5ab963...`, V3 modules, existing tests, 10 diagnostic sources, 22 saved PG artifacts, and deferred timing receipt `c43189f5...` with `attemptsAuthorized: 0, attemptConsumed: false`).
- **Prior Antigravity review outputs unchanged:** `docs/ANTIGRAVITY-V4-INTEGRATION-INDEPENDENT-REVIEW.md` (`d337a065...`) and `review-evidence.json` (`b0ce0d81...`).
- **Independent synthetic test replay (zero native workloads):** all 6 synthetic suites (`core`, `host-sampler`, `harness-v3`, `win32-broker-v2`, `integration-v4`, `integration-v4-correction`) -> **102/102 PASS, 0 fail** (exit `0`).

---

## 2. Status of Prior Findings (1–6)

| Prior Finding | Status | Verification Summary |
|---|---|---|
| **Finding 1** (Lock refusal bypasses worker/sampler close) | **FIXED** | `closeAfterBrokerLockV4` (`timing-r1-harness-v4.mjs:35-38`) catches `beginCleanup` errors, records them in `session.faults`, and still invokes `endpoint.close(opts)` across `collectTimingCellV4`, `physicalPreflightV4` `finally`, and collector-exception cleanup (`timing-r1-harness-v4.mjs:48,83,95`). Independently reproduced: `closedEndpoints = ['echo', 'parent', 'resource']`, `rawCleanupComplete = false`, `brokerCleanupComplete = false`. |
| **Finding 2** (`inFlight` deadlock after clean rollback) | **FIXED** | `timing-r1-integration-v4.mjs:104,134` resets `inFlight = false` only when `launchReserved` and no owned entry, coordinator entry, or new `unresolvedRollbacks` remain; unverified rollbacks keep `inFlight = true` and `cleanupComplete = false`. Independently verified. |
| **Finding 3** (Absolute per-query deadlines & injected offset) | **FIXED** | `boundedResourceDeadlineV4` (`timing-r1-integration-v4.mjs:11-17`) rejects non-finite and expired (`<= at`) requests, preserves delayed smaller absolute timestamps without refreshing duration, conservatively caps at `Math.min(requested, cutoffEpoch, at + 5000)` so immutable cell cutoff always wins, and handoff honestly frames the injected `+2 ms` test as robustness coverage rather than observed Node clock skew. (See minor P3 note below for proxy-side `NaN` filtering.) |
| **Finding 4** (Verified rollback ghost removal) | **PARTIAL — NEW P1 DEFECT** | Own-scope resume rollback now unregisters cleanly on both worker and parent paths, and negative rollback proof retains coordinator ownership. **However, the new `onRollback` wrapper (`timing-r1-integration-v4.mjs:35-40`) fails to verify that the coordinator entry being removed actually matches `info.containerId` / `info.pid`, enabling a duplicate-scope rollback to silently delete a still-live foreign container from `coordinator.containers` (Finding R1 below).** |
| **Finding 5** (`outputBudgetExceeded` truncation accepted) | **FIXED** | `timing-r1-integration-v4.mjs:41,119,173` converts `outputBudgetExceeded: true` into `TIMING_R1_QUERY_OUTPUT_BUDGET` on both parent and worker completion paths. Independently verified: both worker and parent samples return `valid: false` with `TIMING_R1_QUERY_OUTPUT_BUDGET` and `unresolved: 0`. |
| **Finding 6** (Foreign ownership fault, source pins, fresh run) | **FIXED** | `timing-r1-integration-v4-correction.test.mjs:100-110` exercises a valid live common binding paired with a live foreign parent `containerId`, and Fault #6 in `verification-v3.json:53-59` fails via `AssertionError: Missing expected rejection.` (not `TypeError`). `TIMING_SOURCE_ALLOWLIST_V4` now pins all 36 files (including all 3 broker V2 test suites, correction tests, both `mutant-loader.mjs`, and both `run-checks.cjs`), and `verification-v3.json` is a single fresh complete run (`102/102`, 6 faults, 3 lint/syntax clean, 64 preservation hashes), retaining initial failures in `verification.json` / `verification-v2.json`. |

---

## 3. New Findings (Ordered by Severity)

### Blocking P1 Finding (Reproduced Deterministically on Both Worker & Parent Paths, Zero OS Processes)

#### Finding R1 [P1 — Blocking, Reproduced]: `onRollback` unregisters `coordinator.containers` by `scopeId` alone without verifying container identity (`containerId`/`pid`), allowing a duplicate-scope launch rollback to silently delete a still-live foreign container
- **Files / lines:**
  - `calibration/region-lab/lib/timing-r1-integration-v4.mjs:35-40` (unconditional `unregisterVerified(opts.scopeId, info.proof)` on `info?.scopeId === opts.scopeId`)
  - `calibration/region-lab/lib/timing-r1-integration-v4.mjs:108-115` (`attachWorkerPort` checks `!owned.has(message.scopeId)` but does not check `!this.coordinator.containers.has(message.scopeId)`)
  - `calibration/region-lab/lib/timing-r1-native-v3.mjs:202,217-220` (`registerContainer` rejects duplicate `scopeId` with `INVALID_OR_DUPLICATE_CONTAINER`; `unregisterVerified` deletes by `scopeId` alone)
- **Trigger:**
  1. **Worker -> Live Parent collision (`reproA_workerDuplicateScopeDeletesLiveParentContainer`):** Parent sampler launches live container `job-1` (`pid = 12001`) under `scopeId = 'parent-q1'` (`coordinator.containers` holds `'parent-q1' -> job-1`, still running). Resource worker sends `{ type: 'broker-launch', scopeId: 'parent-q1', spec }` (without knowing `job-1`'s `containerId` or `identityToken`). Because `'parent-q1'` is not in the worker's `owned` map, line 108 allows the launch; broker spawns suspended `job-2` (`pid = 12002`); `onPreResume` fails (`INVALID_OR_DUPLICATE_CONTAINER`); `rollbackJobStrict` terminates and verifies **`job-2`**, invoking `onRollback` with `info = { scopeId: 'parent-q1', containerId: 'job-2', pid: 12002, rolledBack: true, verified: true, proof: job2Proof }`. Line 36-37 checks only `info?.scopeId === opts.scopeId` and calls `this.coordinator.unregisterVerified('parent-q1', job2Proof)`.
  2. **Parent -> Live Parent collision (`reproB_parentDuplicateScopeDeletesLiveParentContainer`):** Same sequence when a second parent launch collides on live `'parent-q1'` (or if a launch hits `res.state !== 'suspended'` rollback before `onPreResume` on a live `scopeId`).
- **Consequence:**
  - The still-live container **`job-1` (`pid = 12001`) is silently erased from `coordinator.containers`** using the exit proof of a completely different job (`job-2`)!
  - `coordinator.unresolvedCount()` drops from `1` to **`0`** even though `job-1` was **never terminated or verified** (`job1TerminatedOrVerified: false`).
  - On the worker collision path, line 134 sees `!this.coordinator.containers.has('parent-q1')` and even resets `inFlight = false`, letting subsequent launches proceed.
  - `session.close()` returns **`cleanupComplete: true, unresolvedContainers: 0`** while `job-1` is still live and untracked (and `coordinator.terminateAndVerifyAll()` will never clean up `job-1`).
  - Directly violates the assignment invariant: *"verified rollback removes only proven owned coordinator entries"*.
- **Reproduced evidence (`rereview-evidence.json`):**
  - `reproA_workerDuplicateScopeDeletesLiveParentContainer`: `reproduced: true`, `liveParentContainerId: "job-1"`, `liveParentPid: 12001`, `workerLaunchError: "TIMING_R1_PARENT_REGISTRATION_REFUSED"`, `unresolvedBefore: 1`, `unresolvedAfterCollision: 0`, `parentEntryAfterCollision: null`, `job1TerminatedOrVerified: false`, `sessionCloseCleanupComplete: true`, `sessionCloseUnresolvedContainers: 0`, `brokerCalls: ["launch:parent-q1:job-1", "resume:job-1", "launch:parent-q1:job-2", "terminate:job-2", "verify:job-2", "launch:common-after:job-3", "resume:job-3", "verify:job-3"]`.
  - `reproB_parentDuplicateScopeDeletesLiveParentContainer`: `reproduced: true`, `unresolvedBefore: 1`, `unresolvedAfter: 0`, `job1TerminatedOrVerified: false`, `sessionCloseCleanupComplete: true`, `sessionCloseUnresolvedContainers: 0`.
- **Minimal correction (for Codex):**
  1. In `timing-r1-integration-v4.mjs:35-40`, verify that the coordinator entry currently stored under `opts.scopeId` actually matches the rolled-back container identity before unregistering (and/or track `registered` from `onPreResume`):
     ```js
     const existing=this.coordinator.containers.get(opts.scopeId);
     if(existing&&info?.scopeId===opts.scopeId&&typeof info?.containerId==='string'&&existing.containerId===info.containerId&&existing.pid===info.pid&&info?.rolledBack===true&&info?.verified===true&&isVerifiedExitProof(info.proof)){
      this.coordinator.unregisterVerified(opts.scopeId,info.proof);
     }
     ```
  2. In `timing-r1-integration-v4.mjs:108`, also reject worker launches whose `scopeId` already exists in `this.coordinator.containers` (`!owned.has(message.scopeId) && !this.coordinator.containers.has(message.scopeId)`) so a worker cannot even spawn a duplicate-scope broker job against a live parent container.
  3. Add a focused regression test covering BOTH worker-vs-parent and parent-vs-parent duplicate-scope collision (verifying `job-1` stays registered in `coordinator.containers` with `unresolvedCount() === 1`, `job-1` is untouched, and `session.close().cleanupComplete === false` until `job-1` itself is verified), plus an in-memory mutation removing the `existing.containerId === info.containerId` guard.

---

### P3 Optional / Minor Findings (Non-Blocking)

#### Finding R2 [P3 — Reproduced]: `ResourceBrokerProxyV4.terminateContainer` / `verifyContainerExited` silently drop non-finite `cleanupDeadlineEpochMs` / `deadlineAt` to `null`
- **File / lines:** `calibration/region-lab/lib/timing-r1-integration-v4.mjs:176-185`
- **Details:** Passing `{ cleanupDeadlineEpochMs: NaN }` or `{ deadlineAt: NaN }` is filtered out by `.filter(finite)`, turning `epoch` into `null` instead of failing closed (`reproC_proxyDropsNonFiniteDeadlineToNull`: `returnedVerified: true`). Normal callers (`GuardedHostSamplerV3`) pass finite numbers or omit the property (`null`), so this is non-blocking, but rejecting `cleanupDeadlineEpochMs !== null && !finite(cleanupDeadlineEpochMs)` (and same for `deadlineAt`) would make non-finite handling consistent at the proxy boundary too.

#### Finding R3 [P3 — Source-only]: `coordinator.closePorts()` remains a no-op because `attachPort` override stores ports only in `session.ports`
- **File / lines:** `calibration/region-lab/lib/timing-r1-integration-v4.mjs:52,94`, `calibration/region-lab/lib/timing-r1-harness-v4.mjs:50`
- **Details:** `session.close()` closes `this.ports` at line 84 so ports are still closed before cell completion, leaving `coordinator.closePorts()` harmlessly empty. Optional cleanup only.

---

## 4. Added Hygiene Verification Summary
- Cyclic & oversized (`> 8192 B`) worker messages (`timing-r1-integration-v4.mjs:9,96-100`): verified — fail fast, record `INVALID_WORKER_BROKER_MESSAGE`, close port, and invalidate `session.close()`.
- Synchronous `postMessage` failure (`timing-r1-integration-v4.mjs:164`): verified by source inspection — clears timer, deletes `reqId` from `pending`, and rejects caller cleanly.
- `runTimingCampaignV4` `createParentSampler` (`timing-r1-harness-v4.mjs:115-119`): verified by source inspection — now includes `-${cell.position}` in `generation` and closes `session` on construction error.

---

## 5. Honest Scope Limits & Next Recommendation
- No native broker/worker workloads, physical host preflight, or 9-cell timing screen were executed. Synthetic verification does not prove physical timing feasibility (`<= 5 ms` p99 / `<= 50 ms` max).
- **Recommendation:** Return to Codex for one surgical follow-up fix for **Finding R1** (container-identity check in `onRollback` + `!this.coordinator.containers.has(message.scopeId)` guard in `attachWorkerPort`, with focused regression + mutation test and one fresh verification run). Once Finding R1 is verified closed, the V4 integration candidate will be ready for final source freeze and executable registration/approval packaging.
- Stage 8 remains **incomplete**.
