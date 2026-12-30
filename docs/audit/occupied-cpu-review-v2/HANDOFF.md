# Task-Local Handoff: Private Occupied-CPU Review-V2 Runtime Correction

- **Date:** 2026-11-30
- **Agent:** Antigravity (owner-relayed implementation assignment)
- **Assignment:** `docs/ANTIGRAVITY-OCCUPIED-CPU-IMPLEMENTATION-ASSIGNMENT.md`
- **Inspected HEAD:** `f22701d` (uncommitted local working tree; no commits, pushes, or shared-doc edits)
- **Status:** Synthetic-only engineering candidate verified; physical measurements not authorized; Stage 8 remains incomplete.

## 1. Summary of Private Implementation

Created an isolated versioned candidate strictly inside the three reserved NEW directories:
- `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/occupied-cpu-review-v2/occupied-cpu-review-v2-component-engine.ts` — private fork of `occupied-cpu-component-engine.ts` (`OCCUPIED_CPU_REVIEW_V2_COMPONENT_VERSION = "region-lab-calibration-occupied-cpu-review-v2"`, `executeOccupiedCpuReviewV2Model`).
- `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/occupied-cpu-review-v2/occupied-cpu-review-v2-engine.ts` — private entry (`OCCUPIED_CPU_REVIEW_V2_VERSION`, `simulateRegionalOccupiedCpuReviewV2`), importing `parseOccupiedCpuInput` read-only from `@/modules/region-lab/engine/occupied-cpu-input`.
- **Runtime fix:** Changed end-of-drain utilization accounting from `if (c.state !== "queued") c.node.busyMs += clipped(c.started, stop);` to `if (c.slotOwned) c.node.busyMs += clipped(c.started, stop);`. Released occupied CPU calls still awaiting downstream children (`slotOwned === false`) no longer double-count service time or add child duration at `stop`, while still-processing CPU calls and blocking/unaffected nodes (`slotOwned === true`) retain their exact clipped `busyMs` accounting.
- **Isolation:** Not wired into hosted API, worker, CLI, `dist/`, or the existing engineering runner.

## 2. Files Created & SHA-256 Hashes

All files are strictly within the three reserved paths:

| File | SHA-256 |
| --- | --- |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/occupied-cpu-review-v2/occupied-cpu-review-v2-component-engine.ts` | `017891d5078901cd95bed589c0db7bce260002b01fe60681e15bd9823b417131` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/occupied-cpu-review-v2/occupied-cpu-review-v2-engine.ts` | `d4d278fb23ffe7be92933c92de2c2603f59cca148743193b224d1bdd5f135cf2` |
| `nest-boilerplate/nest-boilerplate/test/occupied-cpu-review-v2/occupied-cpu-review-v2.spec.ts` | `326c19e794e62b33d70f13461750c0095e786cade781ad8615a66d3c46e1423b` |
| `nest-boilerplate/nest-boilerplate/test/occupied-cpu-review-v2/occupied-cpu-review-v2-transform.cjs` | `dbdc18e8e606fa03bcc93870c6e366f0182ccb707a72444ff9ed8e512d948703` |
| `nest-boilerplate/nest-boilerplate/test/occupied-cpu-review-v2/jest.config.json` | `10ede0fd85445f70917589c9685d027dfcd516d11f2c44f05dc6ef4a00802433` |
| `nest-boilerplate/nest-boilerplate/test/occupied-cpu-review-v2/tsconfig.json` | `9531662e2a15183e036ccc3269d5f3c5b276d5193eafd22e8f33f87fba748ca7` |
| `nest-boilerplate/nest-boilerplate/test/occupied-cpu-review-v2/eslint.config.cjs` | `230df6dc68c16d73872782a0bb920f0006207839eb5115d3f07f9bad8a5b9561` |
| `docs/audit/occupied-cpu-review-v2/run-verification.cjs` | `dc1268d41c0c4fc0d0f45cb3bade41ee941f1562bcbcf616104b6a7478800593` |
| `docs/audit/occupied-cpu-review-v2/verification-results.json` | `075ced9a0071a508100e3c466b515a0950c2dac971824a970e0cc78de10c4e3b` |
| `docs/audit/occupied-cpu-review-v2/HANDOFF.md` | (this file) |

## 3. Reproduction Commands (Single-Process, <=320 MiB)

Full reproducible audit (generates `docs/audit/occupied-cpu-review-v2/verification-results.json` directly from executed checks without hand-added fields):

```powershell
node --max-old-space-size=192 docs/audit/occupied-cpu-review-v2/run-verification.cjs
```

Individual checks (from `nest-boilerplate/nest-boilerplate`, one process at a time):

```powershell
node --max-old-space-size=256 node_modules/jest/bin/jest.js --config test/occupied-cpu-review-v2/jest.config.json --runInBand --no-cache
node --max-old-space-size=320 node_modules/typescript/bin/tsc --project test/occupied-cpu-review-v2/tsconfig.json
node --max-old-space-size=320 node_modules/eslint/bin/eslint.js --config test/occupied-cpu-review-v2/eslint.config.cjs --max-warnings=0 src/modules/region-lab/engine/occupied-cpu-review-v2/occupied-cpu-review-v2-component-engine.ts src/modules/region-lab/engine/occupied-cpu-review-v2/occupied-cpu-review-v2-engine.ts test/occupied-cpu-review-v2/occupied-cpu-review-v2.spec.ts
```

