# Region Lab Stage 9 M3b Handoff — Circuit Breakers ONLY (2026-12-08)

- **Milestone:** Stage 9 M3b (Circuit Breakers ONLY)
- **Status:** `IN PROGRESS` — implemented and offline-verified; awaiting Codex independent review (do **not** mark M3b complete or start M3c until reviewed).
- **Author:** Antigravity (solo, zero subagents)
- **Baseline & Preserved Scope:**
  - Stage 8 remains **COMPLETE** (`productionCalibrated: false`, frozen manifest `3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183`, `dist/modules/region-lab/engine/regional-engine.js` `ef637eddbef20e20cace9ff30a822f2e11cefc30dfe92b9c92cf9a138941e98e` untouched; `v6-cli.mjs --verify-protocol` `verified: true`).
  - V1 `engine/*.ts` and M3a `engine/v2/connection-pool.ts` (`2023fdf2...`) untouched.
  - Stage 9 M1, M2, and M3a remain **COMPLETE** for their declared scopes.
  - M3c (`retryBudgets`), M3d (`autoscaleControllers`), and M3e (`dnsFailover`) remain **NOT STARTED** and explicitly rejected (`EXTENSION_NOT_IMPLEMENTED`).
  - Stage 9 remains **INCOMPLETE**.
  - No physical measurements, live infrastructure, native compilation, deployment, `.env` access, commit, or push.

---

## 1. Implemented Contract Scope (§4.2, §5, §6, §8 + Binding UD-05)

1. **Strict V2 Schema, Topology Validation & R4 Admission (`scenario-v2.ts`, `region.dto.ts`):**
   - Added `M3B_LIMITS`, `BREAKER_COUNTABLE_FAILURES` (6 reasons; `CIRCUIT_OPEN` explicitly excluded), `DEFAULT_CIRCUIT_BREAKER`, `circuitBreakerDraftSchema`, and `circuitBreakerInputSchema`.
   - Enforced all M3b validation rules on **all** declared breakers (including `enabled: false`): `BREAKER_MAX_COUNT_EXCEEDED` (`<= 16`), `BREAKER_UNKNOWN_EDGE`, `BREAKER_ASYNC_EDGE_FORBIDDEN`, `BREAKER_QUEUE_WORKER_FORBIDDEN`, `BREAKER_UNKNOWN_OPERATION`, `BREAKER_DUPLICATE_OPERATION`, `BREAKER_OVERLAPPING_SCOPE`, `BREAKER_SELF_COUNT_FORBIDDEN`, `BREAKER_PROBE_BOUNDS`, `DUPLICATE_GLOBAL_ID`, and strict numeric bounds (`windowMs: 1000..60000`, `minimumSamples: 1..10000`, `failureRateThreshold: 0.01..1.0`, `openDurationMs: 500..60000`, `halfOpenMaxProbes: 1..20`, `halfOpenSuccessesToClose: 1..halfOpenMaxProbes`).
   - Updated `estimateRegionalEventsV2` with exact R4 breaker admission `breakerEventsPerSide = sum_{enabled b}(Math.ceil(stop / b.openDurationMs))` (`0` when absent or disabled).
   - Updated `canonicalV2` and `stripVisualMetadataV2` to sort breakers, `scope.operationIds`, and `countedFailures`, stripping visual-only `label`.
   - Updated `region.dto.ts` so `CreateRegionDto`, `PatchRegionDto`, and `ValidateRegionDto` accept valid V2 `circuitBreakers` while still rejecting M3c–M3e (`EXTENSION_NOT_IMPLEMENTED`) and mixed V1/V2 payloads.
   - Updated V2 `codeDigest(2)` in `region-policy.ts` to pin `v2/circuit-breaker` while leaving V1 `codeDigest(1)` completely unchanged.

