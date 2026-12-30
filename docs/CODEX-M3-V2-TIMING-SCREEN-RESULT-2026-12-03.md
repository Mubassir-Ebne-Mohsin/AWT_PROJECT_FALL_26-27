# M3 V2 physical timing screen result — 2026-12-03

**Verified result: timing_not_demonstrated. The single authorized attempt is CONSUMED. Do not rerun.**

All nine physical cells executed and were operationally valid. Their detailed cleanup validation passed. Embedded preflight passed with AC Online, 12 logical CPUs and 2392.79 MiB free RAM. Offline saved-run verification passed all 22 artifact files against the exact V2 package and authorization chain.

However, all nine cells failed the unchanged p99 send-lateness target. Observation p99 ranged from 15.029 to 15.937 ms, above the required <=5 ms. Largest full-cell send lateness was 24.159 ms, within <=50 ms. A valid collection is not a timing acceptance pass.

| Mode | RPS | Observation p99 ms | Full maximum ms | Timing pass |
|---|---:|---:|---:|---|
| baseline | 40 | 15.937 | 24.159 | No |
| monitoring | 80 | 15.912 | 18.947 | No |
| messaging | 220 | 15.029 | 17.709 | No |
| baseline | 80 | 15.813 | 16.535 | No |
| monitoring | 220 | 15.805 | 17.399 | No |
| messaging | 40 | 15.639 | 16.147 | No |
| baseline | 220 | 15.931 | 16.597 | No |
| monitoring | 40 | 15.925 | 17.054 | No |
| messaging | 80 | 15.534 | 17.550 | No |

Original evidence: calibration/region-lab/timing-feasibility-runs/timing-r2-m3-20261203-cleanup2-screen1/. Audit: docs/audit/region-lab-calibration-2026-11-28/codex-m3-v2-screen-result-20261203/verified-result.json. No original artifact, receipt, ledger or source was modified during this review. Read-only process inspection found no remaining matching runner/helper/broker process. No automatic retry, rebuild, threshold change or 18-cell diagnostic occurred.

Next: source-only diagnosis of the retained dispatch/timer traces to determine the cause of the approximately 15–16 ms p99 lateness. The distribution alone does not establish a root cause. Any correction needs targeted regressions, a fresh reviewed packet and separate owner authorization before another physical experiment. Preserve this failed timing evidence and consumed global ledger.

S8-M3 remains ACTIVE, S8-M4 WAITING, Stage8 INCOMPLETE. Simulator accuracy is unchanged:29 passed,9 failed,4 inconclusive of42. Audit/report/shared status changes are uncommitted.