## 4. Actual Verification Outcomes

All outputs recorded in `docs/audit/occupied-cpu-review-v2/verification-results.json`:

- **Existing unchanged `occupied-cpu.spec.ts`:** `11 passed / 11 total`, exit code `0`.
- **Existing unchanged `calibration/region-lab/test/occupied-cpu-r1.test.mjs`:** `# tests 9 / # pass 9 / # fail 0`, exit code `0`.
- **New `occupied-cpu-review-v2.spec.ts`:** `10 passed / 10 total`, exit code `0`:
  1. `drain cutoff accounts only currently owned slots for app and blocking db, reproducing original failure` — reproduces `Invalid utilization` on `simulateRegionalOccupiedCpuR1` for both released-only (`app = 0.5`, blocking `db = 0.035`, `remainingCalls = 10`) and mixed released+still-processing (`app = 0.55`, `remainingCalls = 11`) cases; passes on candidate.
  2. `queue worker slow-ACK cutoff preserves exact worker utilization across background deadlines and drain` — verifies `worker.utilizationRatio = 44.98 / 100`, `accepted = 6`, `deadLettered = 5`, `inFlight = 1`, `completed = 0`, `remainingBackgroundWork = 1`, foreground HTTP 202 `successfulRequests = 6`.
  3. `outage after CPU release while calls await children does not double release` — verifies `app.utilizationRatio = 0.02`, `completedCalls = 0`, `failedCalls = 2`, `UNAVAILABLE = 2`, `abortedCalls = 2`, `remainingCalls = 0`.
  4. `child queue-full and child unavailable after early release record exact outcomes and occupancy` — verifies both `QUEUE_FULL` (on saturated `db`) and `UNAVAILABLE` (on failed downstream `app` deployment) after early `app` slot release, exact `app.utilizationRatio = 0.02`, `completedCalls = 1`, `failedCalls = 1`, `remainingCalls = 0`.
  5. `mid-simulation cancellation after live work exists throws CANCELLED` — uses existing `onRootEvent` callback (`root 0` finishes while `roots 1..4` are active) to trigger `AbortController.abort()` mid-run and asserts `FoundationError` with `code === "CANCELLED"` (no new test seam required).
  6. `deadline expiring during client observation delay records timeout and retains physical/return diagnostics` — integer `deadlineMs = 11`, `occupiedMs = 10.8`, `db = 0.05`, `observationMs = 0.5`; asserts `DEADLINE = 1`, `successfulRequests = 0`, `latency.count = 0`, `latency.meanMs = null`, `app.utilizationRatio = 0.0108`, `retainedTimeouts = 1`, `scheduledReturns = 1`, `completedReturns = 1`, `pendingReturns = 0`.
  7. `replicas release both occupied bindings before slow downstream work with exact per-node occupancy` — binds `app-1` (`10.2 ms`) and `app-2` (`12.4 ms`) before slow `100 ms` `db`, asserts `peakBusySlots = 1`, exact per-node utilization excluding `db` and `observationDelay`, and expected max latency bound.
  8. `external quota rejects excess requests without occupying external slots; admitted requests use occupied demand` — burst `2`, 5 arrivals; asserts `RATE_LIMITED = 3`, `external.offeredCalls = 2`, `external.utilizationRatio = 0.0208`, exact latencies `10.72` and `21.12 - 1e-6`.
  9. `failover binds primary and fallback with outage reroute and separate proxy/observation delays without double counting` — binds `primary` (`10.2 ms`) and `fallback` (`14.6 ms`) with separate `proxyRequestDelay`/`proxyResponseDelay`/`observationDelay` and outage `[50, 150]`; asserts `15.51 ms` (primary), `UNAVAILABLE` (undetected outage), `26.01 ms` (fallback), `15.51 ms` (recovered primary), exact utilizations `0.0204` / `0.0146`, `reroutedRoots = 1`.
  10. `candidate preserves private input refusal and synthetic-only provenance rules` — rejects non-synthetic `evidenceKind` and tampered `fitHash`, confirms `OCCUPIED_CPU_REVIEW_V2_VERSION`.
- **Deliberate in-memory fault verification (4/4 caught on intended assertions, zero disk edits):**
  1. `drain_bug` (restores `if (c.state !== "queued")`) -> exit `1`, failed `drain cutoff accounts only currently owned slots...` with `FoundationError: Invalid utilization`.
  2. `skip_owned_drain` (removes end-of-drain `if (c.slotOwned)` loop) -> exit `1`, failed `drain cutoff accounts only currently owned slots...` with `Expected: 0.035, Received: 0`.
  3. `hold_children` (removes `releaseSlot(c, true)` before children) -> exit `1`, failed `replicas release both occupied bindings...` with `Expected: 0.1326, Received: 0.99999`.
  4. `double_release` (removes `if (!c.slotOwned) return;`) -> exit `1`, failed `outage after CPU release while calls await children...` with `FoundationError: Occupied slot released twice`.
