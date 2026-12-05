# Region Lab v4 measured result — 2026-11-29

Run: stage8-v4-20261129-125605. Overall FAIL; acceptance=false; productionCalibrated=false. The single measured-attempt authorization has been consumed. No retry has been executed or authorized.

## Completion and evidence

All112 planned cells completed:8 operational pilots,8 fitting exposures,42 heldout cells and54 saturation cells. Every collection passed its operational validity checks. No fatal stop occurred; fixed60s cooldown completed;8 fitting profiles and the derived validation plan were frozen before validation.

Streamed byte verification checked323 references:112 raw files,96 predictions,112 initial/derived plans,fit/derived manifests and registration. Current source/runtime and registered v4 approval match frozen registration. No model rerun or refitting was needed for this review. Owned PostgreSQL shut down cleanly at13:57:40 local time; no listener on55469 was observed afterward.

## Accuracy outcome

| Check | Pass | Fail | Inconclusive |
| --- | ---: | ---: | ---: |
| Individual heldout numerical comparisons |29|9|4|
| Required saturation-gate entries |10|0|8|
| Required outage-phase gate entries |6|0|0|

Saturation-gate entries are reported per heldout comparison and reuse their family/seed ladders; they are not18 independent campaigns. Passing individual numerical comparisons does not override an inconclusive associated saturation gate. One valid numerical failure is sufficient for overall FAIL.

The9 failed heldout comparisons comprise2 replica high-load repetitions,3 pool low-load repetitions,3 pool high-load repetitions and1 cache high-load repetition. Examples:

- Pool low-load p95 measured40.53/44.48/44.05ms versus predicted51.05/61.97/65.10ms across the three repetitions, outside the original tolerance.
- Pool high-load measured completion-window throughput1.43/0.70/0.77rps versus predicted0. These low-success cases also lack sufficient percentile evidence.
- Cache high-load seed1103 measured p95 about0.332ms versus predicted613.726ms, and error ratio about19.772% versus15.056%.

The4 inconclusive numerical comparisons are three overloaded single-service repetitions and one overloaded replica repetition; successful latency samples were missing/insufficient. These facts do not justify changing sample floors, thresholds or measured records. Further diagnosis is required before identifying a numerical/fixture cause.

## Meaning and next step

The repaired transport allowed the entire campaign to complete with valid collections, unlike the earlier v3 pilot stop. That establishes progress in operational collection, not calibration accuracy. Stage8 acceptance remains incomplete.

Next is read-only diagnosis of the valid prediction/physical discrepancies and insufficient-sample/saturation evidence. Preserve all failed/inconclusive cases, predeclared tolerances, source snapshots and measured files. A repair or method revision needs review before a newly authorized fresh attempt; do not rerun the launcher blindly. No code, protocol, OS/user-service settings, thresholds or saved measured artifacts were changed during this review. No commit/push or deployment was performed.

Detailed frozen checks: calibration/region-lab/runs/stage8-v4-20261129-125605/report.json. Review: docs/audit/region-lab-calibration-2026-11-28/stage8-v4-20261129-125605-review.json.
