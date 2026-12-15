# Stage 9 M3a independent review — 2026-12-08

**Verdict: CHANGES_REQUIRED — one P1 and two P2 findings.** M3a remains IN PROGRESS; M3b–M3e must not start. Stage 9 remains INCOMPLETE. Stage 8 remains COMPLETE for its frozen controlled scope, with `productionCalibrated: false`.

## Scope and verified baseline

Solo source/offline review of Antigravity's connection-pool handoff, accepted V2 contract `01863bd82a5d0d0e670b1d8343abbda896f1e2c08b03ca5a28936f9f5324eee9`, and R4 V3 addendum `ebbb50c5147cf8b3d5e3bb607fe2d0c39b685e26f1d19fe47f4d6c284b8c3192`. Reviewed schema/version/topology/admission, acquisition/setup/expiry/release/drain, integration through request DTOs and worker result validation, and editor/result integration source.

Independently verified all **25/25 submitted file pins and lengths** (20 implementation/test files, two contracts, three preserved V1/dist files). No implementation or existing test edits, subagents, live Workers, SQL, services, browser, native compilation/execution, physical calibration, commit, push, deployment or next-milestone activation occurred. Pure deterministic simulations were run in process. An initial review-claim command used the backend working directory and could not find the status document; it changed no file. The claim was then recorded at the correct absolute repository path.

## R1 — P1: public request DTOs still reject every V2 pool save

**Location:** `nest-boilerplate/nest-boilerplate/src/modules/region-lab/region.dto.ts:3`, `:12`, `:22`, `:38`.

`CreateRegionDto`, `PatchRegionDto` and `ValidateRegionDto` still use the frozen V1 `draftScenarioSchema`. The global `ZodValidationPipe` in `src/app.module.ts:88` runs these DTO schemas before the controller reaches the new versioned adapter. The engine accepts the independently constructed legal V2 pool scenario, but each actual DTO and actual `ZodValidationPipe.transform` rejects it with **400** (`expected 1`, expected V1 engine contract, unknown pool profile/node). Equivalent V1 create/patch/validate controls all pass.

**User impact:** Upgrading a draft to V2 and adding a connection pool cannot be saved or validated through the production routes. The V2 worker branch cannot be reached by the ordinary saved-draft workflow. Direct adapter tests do not cover this boundary.

**Required correction:** Connect all three DTOs to strict version-discriminated V1/V2 validation, preserving V1 and rejecting mixed versions and unsupported extensions. Add regressions through the actual request-validation boundary (and later an isolated save/reopen/run workflow); do not merely call the adapter directly.

## R2 — P2: worker validation accepts invalid and duplicate pool telemetry

**Location:** `nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-result.ts:310–360`.

The loop checks array length, finds a matching expected pool for each row, checks selected counters and post-drain connection totals, but does not require an exact unique pool-ID set or validate the complete numerical payload.

After a legitimate captured V3 result passes `validateRegionResult`, these independent corruptions are also accepted:

| Corruption | Actual validator result |
|---|---|
| Set `calls = 0` while the acquired-call counters remain nonzero | Accepted |
| Set `peakInUse = 513` for a pool capped at 16 | Accepted |
| Set `acquireWaitMs.p95Ms = -1` | Accepted |
| Delete `endState` | Accepted |
| Set `leaseDurationMs.meanMs = -50` | Accepted |
| In a valid two-pool result, replace the second pool's telemetry with a duplicate of the first pool's row | Accepted; second expected ID is missing |

The last case passes even though `connectionPools.length` still matches the expected count. `validateTelemetry` does not repair this gap. This is a defective worker-output integrity boundary, not evidence that a user can directly submit arbitrary result JSON.

**Required correction:** Validate an exact unique ID set, strict field shapes/types, nonnegative ordered distribution values and their empty-sample rules, legal occupancy/queue peaks, complete end/post-drain states, and appropriate call/connection conservation. Keep lifetime versus measured counters and unresolved-at-stop semantics explicit rather than imposing an invalid equality across differently scoped values. Add deliberate corruption regressions for every reproduced case.

## R3 — P2: retained pool observations bypass the observation budget

**Location:** `engine/v2/connection-pool.ts:142`, `:291`, `:318`, `:328`, `:364`, `:528`; `engine/v2/regional-engine-v2.ts:234`, `:1128`, `:1379`, `:1596` (paths under the backend Region Lab module).

Pool acquisition and lease samples are retained in independent arrays, copied and sorted during finalization, without participating in the engine's `observations` counter or its modeled memory estimate. That counter is incremented only for successful-root latency samples. The experiment-level aggregate uses the same incomplete count.

**Actual-source reproducer:** A legal 10 rps/10 s pool scenario, ready/max connections 16, DB service 10 ms and root deadline 5 ms, using `limits.maxObservations = 1`, completes without a budget error:

- 100 failed roots, zero successful roots;
- 100 acquired leases;
- **200 raw retained pool samples**, read from the actual resource immediately before its unchanged `finalize` method;
- reported `regional.storedObservations = 0`.

A control with successful roots and the same observation cap correctly throws `BUDGET_EXCEEDED`, confirming that the configured gate itself is active but pool observations bypass it. This bounded counterexample does not claim a default 600,000-observation production workload was executed or that the independent RSS guard is absent.

**Required correction:** Charge each retained pool sample before allocation to a shared bounded observation budget, account for it across execution sides/repetitions and memory/copy costs, or use an explicitly bounded exact distribution representation with equivalent accounting. Preserve exact quantile semantics and zero-pool parity; add failed-only and aggregate-side limit regressions.

## Independently executed checks

| Check | Result |
|---|---|
| Submitted contract/source/test/preserved pins | 25/25 exact SHA-256 and byte lengths |
| Region Lab backend Jest sweep | 8 suites, 167/167 passed |
| Web unit suite | 634/634 passed; zero skipped/failed |
| Backend TypeScript, `tsc -p tsconfig.build.json --noEmit` | Exit 0 |
| Web TypeScript, `tsc --noEmit --incremental false` | Exit 0 |
| Stage 8 `v6-cli.mjs --verify-protocol` | Verified; 17 frozen source pins, manifest `3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183`; no execution authorization activated |
| New independent boundary/corruption/budget counterexamples | R1–R3 reproduced against actual source; clean/V1/budget controls verified |

Antigravity's saved five source-mutation results were read, not independently rerun by editing application files. Green unit/typecheck results do not override the counterexamples. No live API/browser usability or new measured-accuracy acceptance is claimed.

## Reproduction and next checkpoint

Audit: `docs/audit/region-lab-stage9-m3a-codex-review-20261208/`. From the repository root:

```powershell
node docs/audit/region-lab-stage9-m3a-codex-review-20261208/m3a-review.cjs "$env:TEMP\stressforge-m3a-rerepro.json"
```

The reproducer intentionally loads the real source and reads the task's existing fixture builders; it changes no implementation/test file and writes only the supplied output path. Its runtime-only `finalize` wrapper observes sample lengths and delegates unchanged. Exit 0 means the reproducer ran; inspect the JSON for the demonstrated failures, not an acceptance verdict.

Next: Antigravity correct R1–R3, add focused regressions and fault checks, refresh exact file pins/evidence, then return for narrow Codex re-review. Preserve prior M2 and Stage 8 evidence. No M3a closure or M3b start yet. Review artifacts and shared-status updates remain uncommitted; review claim released.