- **Scoped TypeScript check:** exit code `0`, 0 errors.
- **Scoped ESLint check (`--max-warnings=0`):** exit code `0`, 0 errors, 0 warnings.

## 5. Retained Initial Failures & Model-Semantics Findings

1. **Initial Test 1 & Test 2 failure (`Drain must cover deadlines`):** The first run of `occupied-cpu-review-v2.spec.ts` failed `2/10` (`8 passed, 2 failed`) because the draft setups used `drainMs = 10` with `deadlineMs = 1000`, violating `input.ts` / `component-input.ts` (`o.deadlineMs <= workload.drainMs`).
   - **Resolution & semantic discovery:**
     - For **foreground retained roots** (`single`, `retainAfterDeadline = true`), setting `deadlineMs = drainMs = 10` (and `1` for mixed case) satisfies the parser while retaining admitted work past `deadlineMs`, reproducing the exact `Invalid utilization` crash on `simulateRegionalOccupiedCpuR1` and verifying exact `0.5` / `0.55` / `0.035` utilization on V2.
     - For **detached `queue` background jobs** (`enqueueJob` sets `retainAfterDeadline = false`), because `drainMs >= max(deadlineMs)` and `pump(q)` sets `ctx.deadline = c.started + operation.deadlineMs`, any `worker` call starting before `end` (`c.started < end`) always has `ctx.deadline < end + drainMs = stop` and is terminated by `expire(ctx)` before `stop`. Only a job starting during drain (`c.started >= end`, where `clipped(c.started, stop) === 0`) remains in `children` awaiting slow ACK at `stop`. Test 2 was adjusted to exercise both the in-window background timeout cutoff (`deadLettered = 5`, exact `44.98 / 100` worker utilization) and a drain-started job still awaiting slow ACK at `stop` (`inFlight = 1`, `remainingBackgroundWork = 1`).
2. **Initial runner TAP summary parsing:** The first execution of `run-verification.cjs` ran `node --test` with the default spec reporter (`ℹ tests 9`) while filtering for `# (tests|pass|fail)`, leaving `existingOccupiedCpuTrace.summary` empty `[]`. Added `--test-reporter=tap` in `run-verification.cjs` and re-ran; `verification-results.json` now records `["# tests 9", "# pass 9", "# fail 0"]`.

## 6. Baseline Hash Preservation

All 6 baseline files plus `antigravity-occupied-cpu-review.txt` listed in `docs/audit/region-lab-calibration-2026-11-28/antigravity-occupied-cpu-assignment-baseline.json` matched SHA-256 byte-for-byte both before and after running `run-verification.cjs` (`preRunAllMatch: true`, `postRunAllMatch: true`). No files outside the three reserved directories were created or modified.

## 7. Clock-Origin Reconciliation (Clarification of Earlier Read-Only Review)

Our earlier read-only audit over-claimed that Node `worker_threads` `performance.timeOrigin` resets per worker thread. Reconciling official Node `perf_hooks` documentation and repository source without running any live clock experiment:
- Official Node.js `perf_hooks` documentation defines `performance.timeOrigin` relative to **process start** (shared across threads in one Node process), whereas `performance.now()` in a **separately forked child process** (`FixtureProcess` via `child_process.fork`) has an independent process `timeOrigin` and a fixture-relative `begin()` anchor offset bounded by `raw.clock.uncertaintyBoundMs`.
- Within `fixture.mjs` + `fixture-worker.mjs` (same child process, `worker_threads`), actual runtime coordinate behavior across worker spawn/restart and whether `OccupiedCpuTrace` should validate numeric `timeOrigin` equality alongside `clockId` remains **unverified by live experiment** (explicitly excluded from this task) and must be verified/specified separately before physical trace integration.

## 8. Findings Deferred Beyond Scope & Open Items

Explicitly excluded from this slice and deferred for separate method/provenance review before any physical integration:
- Wiring `OccupiedCpuTrace` into `fixture.mjs` / `fixture-worker.mjs` / `fixture-process.mjs`.
- Physical clock-coordinate verification/contract and warmup-vs-measured root filtering in the mapper.
- Two-cell `failover` per-resource fitting composition in `occupied-cpu-r1.mjs`.
- `clientComplement` cross-process ordering check and `60000 ms` upper bound.
- Zero-duration same-start tie-breaking in `occupied-cpu-r1.mjs` slot-overlap check.
- Canonical key-sorted JSON hashing for `profileHash`/`fitHash`.
- Full physical arrival-plan/protocol provenance binding, PostgreSQL representability, timing feasibility, stochastic variability, and separate measurement authorization.

**Incomplete / Next for Codex:** Review this handoff and `verification-results.json`, incorporate status/evidence into shared `PROJECT-STATE.md` / `HANDOFF-LOG.md`, and release Antigravity's reserved claim when ready. Stage 8 remains incomplete.