2. **Deterministic FSM, Engine Hooks, Binding UD-05 & Two-Pass `<= 2 MiB` Gate (`circuit-breaker.ts`, `regional-engine-v2.ts`):**
   - Implemented `CircuitBreakerResource` with exact `CLOSED` (`0`), `OPEN` (`1`), and `HALF_OPEN` (`2`) transitions, amortized O(1) pruned rolling window `[t - windowMs, t]`, `minimumSamples` & `failureRateThreshold`, explicit `countedFailures`, bounded `halfOpenMaxProbes` & `halfOpenSuccessesToClose`, immediate `HALF_OPEN -> OPEN` on counted probe failure, `currentEpoch` & `staleEpochCompletions` immunity, one-shot attempt completion guard, and priority-`2` `BREAKER_HALF_OPEN` timers scheduled strictly when `t + openDurationMs <= stop`.
   - **Binding UD-05 adherence:** Breaker state and rolling history carry continuously across warmup `[0, warmupMs)`. Transition counters (`transitionsToOpen`, `transitionsToHalfOpen`, `transitionsToClosed`) and `stateTimeline` report **actual transitions within `[warmupMs, end)` ONLY** (max `32` `[Math.floor(t), stateCode]` entries; excess eligible transitions increment `droppedTimelineEntries` and set `timelineTruncated: true`). `timeOpenMs` and `timeHalfOpenMs` clip strictly to `[warmupMs, end)`. Measured-call counters count `measured === true` calls.
   - Hooked synchronous edges in `dispatch()` and `pool -> db` edges in `enterConnectionPool()` (short-circuiting with non-retryable `CIRCUIT_OPEN` at 0 downstream work and cleanly releasing any held pool lease on `pool -> db` rejection; completing in-flight attempts once on root `DEADLINE` expiry).
   - Implemented the §6.3 **two-pass `<= 2 MiB` aggregate byte gate** (`applyTwoPassResultByteGate`): Pass 2 drops only `stateTimeline` (`timelineOmittedForBudget: true`, `timelineTruncated: true`, `droppedTimelineEntries += dropped`) while preserving 100% of counters/summaries/histograms, then fails closed with `BUDGET_EXCEEDED` if still oversized.

3. **Worker Validation, Comparisons, Results & Exports (`worker/region-result.ts`, `results/region-result.dto.ts`, `results/region-results.service.ts`):**
   - Hardened `validateRegionResult` to verify exact key set (`["circuitBreakers", "connectionPools"]`), unique `breakerId` bijection, exact `edgeId`, integer counter bounds (`probesAdmitted <= admittedCalls`, `probesSucceeded + probesFailed <= probesAdmitted`, `staleEpochCompletions <= admittedCalls`), clipped duration bounds (`timeOpenMs + timeHalfOpenMs <= durationMs`), `stateTimeline.length <= 32`, monotonic integer timestamps strictly inside `[warmupMs, end)`, exact transition conservation (`transitionsTotal === stateTimeline.length + droppedTimelineEntries`), valid Pass-2 `timelineOmittedForBudget`, and all-zero disabled-breaker parity.
   - Added `"breakers"` inspection view, updated `RegionResultViewDto` (preserving backward compatibility with M3a runs without `circuitBreakers`), updated `RegionResults.foundation()` & `compare()` to emit `reasons: ["extensions"]` + `policyExperimentDelta: { allowed: true, changedDimensions: ["extensions"] }` when two V2 runs differ only in active extensions, and added the uncalibrated M3b breaker section to PDF reports.

4. **Web Contract, Editor Commands, Canvas Badges, Edge Inspector & Run View (`web/src/...`):**
   - Mirrored full M3b schema, `BREAKER_*` validation, visual-label stripping, and 3 remaining M3c–M3e placeholders in `contract.ts`.
   - Added undoable `ADD_CIRCUIT_BREAKER`, `UPDATE_CIRCUIT_BREAKER`, and `REMOVE_CIRCUIT_BREAKER` commands plus atomic cascade cleanup on `DISCONNECT_EDGE`, `DELETE_NODE`, and `UPDATE_EDGE` in `editor-model.ts`.
   - Added SVG `CB×N` / `CB off` edge badges and legend swatch in `regional-canvas.tsx`, typed Circuit Breaker controls inside the Edge Inspector in `properties-panel.tsx`, and `"breakers"` view + **Circuit breakers (M3b · uncalibrated model)** panel + `policyExperimentDelta` note in `region-lab.tsx`.

