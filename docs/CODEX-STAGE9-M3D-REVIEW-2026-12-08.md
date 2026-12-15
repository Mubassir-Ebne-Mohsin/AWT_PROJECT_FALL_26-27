# Stage 9 M3d source/offline review and R1 correction — 2026-12-08

**Result: R1 (P2) reproduced and corrected; source/offline correction verified. Independent acceptance remains pending.** Codex performed this separate solo review pass after authoring M3d. No subagents or second reviewer were used; this report does not satisfy a requirement for independent authorship. M3d remains IN PROGRESS; Stage 9 INCOMPLETE. Stage 8 remains COMPLETE for its declared controlled scope and `productionCalibrated: false` is unchanged.

## Finding R1 — impossible autoscaling telemetry accepted

The submitted worker validation checked shapes and several upper bounds but did not connect lifecycle counters to recorded events, scheduled evaluations or available replica/call populations. A valid 10-second fixture with one initial application replica and maximum four replicas continued to validate after independently replacing `replicasReady`, `replicasDrainedClean`, `replicasForceTerminated` or `callsAbortedOnForceDrain` with **2,000,000**. It also accepted zero evaluations after zeroing decision/start counters, or a maximum READY count of zero despite positive READY timeline entries.

All six corruptions were accepted by the exact submitted source. The unchanged valid run validated first. Such impossible values could be retained and presented in results/reports as legitimate worker output. See `docs/audit/region-lab-stage9-m3d-review-20261208/original-review.json` for original telemetry, each complete corrupted record, submitted source hashes and preserved audit hashes. The original reproducer is retained beside it; no original audit artifacts were edited.

## Correction

Only these two implementation/test files changed from the 30-pin submitted/preservation inventory:

- `nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-result.ts` — additions beginning near line 887.
- `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/autoscale-controller.spec.ts` — additive R1 regression beginning near line 76; all previous assertions retained.

The validator now requires the exact count of periodic evaluations within `[warmup,end)`, the identity `retainedTimelineRows + droppedRows = evaluations + readyTransitions + cleanTerminations + forceTerminations`, conservative warmup-aware readiness/termination population bounds, forced-abort counts no larger than forced replicas times per-replica active/queued capacity, and READY timeline values within reported extrema. Initial READY extrema are cross-checked when warmup is zero. Timelines omitted for byte budget retain the same conservation identity through the dropped count. Limits, workload semantics and the numerical engine are unchanged.

## Verification

| Check | Result |
|---|---|
| Original six corruptions after correction | All six rejected |
| Valid matrix | 24/24 scenarios, 36 sides validate; warmup 0/2 seconds, startup 0/1/30 seconds, initial replicas 1/3, baseline/paired outage |
| New R1 regression | Passes; covers six counterexamples, tight readiness/evaluation/row corruptions, warmup carry, omitted and 32-entry truncated timelines |
| Backend regression suite | 11 suites, 199/199 tests pass |
| Backend no-emit typecheck | Exit 0 |
| Two-file lint, zero warnings | Exit 0 |
| Deliberate syntax-valid in-memory faults | 9/9 detected after passing baseline, including three new validation faults |
| Submitted pins | Exactly two expected changes; 28/30 unchanged |
| Original M3d audit artifacts | 15/15 hashes unchanged |
| Stage 8 frozen protocol | Verified, 17 sources; manifest `3cefca0d...` |

The three new faults disable exact evaluation counting, timeline conservation and forced-abort capacity validation. Each causes an actual regression assertion to fail. The six earlier lifecycle/resource faults still fail their assertions. Mutations occur only in the isolated loader; no implementation/test files are temporarily rewritten.

Frontend sources are unchanged; the previous 645/645 web suite and frontend typecheck/lint evidence is preserved rather than rerun. No browser, live services, SQL, real worker/native/physical experiment, production build, receipt activation, commit or push was performed. All task changes remain uncommitted. Review/correction claims are released.

## Next checkpoint

An independent reviewer should review the original 23-file M3d implementation inventory together with the two corrected files and updated evidence, emphasizing lifecycle semantics and result invariants. This report records a verified author correction, not independent M3d acceptance. M3e has not started. Later controlled, browser/accessibility, security/reliability and release gates remain in Stage 9.

Reproduce the correction checks from the repository root in PowerShell:

```powershell
$env:M3D_CORRECTION = '1'
node docs/audit/region-lab-stage9-m3d-review-20261208/recheck.cjs "$env:TEMP/m3d-r1-recheck.json"
node docs/audit/region-lab-stage9-m3d-review-20261208/faults.cjs "$env:TEMP/m3d-r1-faults.json"
```
