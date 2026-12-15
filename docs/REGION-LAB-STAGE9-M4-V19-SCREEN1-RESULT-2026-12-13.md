# V19 screen1: consumed, stopped by RAM eligibility

2026-12-13, Asia/Dhaka. Result review COMPLETE. **FAILED_OR_INCOMPLETE; runtimeQualified:false.** M4 ACTIVE; Stage 9 INCOMPLETE.

The owner ran the separately authorized standalone PowerShell launcher once. Packet 3c8aa81c2470ea80c8dcb7edda927cf4d6b5175e787fc8d02fdb059af4a69296 remains exact; all 370 pins verify. The saved one-attempt ledger is consumed. No retry, fresh receipt or new screen was created during this review.

## Cause and sequence

The saved host trace begins at 2,366.69 MiB available RAM. During control-stall, at parent timestamp 4,173.089 ms, available memory fell to **2,042.74609375 MiB**, **5.25390625 MiB below the unchanged 2,048 MiB gate**. CPUs remained 12 and all five recorded power proofs reported Online. The host gate latched RESOURCE_GATE and cancelled the active cell; the second cell reason is HOST_INVALID. Its CONTROL_OUTCOME_OR_CLOSURE failure is consistent with the cancellation replacing the deliberate-stall outcome. Memory subsequently recovered to 2,172.21 MiB, which does not erase the invalid observation.

Only two of 14 cells executed. control-healthy passed. control-stall failed its qualification outcome after the resource abort. The remaining 12 cells, including HTTP and signed overhead pairs, were not collected. This run therefore cannot qualify the V19 persistence/replay correction or establish a complete-suite memory budget. The trace does not identify the process responsible for the RAM dip; working-set/commit attribution must not be inferred from host free memory alone.

## Evidence checked

- 14 saved manifest file hashes and 10 durable monitoring-journal write hashes/lengths verify.
- Packet, registration, active receipt, attempt and two per-case intent/profile lineages match.
- Both saved terminal journals match their final cell payloads before the terminalPersisted flag.
- Both raw physical captures replay under V19; recomputed cell evaluations equal the saved evaluations.
- Both saved cleanup proofs are verified: activeProcesses 0, root exited, readers joined and scope closed. Both shim process/stream joins completed with exit 0, no join faults, and terminal persistence succeeded. This is saved evidence about those owned process trees, not a current whole-machine process census.
- Maximum observed resource-sample gap over this short trace is 460.95 ms. This short partial run does not establish full monitoring coverage or fix the historical large-artifact gap.
- The strict complete-run verifier correctly rejects with WORKLOAD_MANIFEST_MISSING because mandatory case artifacts/intents are absent. Partial evidence is preserved and is not promoted to successful qualification.

See result-verification.json and verify-result.mjs under docs/audit/s9-m4-v19-screen1-result-20261213. All original run files are preserved byte-for-byte and included in the audit inventory. Source/native code and thresholds are unchanged. No host queries, native workload, physical retry, app/service change, commit or push occurred in this review. Work is uncommitted; claim released.

## Next work

Do not rerun this launcher or reuse the consumed receipt. Investigate peak-demand attribution and the startup/helper memory path before preparing another execution packet. A source-only memory-budget review can reuse the saved diagnostic and raw lifecycle observations; if per-process measurements are still needed, prepare a bounded diagnostic with separate execution authorization. Any proposed low-memory qualification profile needs an explicit evidence-based review and owner approval. No gate is lowered here, and another identical attempt is not the corrective action established by this evidence.