---

## 2. Owner-Approved Pre-M3b Test Updates

Per owner authorization, the 4 pre-M3b test assertion groups expecting M3b to be unimplemented were narrowed from M3b–M3e to M3c–M3e while preserving all existing coverage and M3c–M3e rejections:
1. `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/connection-pool.spec.ts`
2. `web/tests/region-lab-m2-editor.test.cjs`
3. `web/tests/browser/region-lab-m2-editor.spec.ts`
4. `web/tests/region-lab-m3a-pool.test.cjs`

---

## 3. Exact File SHA-256 Pins

| File | SHA-256 |
| --- | --- |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/scenario-v2.ts` | `48c9d22ce7fb16f6ea6ee54dfae7f28ca4f5609e286a6ee7c41a8b17c12f72e1` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/circuit-breaker.ts` | `b24aaf60cca0d00416e3c88d6119c2fd695bc2623a2a27e73583e0e3d07cc5a4` *(updated R1)* |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/regional-engine-v2.ts` | `a8a558c58c1618b9ad16c32e5db6617b01b8937d890324b02e4b8ff9b611b500` *(updated R1)* |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/circuit-breaker.spec.ts` | `125e72cfe2de55d95cab79e28bb76a531cab55d8eb1daed7af2dfc23e3b66407` *(updated R1/R2)* |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/connection-pool.spec.ts` | `7c0c24830e0bb789ea86a45ca45022505d0e1fd9c031cbff3274ef6543081808` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/region.dto.ts` | `89b90b7ff323b0e1e2d67d0d57194503633c05af599d555e57ad35faff8ea64c` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/region-policy.ts` | `0581ed31939490eb41b371ace3c970ce385533e5c38dd4a8510baa9e2f4f379e` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-result.ts` | `cb36bec74c9c427167a52ee981aa29ebb9ffe181de4c19947af21e89ac8c28a4` *(updated R2)* |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/results/region-result.dto.ts` | `7dfce9a512809bd9376a26f47d197f1181df4c7b667c59e0a812fc9ca7488b9b` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/results/region-results.service.ts` | `d028af62e2c3a3edbde08e2b05ce8953cff19226ea146721324e0b97c9a195f0` |
| `web/src/lib/region-lab/contract.ts` | `672206b594430e5ec2100e6ad77c1009285282e6ce3a0494862b9387125c439f` |
| `web/src/lib/region-lab/editor-model.ts` | `166f2a074efea5313a89328866dd3328ddd468a1b2e896a61952fcf6a4cb503f` |
| `web/src/components/region-lab/regional-canvas.tsx` | `9f627e31b90658bca1133ea912bd006e71556ec3734099f113aecdde21acf6ed` |
| `web/src/components/region-lab/properties-panel.tsx` | `ee0948ba4078c6bfe46f461d012c22f96b1371b909853d2fd36e9609459fda88` |
| `web/src/components/region-lab/region-lab.tsx` | `981876156adcd965c1b4876418e0645312ecdac55db973a50789ee4211a6d436` |
| `web/src/styles/region-lab.css` | `812f0040d0b5dc106037960b50e04f7429732792485c8d3d40f317e152e38b6c` |
| `web/tests/region-lab-m3b-breaker.test.cjs` | `ead1fb81aa437a20267555dffbd38c61b6ff83bcbcce7c5a7266fbe06ba20307` |
| `web/tests/region-lab-m3a-pool.test.cjs` | `ce90f3002bf02d8f973e51d5b549a58244067717796475d18150779f924cfc16` |
| `web/tests/region-lab-m2-editor.test.cjs` | `1a07a463196dbcbec14063534c31d7c6a3354a49bf3f6ecae71d7c083e52b1e0` |
| `web/tests/browser/region-lab-m2-editor.spec.ts` | `2d516e644d1a582b5df98aae45e40324445deb7ca768b38109e3db11448f602f` |

