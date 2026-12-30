# Region Lab v4 bounded transport proposal

**Execution update — 2026-11-29:** One fresh v4 measured attempt is now authorized and unused. RAM preflight refuses (521MiB available;2048MiB required); no registration, services or traffic started. See [standalone readiness and command](REGION-LAB-V4-RUN-READINESS.md). Earlier engineering-only deferral statements below describe the prior verification checkpoint.

**Current status — 2026-11-29:** Exact v4 engineering approved and verified with244 tooling checks. Bounded transport, fitting/campaign/analysis/CLI integration and deferred launcher are implemented; measurements remain deferred and no v4 run exists. See [v4 integration evidence](REGION-LAB-V4-INTEGRATION.md). Earlier proposal-only and v3 execution statements below are historical.

2026-11-29: readiness review complete, method proposal only. V4 is not implemented, approved, loaded or measured. Prior v3 authorization is consumed; no automatic rerun.

Exact candidate: calibration/region-lab/protocol.v4.proposed.json
SHA256: 7b2a97f7cac4e3ec62cd6eb24cee2a4037825e99d0b4218c7235d333659f3694
Base v3 protocol: a6faddb9cf4fce7962e6952b64d53091d5f26221b000ed3d7d54db8cc8902eb9

## Why keep-alive repair is insufficient evidence of readiness

Saved pilots contain6090 and3973 client timeouts across their full sessions. Under immediate request destruction these correspond to10063 connected requests whose sockets were closed. This is an observed transport count, not a computed kernel port-occupancy estimate. Even with successful-response reuse repaired, timeout-related churn remains. The earlier Windows4227 event and1851 EADDRINUSE omissions show the operational problem is real. Another full campaign is not justified solely by the207 correctness tests.

A disposable fixed-schedule experiment sent five requests at0/40/80/120/160ms, used120ms service and a10ms observation deadline, and capped active transport at4. Immediate destruction recorded five timeouts, five connections and zero reuse. Bounded late-response consumption still recorded five timeouts and zero successes, while using four connections and reusing one. Peak transport was4 and all transport completed within its bounds. This is ten diagnostic requests, not calibration, fitting, a scalability benchmark or proof of campaign acceptance. It exposes the memory/concurrency tradeoff: reducing churn requires retaining bounded transport after the client outcome.

## Proposed behavior

| Concern | V4 policy |
| --- | --- |
| Client outcome | Same scheduled-arrival deadline, exactly one immutable outcome. Late HTTP200 cannot convert timeout into success or enter percentiles. Unsent roots remain not_sent and invalidate collection. |
| Client admission | Existing1000 cap and schedule-deadline check remain; no slowing or retrying arrivals. |
| Transport admission | Separate finite1000-request map includes warmup and requests whose client already timed out. No invisible agent backlog. A cap refusal is retained as not_sent and invalidates the collection. |
| Late response | Continue consuming bounded HTTP response after the observation deadline so its socket can be reused. Outage/HTTP errors stay recorded. |
| Lifetime | Cut off at min(root scheduled+deadline+drain, session warmup+test+drain). Do not extend the original drain window. Explicitly account EOF/error/cutoff/cleanup. |
| Response cap | Existing65536-byte cap. Oversized responses remain invalid. |
| End of cell | Terminate/account every remaining transport request; report separate client outcomes, late transport status/errors and server debt. No orphan requests at return. |
| Reuse | Keep repaired5000ms idle server lifetime with keep-alive agent and explicit1000ms safety buffer. No OS TCP/registry modification. |
| Background work | Separate worker/ACK and admitted-work semantics remain; no retry or invented cancellation benefit. |

Client-observation timeout and TCP cancellation are intentionally separated. This is a material physical methodology change, not a silent implementation repair under the old run. Independent service/queue/model semantics remain unchanged, but transport placement/admission can affect measurements; fresh fitting and heldout validation are mandatory.

## What remains frozen

Fourteen structured sections match v3 exactly: rules, validity, timing, familyCases, repetitions, fittingSeed, arrival, additionalFittingCases, saturation, outage, matrix, fitPolicy, clientLatencyBoundary and proxyTiming. Same seven families, original rates and seeds, memory/CPU/lateness gates, p95 sample rule, tolerances and pilot/cooldown sequence. New lifecycle-accounting checks add evidence requirements; they do not remove existing invalidity or accuracy rules. Old records, protocols and reports stay immutable.

## Engineering scope after exact-method approval

1. Add a separately versioned, strict bounded-transport collector path; preserve old behavior for legacy paths. Root client and transport state must not share an unbounded lifetime.
2. Record immutable first client outcome plus actual transport terminal/status/error/cutoff fields; enforce cap and byte/time bounds before traffic and throughout collection.
3. Bind the v4 protocol, fresh source version, receipt and plans in campaign registration; make unsupported/missing v4 approval refuse before files/processes/traffic. The current loader rejects v4 and there is no approval.v4.json.
4. Add short regression/fault checks for late200 after timeout, early transport errors, unsent priority, bounded post-timeout debt, actual socket reuse, byte caps, outage resets, global/per-root cutoff and stop cleanup. Preserve older collector/engine tests.
5. Review retained numerical/public behavior and run required tooling checks. No registered measurements during integration.
6. After engineering evidence is ready, request separate authorization for one fresh measured attempt. Pilot failure stops the campaign; no adaptive retries, tuned thresholds, old-data fitting or retrospective pass.

Exact approval is needed because the existing approved protocol says: "material protocol, source or metric changes require a new version and reapproval." Approval of v4 method would authorize engineering only; it would not authorize another measured campaign.

## Evidence and limitations

Readiness data: docs/audit/region-lab-calibration-2026-11-28/transport-readiness-review.json. Diagnostic source/results: timeout-lifetime-diagnostic.mjs/json in that directory. All prior registered raw hashes remain unchanged. The active source manifest still equals the verified transport-r1 candidate snapshot; this review changed only docs/audit and the inactive proposed packet. No active collector, fixture or engine changes occurred in this review, so repeating builds/full suites was unnecessary.

No guarantee of operational readiness or numerical accuracy follows. Retaining transport may hit the separate cap; any resulting omissions remain invalid, not filtered out. Forced cutoffs can still cause churn and must be disclosed. A passing bounded smoke cannot replace the approved resource gates or fresh measured campaign.
