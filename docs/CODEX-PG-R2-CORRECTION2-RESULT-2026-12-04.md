# PostgreSQL corrected diagnostic result — 2026-12-04

**INCONCLUSIVE. Single authorized attempt CONSUMED. Do not rerun.** Saved-run verification passed all24artifacts; this verifies integrity, not diagnostic success. First cell executed but failed pool event lineage. Remaining17cells were not executed, as required by stop-on-invalid policy.

## Cause supported by retained evidence

The frozen pool acquire listener in calibration/region-lab/lib/pg-stability-pool.mjs records info.acquiredAt using this.clock(), then event('acquire',client) reads this.clock() again. The query record stores the first timestamp; the emitted acquire event stores the second. The validator in pg-stability-core.mjs requires exact equality. The physical raw has 605 lineage mismatches across 605 query records. Example root0: record 20578.7903 ms versus event 20578.7981 ms (delta 0.007799999999406282 ms).

A non-native EventEmitter/monotonically advancing fake-clock reproduction confirmed info.acquiredAt=1, emitted acquisition event at=2. This supports a timestamp instrumentation defect; it is not a PostgreSQL authentication or RAM failure. Do not fix it by loosening lineage checks or fitting from this invalid cell.

The report additionally says sourceStable:false/PG_R2_SOURCE_DRIFT. All49currentpins verify unchanged. Source inspection shows abort cleanup fences the binding, then the final source check rejects the fenced state. Thus this report flag does not establish a source-file edit; cancellation and byte-integrity status need separating in a future version.

## Resource and cleanup outcome

Preflight valid, AC Online,12logicalCPUs,3353MiBavailableRAM. First-cell native runtime proof valid. Owned PostgreSQL cleanup reports stopped:true/listenerAbsent:true; abort cleanup reports no owned resources. Read-only process inspection found no matching diagnostic runner/helper/broker/pacer or owned PostgreSQL process, and no listener at127.0.0.1:55470. No repeat measurement or source modification occurred during this review.

Evidence: calibration/region-lab/pg-stability-runs/pg-stability-r2-20261203-correction2/. Audit: docs/audit/region-lab-calibration-2026-11-28/pg-r2-correction2-result-20261204/verified-result.json. Original raw, report, manifest, receipt and consumed ledger preserved unchanged.

Next source-only work: additive pool instrumentation that uses one acquisition timestamp for both the event and query record; regressions with an advancing clock and real event ordering; separate cancellation fencing from actual pin-drift reporting. Refresh the complete worker/runtime closure and proposal, independently review, then obtain separate exact authorization before another physical experiment. Do not reset the consumed ledger or reinterpret the invalid evidence as a successful run.

M3 remains ACTIVE; accepted V3timing screen unchanged. M4 WAITING; Stage8 INCOMPLETE. Full simulator accuracy remains29passed,9failed,4inconclusiveof42. This result review/audit/shared-doc update is uncommitted.