---

## 4. Reproducible Verification & Fault-Check Evidence

All final verification runs executed on the exact final file hashes above:
- `pnpm --dir nest-boilerplate/nest-boilerplate exec tsc -p tsconfig.build.json --noEmit` → **exit 0**
- `pnpm --dir web exec tsc --noEmit --incremental false` → **exit 0**
- `pnpm --dir nest-boilerplate/nest-boilerplate exec eslint --max-warnings 0 <9 M3b backend files>` → **exit 0 (0 errors, 0 warnings)**
- `pnpm --dir web exec eslint --max-warnings 0 <5 M3b web files>` → **exit 0 (0 errors, 0 warnings)**
- `pnpm --dir nest-boilerplate/nest-boilerplate exec jest --runInBand src/modules/region-lab/` → **9/9 suites, 177/177 PASS** (`7` new M3b tests)
- `pnpm --dir web test` → **638/638 PASS** (`0` fail/cancel/skip; `4` new M3b tests)
- `node calibration/region-lab/v6-cli.mjs --verify-protocol` → **exit 0**, `verified: true`, `sourceManifestSha256: 3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183`
- **Baseline-gated deliberate source fault checks (`8/8` detected, `isCompileError: false`, `restoredByteIdentical: true`):**
  - `F1_UD05_WARMUP_LEAK` (`circuit-breaker.ts`): detected by backend M3b suite
  - `F2_STALE_EPOCH_IGNORED` (`circuit-breaker.ts`): detected by backend M3b suite
  - `F3_TIMELINE_CAP_REMOVED` (`circuit-breaker.ts`): detected by backend M3b suite
  - `F4_R4_ADMISSION_SKIPPED` (`scenario-v2.ts`): detected by backend M3b suite *(caught weak `baselineRps: 2` test on first pass and tightened to `baselineRps: 1` where disabled passes and enabled rejects!)*
  - `F5_CIRCUIT_OPEN_RETRYABLE` (`regional-engine-v2.ts`): detected by backend M3b suite
  - `F6_WORKER_BREAKER_BYPASS` (`worker/region-result.ts`): detected by backend M3b suite
  - `F7_WEB_OVERLAP_BYPASS` (`web/src/lib/region-lab/contract.ts`): detected by web M3b suite
  - `F8_WEB_M3C_GATE_BYPASS` (`web/src/lib/region-lab/contract.ts`): detected by web M3b suite

Machine-readable audit JSON: `docs/audit/region-lab-stage9-m3b-20261208/m3b-verification.json`.

---

## 5. Remaining Limitations & Next Step

- **Scope honesty:** Offline source, unit, SSR, DTO, worker-validation, and fault-mutation evidence only. No live browser E2E, live PostgreSQL persistence, physical calibration, or M4 controlled acceptance was run.
- **Uncalibrated model:** Circuit breaker outputs are explicitly labeled as uncalibrated assumption models; Stage 8 calibration claims do not extend to M3a or M3b.
- **Next step:** Codex narrow independent re-review of R1/R2 fixes, refreshed 4-file hashes, regression tests, and fault evidence. Do not close M3b or start M3c until reviewed.

---

## 6. R1 & R2 Codex Review Corrections (2026-12-08)

Resolved both P2 findings from `docs/CODEX-STAGE9-M3B-REVIEW-2026-12-08.md` in exactly 4 backend files (`0` edits to Codex review artifacts, Stage 8 frozen files, V1 `engine/*.ts`, M3a `connection-pool.ts`, web files, or M3c–M3e activation):

