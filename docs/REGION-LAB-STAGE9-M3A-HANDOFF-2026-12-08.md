# Region Lab Stage 9 M3a Handoff — Connection Pools Only (2026-12-08)

- **Scope:** Stage 9 **M3a — Connection pools ONLY** (source implementation, offline tests, and deliberate source fault verification; solo, no subagents).
- **Contract baseline:**
  - [REGION-LAB-STAGE9-M2-CONTRACTS-V2-2026-12-07.md](REGION-LAB-STAGE9-M2-CONTRACTS-V2-2026-12-07.md) (`01863bd82a5d0d0e670b1d8343abbda896f1e2c08b03ca5a28936f9f5324eee9`)
  - [REGION-LAB-STAGE9-M2-R4-CORRECTION-V3-2026-12-07.md](REGION-LAB-STAGE9-M2-R4-CORRECTION-V3-2026-12-07.md) (`ebbb50c5147cf8b3d5e3bb607fe2d0c39b685e26f1d19fe47f4d6c284b8c3192`)
- **Verification JSON:** [m3a-verification.json](audit/region-lab-stage9-m3a-20261208/m3a-verification.json)
- **Review addressed:** [CODEX-STAGE9-M3A-REVIEW-2026-12-08.md](CODEX-STAGE9-M3A-REVIEW-2026-12-08.md) (R1 P1, R2 P2, R3 P2 fixed & verified)
- **Status:** Stage 8 **COMPLETE** (frozen controlled scope, `productionCalibrated: false`); Stage 9 **M1** & **M2 COMPLETE**; **M3a IN PROGRESS** (R1–R3 fixed; awaiting Codex narrow re-review); M3b–M3e disabled/rejected; Stage 9 **INCOMPLETE**.

---

## 1. What Was Implemented

1. **Additive Versioned V2 Schema & Adapter (`scenario-v2.ts`):**
   - Strict `z.discriminatedUnion("schemaVersion", [draftScenarioSchema, draftScenarioV2Schema])` keeping `schemaVersion: 1` strictly on the untouched V1 adapter (`adaptRegionalScenario`).
   - Canonical profile-referenced `connection_pool` graph node (`targetDbNodeId`, `profileId`, `profileVersion`, `replicas: 1`; zero inline `poolProperties`; no `extensions.connectionPools` shadow container).
   - Strict pool property bounds (`maxConnections: 1..512`, `initialReadyConnections: 0..maxConnections`, `maxWaitingRequests: 0..5000`, `acquireTimeoutMs: 1..60000`, `connectionSetupTime: demand` allowing `>= 0 ms`, `idleEvictionMs: null | 1000..600000`).
   - Full M3a topology enforcement (`<= 4` pools, `POOL_TARGET_MUST_BE_DB`, `POOL_INCOMING_SYNC_ONLY`, `POOL_CHAINING_FORBIDDEN`, `POOL_SINGLE_DB_EDGE_REQUIRED`, `POOL_EDGE_OPS_INCOMPLETE`, `POOL_OUTAGE_TARGET_FORBIDDEN`).
   - Explicit fail-closed rejection (`EXTENSION_NOT_IMPLEMENTED`) of any non-empty/non-null M3b (`circuitBreakers`), M3c (`retryBudgets`), M3d (`autoscaleControllers`), or M3e (`dnsFailover`) extension.
   - R4 V3 admission & resource bounds (`normalizeNodesForAdmissionV2`, `computeMaxPoolVisits` consuming canonical `node.properties.maxDeliveryAttempts` and refusing legacy top-level `node.maxDeliveryAttempts`, plus `estimateRegionalEventsV2` accounting for pool calls, setups, and idle-eviction reconnect cycles under the unchanged `2,000,000` event cap and `90 KiB` input cap).

