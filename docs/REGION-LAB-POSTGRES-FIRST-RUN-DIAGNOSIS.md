# PostgreSQL diagnostic: first measured run diagnosis

2026-11-29. Run: pg-stability-20261129-ready. Evidence-only review; no new measurement, SQL, fitting, protocol or registered source changes.

## Findings

All 22 stored manifest hashes verify. The first cell completed all 605 scheduled requests and SQL jobs successfully. The report is nevertheless correctly inconclusive because three validity checks fail; remaining 17 cells were not executed. Cleanup reports owned PostgreSQL stopped and listener absent. One authorized attempt is consumed.

1. **Early dispatch, mislabeled as unsent/expired.** 49 requests were sent before their scheduled time (earliest 1.5997 ms early). None was actually unsent or expired. The collector schedules fractional timer delays and sends on callback without rechecking whether the scheduled instant has arrived. Early callback behavior therefore violates the existing no-early-send rule. The failure label combines multiple conditions and is misleading here. Correct future collection by rechecking the monotonic deadline and rearming when early, preserving the immutable arrival plan. Never clamp saved times or relax validation.
2. **Acquire timestamp double sampling.** All 605 queries have exactly one matching acquire event, but its timestamp differs from the query acquisition timestamp by 0.0001–0.0102 ms. The acquire handler assigns acquiredAt from clock(), then event() calls clock() again. The validator requires these to match exactly. Record the same single acquisition-boundary observation in both representations in future code. All release-event joins are valid. Do not retrofit the old raw data or disable identity checks.
3. **Dispatch lateness independently exceeds the gate.** p99 14.7867 ms exceeds the approved 5 ms; maximum 15.4530 ms remains below the 50 ms maximum. This independently invalidates the cell even if the two defects are fixed. Timer resolution, event-loop wakeup and host scheduling are plausible contributors, but this trace cannot isolate their cause. Investigate with deterministic early/late timer fixtures first; do not claim the two fixes will guarantee a valid physical run. No busy-spin scheduler, OS tuning or gate change is authorized by this diagnosis.

## Resources and limits

Preflight RAM was 2531.11 MiB; observed cell samples ranged from 2378.42 to 2661.19 MiB. This attempt was not invalidated for RAM. collectorFailure is null because the collector only aborts immediately for delays above 50 ms; post-collection validation separately enforces p99 <= 5 ms. Those two mechanisms are consistent.

The existing synthetic fixtures missed the real-world boundaries: injected exact-time scheduling does not exercise early callbacks, and fake pool clocks did not expose distinct adjacent readings. Future regression fixtures should use fractional deadlines, early callbacks, an advancing monotonic pool clock, and late dispatch above the unchanged p99 gate. Preserve all existing assertions. A deliberate regression should make each new check fail.

## Next sequential task

Prepare and verify a corrected engineering candidate with single-observation acquisition timestamps and deadline-aware dispatch, plus those boundary regressions. Registered source hashes must remain frozen: use a separate candidate/version and preserve the consumed run. Determine whether the changes require a revised exact methodology packet before activation. Any new measured campaign needs a fresh reviewed source registration and separate explicit authorization; no best-of retry. This diagnostic neither establishes PostgreSQL stationarity nor calibrates Region Lab. Stage 8 remains incomplete.

Audit: docs/audit/region-lab-calibration-2026-11-28/pg-stability-first-run-diagnosis.json. No commit or push.
