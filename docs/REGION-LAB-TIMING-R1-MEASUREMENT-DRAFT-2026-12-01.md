# Nine-cell measurement package: preparation draft

2026-12-01. Prepared while Antigravity's independent V4 integration review is active. Draft SHA256: 020c8430d6af2fa58d2e10de8e46e9d2654e4c372f17627a2c4d0f0ee582b298. JSON: docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-measurement-draft-20261201.json.

This document and JSON are preparation artifacts, not approval receipts, final run registrations or permission to execute. No run ID is selected. Source pins are provisional. Do not approve or execute this draft while review findings remain unresolved.

## Prepared and checked

-29 candidate source pins match the readiness snapshot. All nine deterministic plan hashes match; original seed9103, cell order and traffic remain intact.
-151 seconds of scheduled work remains unchanged:3s warmup,10s observation,2s drain per cell and2s between cells. Startup, monitoring and cleanup overhead can add wall-clock time. The existing campaign watchdog remains300000ms.
-Original limits and analysis copied directly from the timing protocol, not rewritten: pre-run memory2048MiB, during-run1536MiB, at least4 logical CPUs, p99 dispatch5ms for full/observation cohorts, maximum50ms and shared cleanup5000ms. All other original resource/power/identity/bounds gates remain included in the JSON.
-Current receipt is deferred, zero attempts authorized and unconsumed. No authoritative timing attempt ledger exists. No physical preflight or measurement was performed.

## Cell order

| Position | Mode | RPS | Seed | Scheduled roots |
|---|---|---:|---:|---:|
| 1 | baseline | 40 | 9103 | 519 |
| 2 | monitoring | 80 | 9103 | 1063 |
| 3 | messaging | 220 | 9103 | 2819 |
| 4 | baseline | 80 | 9103 | 1063 |
| 5 | monitoring | 220 | 9103 | 2819 |
| 6 | messaging | 40 | 9103 | 519 |
| 7 | baseline | 220 | 9103 | 2819 |
| 8 | monitoring | 40 | 9103 | 519 |
| 9 | messaging | 80 | 9103 | 1063 |

## Readiness dependencies

Antigravity owns independent review outputs. Codex has not altered canonical sources or that agent's evidence. The review must be received and assessed; blocking findings repaired and reverified before finalizing source pins or requesting exact measurement approval. Any material method change must receive prospective review/approval. After that, refresh this package in a new version; retain this draft and all earlier evidence.

The current runner consumes the physical attempt after preflight passes and registration is written, via an exclusive ledger before cell collection. Registration/ledger exception handling must be included in review before activation. There is no permission to reset a ledger, reuse a consumed attempt, rerun failures automatically or treat missing data as passing.

Owner measurement authorization is a later explicit step covering the final reviewed package, preflight and one campaign. Only then may resource/power eligibility be checked through the physical path. Stop if the unchanged gates fail. Preserve failures, unexecuted cells and partial evidence. No threshold relaxation, silent refit or retroactive evidence editing.

## Current outcome

Preparation task completed as far as independent review allows. Await the review before finalizing the executable package. Receipt bytes and ledger state were checked unchanged after creation. Stage8 incomplete; simulator accuracy has not been established. All draft artifacts local/uncommitted; no code changes, native workload, SQL, commit or push.