2. **Exact §4.1 R2 Connection Pool Lifecycle & Additive V2 Engine (`connection-pool.ts`, `regional-engine-v2.ts`):**
   - Immediate ready lease grant (invalidating stale `idleGen`, succeeding even when `maxWaitingRequests === 0`).
   - Waiter-admission-before-setup ordering (`maxWaitingRequests === 0 && ready === 0` fails fast with `POOL_QUEUE_FULL` and `0` setups).
   - Single priority-`0` expiry mechanism (`POOL_ACQUIRE_TIMEOUT` owns `t + acquireTimeoutMs < ctx.deadline`; root `DEADLINE` owns exact ties `ctx.deadline <= t + acquireTimeoutMs` with zero duplicate pool timers).
   - Bounded setup on disjoint `"v2:pool-setup"` RNG stream at priority `1` (completing into waiting FIFO head or `ready` + arming priority-`2` `POOL_IDLE_EVICT` only when `< end`).
   - Active lease occupancy retained across root deadlines until downstream DB work completes/aborts, with one-shot synchronous release inside priority-`1` DB return (`Duplicate pool lease release` guard).
   - Continuous conservation assertions (`0 <= inUse + ready + connecting <= maxConnections`, `0 <= waiting <= maxWaitingRequests`), measurement-window `[warmupMs, end)` telemetry, `endState` at `t = end`, and honest `postDrainState` at `t = stop` (`waiting === 0`, reporting `unfinishedLeasesAtStop` and `unfinishedSetupsAtStop`).
   - Default-disabled V1 parity when a V2 scenario declares zero pools.
   - Exact R3 result byte ceiling enforcement (`<= 384 KiB` aggregate extensions allowance across all sides, `<= 2 MiB` whole result).

3. **Backend Policy, Telemetry, Worker & Result Integration:**
   - `region-policy.ts`: registered trusted operator profile `sf_region_connection_pool@1` (12 reference profiles total); version-discriminated `codeDigest(schemaVersion)` preserving exact V1 digest; V2 admission & `numericalInputHash` via `stripVisualMetadataV2`.
   - `result-codec.ts`, `region-result.dto.ts`, `region-compute.worker.ts`, `region-result.ts`, `region-results.service.ts`: added `RESULT_FORMAT_V3 = "region-lab-result-v3"`, 7-key V2 failure schema (preserving 4-key V1 verbatim), pool conservation & byte-cap validation in `validateRegionResult`, `"pools"` inspection view + `extensions` payload, `foundation()` V2 `extensions` compatibility key, `stressforge-region-version-v2` / `stressforge-region-export-v2` formats, and uncalibrated PDF pool telemetry table.

4. **Web Shared Editor Model, Canvas, Inspector & Run View:**
   - `web/src/lib/region-lab/contract.ts`: strict V1/V2 discriminated schema, M3a `connection_pool` property & topology validation, explicit `EXTENSION_NOT_IMPLEMENTED` for M3b–M3e, `M3_EXTENSION_PLACEHOLDERS` reduced to the 4 remaining M3b–M3e items, visual-metadata stripping of `editorLayout`, and non-blocking UD-06 `getPoolCrossRegionHopInfo`.
   - `web/src/lib/region-lab/editor-model.ts`: explicit undoable `UPGRADE_TO_V2` command (never silent on load), `ADD_NODE`/`DUPLICATE_NODE`/`DELETE_NODE`/`CONNECT_EDGE`/`UPDATE_EDGE`/`UPDATE_NODE_META`/`UPDATE_PROFILE_PROPERTIES` for `connection_pool` (enforcing `<= 4` pools, canonical profile-referenced shape, auto-bound sole `sync/all/weight:1` DB edge, fixed `replicas: 1`, and mandatory custom-fork provenance for reference profiles).
   - `web/src/components/region-lab/{regional-canvas.tsx,properties-panel.tsx,region-lab.tsx}` & `web/src/styles/region-lab.css`: explicit V1 `"Upgrade draft to V2"` gate, V2 `Connection pool` palette resource, cross-region hop informational badge, typed pool inspector controls (`maxConnections`, `initialReadyConnections`, `maxWaitingRequests`, `acquireTimeoutMs`, `connectionSetupTime`, nullable `idleEvictionMs`), 4 disabled M3b–M3e placeholders (`Unavailable until M3`), and Run view **Connection pools (M3a · uncalibrated model)** telemetry table + `"pools"` view.

