# S8-M4 isolated occupancy reference — 2026-12-04

Status: **source-only implementation independently accepted**. This completes the first isolated engineering task under M4, not M4 or Stage 8. M0–M3 remain complete. Historical accuracy remains 29 pass / 9 fail / 4 inconclusive of 42.

## Changes

- New pure module: calibration/region-lab/lib/m4-occupancy-v1.mjs.
- New focused suite: calibration/region-lab/test/m4-occupancy-v1.test.mjs.
- Contract: docs/REGION-LAB-M4-METHOD-CONTRACTS-2026-12-04.md.

simulateOccupiedPool({slots,jobs,resourceId}) produces deterministic, fully drained synthetic admitted-work spans and immutable client terminal records. It uses FIFO input order (stable for equal enqueues), earliest available slot with deterministic index ties, and complete dispatch→processing→completion messaging→release occupancy. Response-only delay leaves resources available. Explicit release-before-call and hold-through-call policies account for downstream work exactly once. Failed jobs retain their occupied lifetime and skip downstream calls; a client timeout never cancels admitted work. Response equal to deadline is explicitly a timeout.

accountOccupancySpan(span) validates synthetic origin/comparable clock, finite ordered endpoints and identities, then partitions queue wait separately from occupancy. verifyOccupancyTrace(spans) rejects duplicate resource/job identities and overlapping nonempty same-slot half-open spans. Separate slots remain independent; touching boundaries and zero-width intervals are legal.

Every job requires explicit phase durations, work outcome and downstream policy. Limits: at most10,000 jobs,1–64 slots, each duration0–60,000ms, timeout>0 and≤60,000ms, finite timestamp horizon≤1e9ms. Invalid/nonfinite/inverted/missing data fails closed. Inputs are not mutated.

## Verification

17/17 focused Node tests passed initially and after mutation checks. Independent read-only reviewer Banach reran17/17 and returned ACCEPTED_SOURCE_ONLY with0blockingfindings.

12 actual-source mutations were each detected by this suite: omitted completion occupancy, duplicate overhead, release at client deadline, serialize independent slots, late-success relabeling, wrong deadline equality, hold response-return delay in worker, drop held downstream, hold released downstream, allow same-slot overlap, accept foreign clocks, and run downstream after failed work. Mutants ran through isolated temporary data-URL imports, not by editing original sources. Baseline and restored sources passed; original source hash unchanged. Two syntax checks passed. There were no initial implementation test failures; audit preparation from the preceding contract task is separately retained there.

Preservation: five prior baseline evidence/protocol/ledger hashes unchanged; official offline R3 packet verifier passed64sourcepins (measurementAuthorized:false,nativeExecuted:false). No normal backend/web/runtime imports the module; only the new suite imports it. Existing frozen tests and sources were not modified. No commit or push.

Reproduce the synthetic suite from the repository root:

    node --max-old-space-size=192 --test calibration/region-lab/test/m4-occupancy-v1.test.mjs

Audit: docs/audit/region-lab-calibration-2026-11-28/m4-occupancy-20261204/ contains mutation-results.json, source-hashed independent-review.json, preservation.json, checkpoint.json and the isolated mutation runner.

## Limits and next task

This module is an analytical reference for already-admitted work, not a physical worker, queue admission/overload model, OS scheduler, fitting pipeline, watchdog/drain implementation, or production engine. It samples no distributions and reads no measured data. All clocks are explicitly synthetic; no unknown worker clock translation is accepted. Deterministic tests do not demonstrate calibrated accuracy or empirical independence. No native binary, PostgreSQL cluster, measurement, fitting, registration/receipt activation, public engine or profile change occurred.

Next authorized source-only task: fresh-fitting identity/clock/span lineage and nested observation-residual validation, in an additive private module with missing/duplicate/inverted span and double-counting regressions. That task does not authorize data collection or fitting activation. PostgreSQL remains UNSUPPORTED_STATIONARY_MAPPING_REFUSE_FITTING; an exact alternative method is still unresolved and blocks the future required campaign. M4 remains ACTIVE; Stage8 INCOMPLETE.
