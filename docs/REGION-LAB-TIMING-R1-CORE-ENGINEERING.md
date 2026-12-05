# Timing feasibility r1: deterministic engineering core

2026-11-29. Owner approved exact packet d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a for engineering only. This checkpoint completes the first sequential engineering task, not the full probe harness or Stage8.

## Implemented

- timing-r1-core.mjs: exact packet byte pin,9 paired Poisson plans with fresh seed9103, immutable plan validation, engineering/physical permission separation, strict resource thresholds, signed nearest-rank distributions and full/observation timing checks. Dispatch-only summaries explicitly cannot assert cell validity: classifier requires separate explicit lifecycle/resource/source flags for all9 cells. Missing cells/evidence remain inconclusive. No classification permits acceptance/productionCalibrated/stage8Complete true.
- timing-r1-timers.mjs: injected monotonic clock/timer interfaces, traced arm/callback/cancellation observations, fixed deadlines for dispatch/expiry/end, fractional initial delays and rounded positive rearms,128-rearm cutoff, cancellation including zero-valued handles, backward/nonfinite clock refusal, and bounded serialized trace ledger. Ledger byte accounting covers its serialized record array only; future whole-cell serializer must enforce the full raw64MiB cap including surrounding metadata. Timer core starts no worker, process, sampler or physical workload.
- approval.timing-feasibility-r1.json: records exact engineering approval; measurementExecution is deferred, attemptsAuthorized0. No physical receipt, registration, run folder or consumed attempt exists for this proposal.

## Verification

16 new synthetic tests pass. Five deliberate source faults in disposable in-memory modules are caught with AssertionError: allowing early callbacks, removing rearm cap, failing to cancel handle0, allowing backward clocks and removing trace budget. Three ESM files pass syntax and scoped lint.10 registered diagnostic source hashes,22 measured artifact hashes and prior reviewed candidate hashes unchanged. Approved packet bytes unchanged. No old tests edited, no numerical engine change or old-data fitting.

The first fault-run caught a test-clarity issue: removing backward-clock detection caused a TypeError while the new test dereferenced an absent error. An explicit error-count assertion was added before dereferencing, preserving the original strict CLOCK assertion. Reproducible rerun catches the intended assertion. No implementation gate was relaxed.

Audit: docs/audit/region-lab-calibration-2026-11-28/timing-r1-core-engineering-checks.json. Reproduce from repository: node docs/audit/region-lab-calibration-2026-11-28/check-timing-r1-core.cjs <absolute-repository-path>. Runner writes its result exclusively; use an isolated output adjustment for a later review rather than overwriting historical evidence.

## Remaining engineering, already in approved scope

1. Dedicated owned host-sampler adapter preserving declared workload and tracking/cleaning power-query children; injected child tests first.
2. Resource and echo worker/RPC integration, with common monitoring in every mode and strict capture-freshness evidence.
3. Whole-cell collector/lifecycle/resource validator linking root/timer/resource/worker evidence; fail-stop/late/error behavior and cleanup.
4. Explicit source manifest, exclusive registration/consumption ledger, bounded campaign/CLI, final integration and fault checks. Keep physical guard closed until separate authorization.

These are not claimed complete by passing timer-core tests. In particular no actual PowerShell query, Node worker, host timing probe, SQL or OS change occurred in this checkpoint. Read-only Antigravity occupied-CPU review remains separate. All files local/uncommitted; no commit/push. No new approval needed to continue the remaining engineering; physical measurements still require separate authorization.
