# Region Lab S9-M4 — V3 numerical corrections and complete declared telemetry

2026-12-10 (Asia/Dhaka). Solo implementation and author verification. Uncommitted source/audit/documentation changes.

**The numerical source-correction task is complete for the declared fourteen ideal-clock inputs. M4 remains ACTIVE; Stage 9 remains INCOMPLETE.** Physical execution readiness and acceptance remain false. No host preflight, live listener/request, native helper/power query, PostgreSQL, workload Worker, physical receipt activation, fitting, commit or push occurred. Tests use injected clocks, fake system/HTTP ports and the actual unchanged V2 numerical engine. Stage 8's frozen controlled evidence and `productionCalibrated:false` are preserved.

## Corrections and causal evidence

| Defect | Cause and correction |
|---|---|
| All-five retry/breaker differences | The old collector registered every future arrival upfront. The engine registers one next arrival after dispatching the current arrival. At equal timestamps, this changed the order of retries and new arrivals. The V3 collector uses the same declared one-ahead open-loop publication convention: planned times stay immutable, and publication never waits for a response. The isolated counterfactual, retaining the old reference, changes retry grants from **184 to 192**, restores the other seven sequencing counters and preserves **176 successful roots**. Only the original DNS scope mismatch remains in that counterfactual. |
| DNS authoritative changes 2 vs 4 | The old reference kept one global authoritative answer; the model maintains one per configured origin/operation routing rule. V3 has distinct answers and cohort caches with a shared atomic health-probe batch. It updates even unused-origin rules and emits actual scoped change records. Counters are not multiplied or relabelled to match outcomes. |
| Double warmup offset | Expanded cases found that the old generated draft put an absolute reference outage time in a measurement-relative model field. The engine then added warmup again. A new V3 mapping subtracts warmup when encoding the scenario and verifies the effective absolute start/end. The same assertions now pass; the initial three failing warmup cases are retained. |
| DNS timeline identities and initialization | Timelines require canonical node/cohort order and constructor-time cache/answer records, not editor array indices. V3 emits initialization evidence and uses canonical identifiers. Initial missing-record/index failures are preserved. |
| Pool warmup peak | A lease released exactly at warmup must contribute neither measured occupancy nor a pre-release pool peak. V3 uses post-event state and explicit boundary evidence; its original failing regression and correction are retained. |
| Expected timeout responses | A valid overload timeout remains a timeout when a response arrives later or in a later phase at the same deadline. V3 retains that raw response without treating the expected timeout itself as a broken collector. Duplicate terminal replies still invalidate capture, and late responses never become successes. No registered gate or historical evidence was changed. |

The reference resource/policy algorithms remain independent from the production engine. Both sides share the published workload schedule, not policy outcomes. Inputs were not fitted to outputs. V1/V2 sources and their known-failure checks remain byte-for-byte intact.

## Full lifecycle coverage within the declared scope

The new projection binds the mapping, plan, reference version and three explicit warmup/end/stop boundaries. It compares the **entire declared extension object**, rejecting extra/missing fields instead of comparing an intersection:

- Pool: root-window counters, global setup counts, measured peaks, clipped lease occupancy, wait/lease distributions, eviction applicability, end state and post-drain unfinished work. Eviction is explicitly disabled in these registered family assumptions; a non-null eviction interval rejects this projection scope.
- Breaker: all counters, clipped state durations, exact 32-entry timeline, truncation flag and dropped-entry count.
- Retry budget: all counters, amplification, minimum measured token balance and exact end-window balance.
- Autoscaling: lifecycle counters, READY extrema, boundary populations, exact bounded timeline and drop accounting.
- DNS: all aggregate and per-cohort counters, lookup means, stale-answer semantics, scoped authoritative changes, canonical 64-entry timeline and drop accounting.

The seven original ten-second baseline inputs and seven alternate-seed/load inputs with one-second warmup pass through actual V2 prediction, independent reference processing, root capture, state projection and full-field comparison. The warmup all-five case also passes the integrated campaign supervisor and fake host monitor with joined cleanup.

These cases deliberately retain the earlier controlled assumptions: one read operation, one active origin, explicit two-origin routing rules, constant service times, zero payload/network demand and zero application waiting. They do not qualify every UI parameter combination, real geography or production infrastructure. Numerical field equality uses floating-point epsilon for this **ideal-clock diagnostic**, not a newly approved measured accuracy threshold.

## Evidence

Full **209/209 tests across 27 files**, **59/59 ESM syntax checks**, and **22/22 syntax-valid assertion-detected source faults** pass. The final run records **14/14 ideal-clock cases and 1,297 full-field checks with zero mismatches**. All **45/45 prior source/test pins**, **315/315 model/runtime pins** and the frozen **17-source Stage 8 protocol** verify unchanged. Fourteen additive files supply the V3 implementation/tests. Source equality does not override sample eligibility: **12 of the fourteen diagnostic inputs have fewer than 1,000 successful samples**, so their latency acceptance remains inconclusive.

All prior failed evidence remains. Retained initial failures include missing DNS initialization, noncanonical timeline IDs, the warmup peak defect, three warmup outage mismatches, and a guarded file-generation newline mismatch that wrote no file. The initial fault harness rejected itself with **0/22 detected** because its test-argument indexes were wrong. After correcting only the harness, the fresh run detects every syntax-valid fault through assertions; repository source remains unchanged during fault checks. Neither a wrong-path process exit nor a syntax failure counts as a detected fault.

The 22 faults cover per-origin scope, health/caching/fallback/deadline semantics, initial evidence, the original arrival-order and double-warmup bugs, late-success protection, unsent roots, canonical timeline IDs, clipped occupancy, nullable sample statistics, boundary uniqueness, exact field coverage, truncation limits, unsupported-scope rejection and V3 execution binding.

V3 factories, mapping identity, provider and live-cell entry are bound together. An older mapping/private factory or partial-coverage packet cannot silently acquire the corrected V3 path. No executable registration or receipt has been activated. The updated review packet is still explicitly inactive.

## What remains before execution

1. Prepare/review the exact physical **runtime qualification** binding: event-loop-independent watchdog/containment, emergency descendant cleanup, Windows power/runtime/binary/configuration provenance, actual HTTP/timer behavior and observer overhead. The existing Node control timer and RSS sampling detect violations but are not OS enforcement or an external watchdog.
2. Freeze the fresh controlled acceptance matrix, repetitions, sufficient successful samples, thresholds, invalidity rules and total budget. Low-success cells still cannot claim latency acceptance; the 1,000-success sample floor and historical gates remain unchanged.
3. Finalize/review the inactive execution packet and PowerShell launcher, then obtain separate exact owner authorization before physical qualification/collection. No automatic retries.

M4's real-backend workflows, M5 measured performance/accessibility, M6 security/execution/OS containment and M7 production rehearsal/release remain under the unchanged seven-milestone scope. This report closes the numerical source corrections, not M4 or release acceptance.

Evidence: [verification](audit/region-lab-stage9-m4-v3-corrections-20261210/verification.json), [full numerical fields](audit/region-lab-stage9-m4-v3-corrections-20261210/numerical-evidence.json), [source faults](audit/region-lab-stage9-m4-v3-corrections-20261210/fault-results-final.json). Inactive review packet SHA-256: `0c031ba63352649c5a0e11f9c94c7298c6ef6a77b609225a73c4820e6d264c7a`.
