# R3 PostgreSQL diagnostic result — 2026-12-04

**All18cells completed and operationally valid. Statistical result: stationary_distribution_not_supported. Single attempt CONSUMED; do not rerun.**

Official offline verification passed all41manifest-listed artifacts (plus the manifest itself), recomputing all18cell summaries and analysis against the exact R3 packet/receipt/ledger chain.64pins match, sourceStable:true, issues:[], all18native runtime proofs valid. No timestamp-lineage or collection failure remains in this run.

## What the measurements show

There are **26failed comparisons out of72** under unchanged descriptive stability limits, plus **24dependence flags across10cells**. The latter counts global and per-connection sequence checks, not24additional failed cells. These are valid negative findings about the proposed fixed/independent timing assumption, not a broken collection or license to discard runs.

| Query | Offered RPS | Per-cell mean query elapsed range across3seeds(ms) | Per-cell p95 range(ms) |
|---|---:|---:|---:|
| sleep | 40 | 17.9739–18.2531 | 25.6180–25.9549 |
| sleep | 80 | 16.9634–17.1278 | 25.1225–25.6709 |
| sleep | 220 | 15.8576–15.8650 | 16.6148–16.6666 |
| control | 40 | 0.6685–0.7110 | 1.0623–1.1215 |
| control | 80 | 0.5461–0.5525 | 0.8641–0.9283 |
| control | 220 | 0.3472–0.3856 | 0.5888–0.6548 |

These are ranges of per-cell statistics, not pooled percentiles or whole-application latency. The sleep workload is SELECT pg_sleep(0.01); control is SELECT1. Acquisition/checkout, query execution and connection-held spans are retained separately in the raw/summaries and audit. Observed variation supports rejecting one unqualified stationary service distribution across this workload/load range; it does not establish a universal PostgreSQL performance law or identify one OS/server mechanism as the cause.

## Cleanup and preservation

Preflight passed AC Online,12logicalCPUs and3570.90MiBavailableRAM. Owned cluster cleanup reports stopped:true/listenerAbsent:true. Read-only process inspection found no matching diagnostic runner/helper/broker/pacer or owned R3 PostgreSQL process and no port55470listener. Consumed R2 evidence and all frozen source/binary pins remain preserved.

Original evidence: calibration/region-lab/pg-stability-runs/pg-stability-r3-20261204-timestamp1/. Exclusive review audit: docs/audit/region-lab-calibration-2026-11-28/pg-r3-result-20261204/verified-result.json. No original raw/report/manifest/receipt/ledger or source/model was changed during this result review. No repeated physical collection, rebuild, threshold change or new activation occurred.

## Next decision

Obtain independent read-only acceptance review of the saved measured evidence, then record a representation decision for load-dependent and serially dependent service behavior. Do not fit a single fixed mean/distribution from these results, weaken the stability rules, cherry-pick seeds or rerun until the stationarity screen passes. A valid negative diagnostic can inform the model; its classification must remain intact.

M3remains ACTIVE pending independent evidence acceptance and measurement/representation decision. The accepted V3timing screen remains complete. M4still needs separately approved evidence-backed model corrections and a fresh fitting/held-out accuracy campaign; no M4 work was started. Stage8 INCOMPLETE; latest full simulator accuracy remains29passed,9failed,4inconclusiveof42.

Audit/report/shared-status changes are uncommitted. Claim released.