1. **R1 — P2 (`circuit-breaker.ts` `b24aaf60...`, `regional-engine-v2.ts` `a8a558c5...`) — Deterministic Cancellation & Non-Stranding `HALF_OPEN` Probe Policy:**
   - **Pre-forward cancellation (`handle.detach()`):** When an admitted attempt is abandoned before reaching downstream (e.g., a fanout sibling fails before forward transit completes, cancelled immediately in `finishCall(c, ...)` and guarded again in `forward()`), `cancelBeforeForward(epoch, isProbe)` releases the unused `HALF_OPEN` probe reservation (`probesDispatchedInEpoch--`, `probesInFlightInEpoch--`) ONLY if `epoch === currentEpoch && state === HALF_OPEN && isProbe`. It never fabricates `probesSucceeded` or `probesFailed`, stays strictly one-shot, ignores stale epochs, enforces `halfOpenMaxProbes` at all times, and initiates zero downstream work after cancellation.
   - **Executed uncounted probe errors:** When an in-flight downstream probe returns a non-null error omitted from `countedFailures`, `recordCompletion` never fabricates `probesSucceeded` or `probesFailed` and triggers bounded `HALF_OPEN -> OPEN` reopening whenever remaining probe capacity can no longer reach `halfOpenSuccessesToClose`.
   - **Verified on exact Codex R1 cross-region fanout counterexample:** Breaker recovers cleanly (`probesSucceeded >= 1`, `transitionsToClosed >= 1`) and matches the disabled control's healthy requests arriving after 2 s (`8` vs `8`, instead of `0`).

2. **R2 — P2 (`worker/region-result.ts` `cb36bec7...`) — Strict Timeline-Code vs Transition-Counter & Legal-Adjacency Validation:**
   - Counts recorded state codes (`recordedOpen`, `recordedHalfOpen`, `recordedClosed`) across `stateTimeline`: enforces exact equality with `transitionsToOpen`/`transitionsToHalfOpen`/`transitionsToClosed` when `droppedTimelineEntries === 0`, `<=` bounds + exact `stateTimeline.length === 32` when capped (`droppedTimelineEntries > 0 && !timelineOmittedForBudget`), and global FSM transition-count bounds (`O <= H + 1`, `H <= O + warmupMargin`, `C <= H + warmupMargin`) including budget-omitted runs.
   - Validates legal adjacent state transitions (`0->1`, `1->2`, `2->0`, `2->1`) on every consecutive pair, and requires initial `OPEN (1)` when `warmupMs === 0` while allowing any warmup-carried state (`0`, `1`, or `2`) when `warmupMs > 0`.

3. **R1/R2 Verification & Fault Evidence:**
   - Backend `tsc -p tsconfig.build.json --noEmit` → **exit 0**
   - Backend 9-file `eslint --max-warnings 0` → **exit 0 (0 errors, 0 warnings)**
   - Backend Jest `src/modules/region-lab/` → **9/9 suites, 179/179 PASS** (`2` new comprehensive R1/R2 regression tests in `circuit-breaker.spec.ts` `125e72cf...`)
   - Baseline-gated R1/R2 deliberate source fault checks → **5/5 DETECTED** (`F9_R1_DETACH_NOOP`, `F10_R1_STALE_DETACH_BYPASS`, `F11_R1_UNCOUNTED_PROBE_REOPEN_BYPASS`, `F12_R2_TIMELINE_COUNTER_BYPASS`, `F13_R2_ADJACENCY_BYPASS`; all `isCompileError: false`, `restoredByteIdentical: true`; **`13/13` combined M3b mutations killed**). *(Initial `F12` pass surfaced missing legally-adjacent wrong-counter warmup case and equivalent `=== -> <=` mutant; added `[[2500,1],[3000,2]]` vs `OPEN=0/HALF_OPEN=1/CLOSED=1` regression and verified non-equivalent bypass detected 100%.)*
   - Stage 8 `v6-cli.mjs --verify-protocol` → **PASS** (`verified: true`, `3cefca0d...`). Web files untouched since prior verified 638/638 pass.
