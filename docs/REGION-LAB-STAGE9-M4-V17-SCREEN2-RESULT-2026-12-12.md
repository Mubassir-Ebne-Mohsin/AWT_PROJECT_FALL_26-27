# V17 screen2 — dispatch failure and polling-budget diagnosis

Date: 2026-12-12 (Asia/Dhaka). Status: FAILED_OR_INCOMPLETE. M4ACTIVE; Stage9INCOMPLETE. The attempt is consumed; no retry is authorized.

## Verified result

Seven cells passed (six lifecycle controls and power30). HTTP completed2,000 verified successful responses, no late responses or early sends, and verified resource cleanup, but dispatch p99=14.9536ms exceeds5ms. Maximum15.7694ms passes50ms; response p50=0.4354ms. The six overhead cells were not executed, so runtime/load qualification remains open.

RAM minimum2244.62109375MiB passed2048MiB across636 resource observations; all56 recorded power queries were online. The recorded host failure is CELL_FAILED:http-2000, not RESOURCE_GATE. More RAM alone does not explain or correct this completed HTTP timing failure.

## New diagnostic evidence

The raw, digest-bound HTTP summary records immediatePolls=10,000,000, exactly the pinned global ceiling; callbacks=10,002,284; fallbackWakeups=563; peakActive=4; active=0 and closed=true. The driver therefore exhausted its declared global polling allowance and did use timer fallback. This is evidence of a limitation in the proposed wake-up strategy, not permission to remove its finite bounds or alter acceptance thresholds.

For roots scheduled during the first11 seconds, every lag was below1.2ms. The first lag over5ms was q1156, scheduled11560ms and sent11570.4141ms. Later one-second groups contain62–67 late roots per100. This transition is consistent with exhaustion/fallback, but the summary has no timestamp for the exact budget transition and no per-fallback timeline. It cannot prove every late root was caused by fallback, establish a Windows timer-resolution cause, or measure CPU overhead. The early segment does not count as an acceptance pass.

The new short injected tests established bounds/cancellation/guards but did not establish full-duration feasibility at the observed native callback rate. A full-duration/high-callback-rate regression is required before proposing another driver. Simply repeating this unchanged screen is not the next engineering action.

## Verification and containment

Verified307 packet pins, all37 saved manifest-listed artifact hashes, packet/active-receipt/registration/attempt/manual-marker lineage, all8 terminal journals, all8 raw capture replays and exact recomputed evaluations. Both HTTP failure and missing overhead cells remain recorded. Every executed cell has verified zero-active-process Job closure, root exit, joined shim/readers, no pending RPC/timers/subscriptions and no cleanup faults. These are owned-Job proofs, not a global process inventory.

The single owner invocation/attempt is consumed1/1. Frozen all14-cell verification cannot accept this incomplete screen. No source/test/receipt/artifact or threshold was changed; no new native/helper/preflight/measurement, retry, rebuild, app/service operation, commit or push occurred.

## Next engineering task

Design an additive bounded wake-up strategy whose declared budget covers the whole20-second dispatch period and22-second measurement window under sustained high callback rates. Evaluate efficient shared scheduling or another explicitly bounded method rather than assuming an arbitrarily large poll count is adequate. Add deterministic full-duration/budget-transition regressions and deliberate-fault checks, preserving actual timestamps, deadlines, all prior cases/evidence and5ms/50ms/overhead gates. Add sufficient transition diagnostics to distinguish fallback from other delays without silently changing the A/B observer workload. Source-only verification precedes a fresh exact proposal and separate owner authorization for any new physical attempt.

No physical precision or CPU feasibility claim is made. Numerical acceptance and real-backend workflows remain pending after runtime qualification, followed by M5–M7. Acceptance=false and productionCalibrated=false.

Audit: docs/audit/region-lab-stage9-m4-v17-screen2-result-20261212/. Review is uncommitted; claim released.