---

## 2. Exact File Inventory & SHA-256 Hashes

### Created Files (5)
| Path | Bytes | SHA-256 |
|---|---:|---|
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/scenario-v2.ts` | 39,161 | `21fe4b5e8ed25495903a3d4d4e50648859f5264efce05c40f081e7b8a8f6968f` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/connection-pool.ts` | 18,760 | `2023fdf29a9e34d3d2066cddf9557ff3359e8192764cfab6a5bf20b7556e0b09` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/regional-engine-v2.ts` | 47,498 | `de66b015246b3a57863a762b3fab76ed41d75dfd543beb9f4a830f3595d1b920` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/connection-pool.spec.ts` | 49,665 | `975d2046e8bf2410ca807b978498fff99cb9338a32e5481dcbae14b2e7a99a30` |
| `web/tests/region-lab-m3a-pool.test.cjs` | 20,564 | `9fd42eb4293df5013fee0bcd9a7f6d522c21c31ac6ff424199cde073ae0719d2` |

### Modified Files (16)
| Path | Bytes | SHA-256 | Notes |
|---|---:|---|---|
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/region.dto.ts` | 2,861 | `7c979420c66e76711adf8b6da10a3dec9390927eef745aa90268a21020607687` | **R1 fix:** V1/V2 DTOs + M3b–M3e gate |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/region-policy.ts` | 10,024 | `43a79c600dfc9b7c83522794becdae3003b5408c41056ba05c52f7c6fd704bd1` | V2 policy + `sf_region_connection_pool` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/results/result-codec.ts` | 12,858 | `bc6082839af06615578801ab01eca7340d5bd766e65f6e1ff9883e1dcf7be5f9` | `RESULT_FORMAT_V3` + 4/7 failure keys |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/results/region-result.dto.ts` | 2,820 | `ea680e7a141369bcbf2b850286386d73672cf38fcfa2f32f894886063383aeaf` | Optional `extensions` + V3 wireVersion |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/results/region-results.service.ts` | 17,921 | `d33821de16d99c8300236830d0d5f3bb6e2a699c683d0b11b423883e8810791a` | `"pools"` view, V2 export/PDF/compare |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-compute.worker.ts` | 3,663 | `92008b7ee06f9f1acf94ee2e96e9e3b664e06a2f1cfb82ee81bb4c5d20ae0e47` | V2 simulation worker dispatch |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-result.ts` | 20,025 | `9a53b569da33ebe153253a021d540f81db04e29565f99ec2f2fa30a1a7fe1e53` | **R2 fix:** full pool telemetry validation |
| `nest-boilerplate/nest-boilerplate/test/region-lab.e2e-spec.ts` | 43,972 | `515195f0cb353e8f69796c991d60e121caff4a5772e58c10ca7da4eed5e1ff60` | Owner-approved line 423 count `11 -> 12` |
| `web/src/lib/region-lab/contract.ts` | 47,503 | `fe36294796aa2b35b79e829f749d8a9b07179952d8ba4fff221f673869480c4c` | V1/V2 schema & M3a pool validation |
| `web/src/lib/region-lab/editor-model.ts` | 55,130 | `82c916d18dd050e92df2810abcfdb7d4f147ace051d7a65f4e4cc4b43165cd53` | `UPGRADE_TO_V2` & pool commands |
| `web/src/components/region-lab/regional-canvas.tsx` | 36,518 | `690faf4e535c6de469131668ea626b0484704b000a7e01fc7c4142f798944d34` | V2 upgrade gate, pool palette & badges |
| `web/src/components/region-lab/properties-panel.tsx` | 46,636 | `cea149d506666aed9ca1df6c4ecd6334624cd386cd5dd678f364fd54dfdc2d4a` | Typed pool controls & cross-region note |
| `web/src/components/region-lab/region-lab.tsx` | 65,140 | `b0a2958ef62a378e95527d05c6ac6c39c6165a3ac48e83a591a8ed1e0b3858f1` | V1/V2 header & Run pool telemetry |
| `web/src/styles/region-lab.css` | 19,514 | `6c724ae905040db62c2eaea0a601ec90fa9c620f96b762c22b4fc4d5c5dd2892` | M3a palette/node/inspector styles |
| `web/tests/region-lab-m2-editor.test.cjs` | 56,613 | `5ccd582fbba12925976c8268ac65172062b3634feef31c1f95a535c1f15527ef` | Owner-approved lines 59–63, 115–135 |
| `web/tests/browser/region-lab-m2-editor.spec.ts` | 30,465 | `5c059191261b5a875974f0dfa4fd9e89e7d2d5d8d28756dfd862bd7d40cc7e05` | Owner-approved lines 106–111 (`5 -> 4`) |

### Preserved Stage 8 & V1 Engine Pins (Untouched)
- `calibration/region-lab/v6-cli.mjs --verify-protocol`: `verified: true`, `protocolSha256: 1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0`, `sourceManifestSha256: 3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183`, `approvalAuthorized: false`.
- `nest-boilerplate/nest-boilerplate/dist/modules/region-lab/engine/regional-engine.js`: `ef637eddbef20e20cace9ff30a822f2e11cefc30dfe92b9c92cf9a138941e98e` (unchanged).
- `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/regional-engine.ts`: `405f78f69c463b5c344aac0972e5b7c7e204a77ddbe6a48a3f2a9a9170d8590d` (unchanged).
- `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/regional-scenario.ts`: `1d2db49441b4e87f95b1f2885b5f6c3e0f0e1a5ad1d571370054f7882a2df6a3` (unchanged).

---

## 3. Verification Commands & Results

| Check | Command | Result |
|---|---|---|
| Backend TypeScript | `pnpm --dir nest-boilerplate/nest-boilerplate exec tsc -p tsconfig.build.json --noEmit` | **PASS** (exit `0`) |
| Backend ESLint | `pnpm --dir nest-boilerplate/nest-boilerplate exec eslint --max-warnings 0 ...` (all 10 M3a backend source files) | **PASS** (exit `0`, `0` errors, `0` warnings) |
| Backend Jest (`region-lab`) | `pnpm --dir nest-boilerplate/nest-boilerplate test -- --runInBand src/modules/region-lab/` | **PASS** (**8/8 suites, 170/170 tests**, incl. 16 M3a tests) |
| Web TypeScript | `pnpm --dir web exec tsc --noEmit --incremental false` | **PASS** (exit `0`) |
| Web ESLint | `pnpm --dir web exec eslint --max-warnings 0 ...` (all 6 M3a web TS/TSX files) | **PASS** (exit `0`, `0` errors, `0` warnings) |
| Web Unit Tests | `pnpm --dir web test` | **PASS** (**634/634 tests**, `0` fail, `0` skip, incl. 6 new M3a tests) |
| Stage 8 Pin Check | `node calibration/region-lab/v6-cli.mjs --verify-protocol` | **PASS** (`verified: true`, `sourceManifestSha256: 3cefca0d...`) |

### Initial Failures Recorded & Fixed
1. **Zod v4 `.omit()` on refined schema:** `regionalInputSchema.omit(...)` threw at runtime because `regionalInputSchema` carries `.superRefine(...)`. Fixed by deriving `regionalInputV2Schema` directly from unrefined `componentInputBase`.
2. **R4 admission test fixture schedule:** High-load test fixture changed `durationSeconds = 3600` without updating `schedule[1].atSeconds`, failing `SCHEDULE_INVALID` before reaching admission. Fixed fixture schedule to `[0, 3600]` so the test exercises the real `2,000,000`-event admission cap.
3. **Outage failure key typo:** New outage test initially asserted `failures.outage` / `failures.OUTAGE` instead of `failures.UNAVAILABLE`; fixed to `failures.UNAVAILABLE`.
4. **Unused import in `region-policy.ts`:** ESLint caught unused `adaptRegionalScenario` import; removed cleanly.
5. **Exact-tie mutation gap (`M3A-FAULT-2`):** First mutation run showed flipping `poolExpiry < ctxDeadlineMs` to `<=` was not caught by the end-to-end test alone (due to `0.008 ms` local network hop + lower root deadline heap `seq`); added a direct `ConnectionPoolResource` unit assertion proving **zero** priority-`0` pool timers are scheduled on exact tie `poolExpiry === ctxDeadlineMs` (fixing an initial positional-constructor typo caught by our baseline gate), after which baseline-gated `M3A-FAULT-2` failed cleanly by test assertion.

---

## 4. Deliberate Source Fault Evidence (Baseline-Gated)

All 5 temporary source mutations passed the mandatory green baseline gate (`backendExit: 0, webExit: 0`), failed by real test assertion (`isCompileError: false`), and restored the exact original bytes (`restoredByteIdentical: true`):

1. **`M3A-FAULT-1`** (`connection-pool.ts`): disable `currentWaiting >= maxWaitingRequests` -> fails `R2-B & R2-C zero waiting capacity`.
2. **`M3A-FAULT-2`** (`connection-pool.ts`): flip `poolExpiry < params.ctxDeadlineMs` to `<=` -> fails `R2-D & R2-E simultaneous-event priority ordering` (spurious duplicate priority-0 timer on exact tie).
3. **`M3A-FAULT-3`** (`scenario-v2.ts`): restore legacy top-level `queue.maxDeliveryAttempts` in `computeMaxPoolVisits` -> fails `R4 V3 canonical queue redelivery multiplicity` (`2 !== 4`).
4. **`M3A-FAULT-4`** (`web/src/lib/region-lab/contract.ts`): bypass M3b `circuitBreakers` rejection -> fails `M3a-01`.
5. **`M3A-FAULT-5`** (`web/src/lib/region-lab/editor-model.ts`): disable `POOL_MAX_COUNT_EXCEEDED` in `DUPLICATE_NODE` -> fails `M3a-02`.

Plus 4 in-suite fault-hook proofs inside `connection-pool.spec.ts`: `skipWaiterAdmissionBeforeSetup`, `releaseLeaseOnRootDeadline`, `skipIdleEvictGenCheck`, and `skipPoolAdmissionEvents`.

---

## 4b. Codex Review R1–R3 Corrections Addendum (2026-12-08)

Addressed all three findings from [CODEX-STAGE9-M3A-REVIEW-2026-12-08.md](CODEX-STAGE9-M3A-REVIEW-2026-12-08.md):

1. **R1 (P1 — Request DTOs V1-only):** Updated `CreateRegionDto`, `PatchRegionDto`, and `ValidateRegionDto` in `region.dto.ts` (`7c979420...`) to validate with strict version-discriminated `versionedDraftScenarioSchema` plus explicit M3b–M3e `EXTENSION_NOT_IMPLEMENTED` `.superRefine`, keeping `ValidateRegionDto` a real emitted class for NestJS `design:paramtypes` reflection. Verified through actual `ZodValidationPipe.transform(...)` and `Reflect.getMetadata("design:paramtypes", RegionController.prototype, ...)` for both V1 and V2 pool scenarios while rejecting mixed versions and M3b–M3e extensions.
2. **R2 (P2 — Worker pool-telemetry validation):** Hardened `worker/region-result.ts` (`9a53b569...`) to enforce strict `extensions` and `ConnectionPoolTelemetry` key sets, exact unique `poolId` bijection (`seenPoolIds` inside loop and `seenPoolIds.size === expectedPools.length`), legal peak/occupancy bounds (`peakInUse`/`peakConnecting <= maxConnections`, `peakWaiting <= maxWaitingRequests`), complete `endState` and `postDrainState` bounds/conservation, measured-window call conservation (`resolvedMeasured <= calls && calls - resolvedMeasured <= pd.waiting`), and non-negative monotonic `acquireWaitMs`/`leaseDurationMs` quantile & empty-sample rules (explicitly allowing null `leaseDurationMs` when `acquiredCount <= pd.unfinishedLeasesAtStop`).
3. **R3 (P2 — Pool observation budget bypass):** Wired `recordObservation` in `connection-pool.ts` (`2023fdf2...`) BEFORE every `acquireWaitSamples.push` and `leaseDurationSamples.push` (and switched terminal `finalize()` sorting to in-place to eliminate transient copy overhead), connected it in `regional-engine-v2.ts` (`de66b015...`) to shared `observations` + `guard()` (also moving root latency `observations++`/`guard()` before `.push`), and propagated remaining `maxObservations` across sides/repetitions in `simulateRegionalExperimentV2` (`Math.max(1, remainingObservations)` + post-side aggregate check, catching an initial `maxObservations: 0` -> `INVALID_INPUT` boundary bug in our own multi-rep test). Zero-pool V2 parity (`storedObservations` identical to V1) preserved.
4. **R1–R3 Regressions & Baseline-Gated Fault Evidence:** Added 3 focused Jest regressions in `connection-pool.spec.ts` (`975d2046...`; **8/8 suites, 170/170 PASS**), verified all Codex `m3a-review.cjs` / `m3a-extra.cjs` counterexamples resolved (`CreateRegionDto`/`PatchRegionDto`/`ValidateRegionDto` 200, V1 controls pass, 5/5 corruptions + `duplicateIds` rejected, failed-only `maxObservations=1` throws `BUDGET_EXCEEDED`, normal failed-only reports `storedObservations = 200`), and verified **4/4 baseline-gated R1–R3 source mutations killed by test assertion** (`M3A-R1-FAULT`, `M3A-R2-FAULT-DUP`, `M3A-R2-FAULT-CALLS`, `M3A-R3-FAULT`; `isCompileError: false`, `restoredByteIdentical: true`).

---

## 5. Assumptions & Remaining Limitations

1. **Clarifications confirmed with owner before coding:**
   - Pre-warmed `initialReadyConnections` arm `POOL_IDLE_EVICT` at `0 + idleEvictionMs` when `idleEvictionMs !== null && idleEvictionMs < end`.
   - Pool `acquireWaitMs` and `leaseDurationMs` summary quantiles (`meanMs`/`p50Ms`/`p95Ms`/`maxMs`) are exact order-statistic quantiles over measurement-window `[warmupMs, end)` samples (`null` when 0 samples).
2. **Offline scope only:** No live PostgreSQL E2E run, live browser Playwright run, Nest `dist/` build (frozen Stage 8 manifest pin preserved), deployment, or physical calibration/measurement was run.
3. **Uncalibrated model:** Connection pool profiles and telemetry are explicitly labeled uncalibrated assumptions (`productionCalibrated: false`). Physical calibration is deferred to M4 under separate owner authorization.
4. **M3b–M3e unavailable:** Circuit breakers, retry budgets, autoscaling controllers, and DNS failover remain explicitly unimplemented and rejected (`EXTENSION_NOT_IMPLEMENTED`).
5. **Review required:** M3a remains **IN PROGRESS** pending Codex's independent review and acceptance checks.
