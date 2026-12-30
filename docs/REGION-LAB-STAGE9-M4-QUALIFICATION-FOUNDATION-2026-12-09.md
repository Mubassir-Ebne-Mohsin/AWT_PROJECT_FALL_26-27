# Stage 9 M4 qualification foundation — 2026-12-09

**Source-only analyser foundation verified. M4 ACTIVE; Stage 9 INCOMPLETE. This is not the execution packet and is not ready for execution authorization.**

## Implemented and verified

Added isolated calibration/region-lab/stage9-qualification/analysis.mjs and its additive tests. No production implementation, prior tests, Stage 8 sources or evidence changed. Twelve offline tests pass; eight syntax-valid source faults fail via regression assertions after the passing baseline. Faults run on disposable source copies, leaving repository source bytes unchanged. Evidence and exact source hashes: [foundation.json](audit/region-lab-stage9-m4-qualification-20261209/foundation.json).

The analyser binds raw roots to an exact arrival-plan hash, requires every scheduled root including warmup/unsent requests, rejects duplicates/missing/foreign rows and invalid clocks, excludes late responses from successes/latency, invalidates unsent/generator-lag/unverified-cleanup cells, measures successful-only nearest-rank percentiles and reports insufficient samples as inconclusive. Prediction metrics bind to plan/model hashes. Every output remains acceptance:false, productionCalibrated:false and physicalProvenanceVerified:false; even a synthetic diagnostic pass is not campaign acceptance. No averaging of failed/inconclusive cells is implemented.

The trace clock contract is relative monotonic milliseconds from a declared common run origin: scheduled arrival to observed terminal response, including publication lag; root classification uses the root arrival's measurement membership, with observation allowed during bounded drain. Every measurement root has one terminal result. Warmup results do not enter numerical counters but warmup operational failure still invalidates the cell. Percentiles are not calculated from errors/timeouts; no p99 accuracy claim is proposed.

## Prospective design to resolve before freezing

Seven candidate families: healthy pool, constrained pool under burst, dependency breaker plus shared retries, autoscaling ramp, DNS outage without application fallback, DNS outage with opt-in fallback, and bounded all-five composition. The independent physical implementation must model the declared control workload, not import the production engine's policy state machines. It must retain raw scheduled/sent/terminal records and independent lifecycle events (leases, probes, attempts/tokens, desired/starting/ready/draining replicas and resolver/authoritative clocks). A successful HTTP-only aggregate comparison cannot replace those lifecycle checks.

Proposed diagnostic thresholds, not owner-approved execution rules: throughput relative10%; p50 max(15%,1ms); p95 max(20%,2ms); error rate max(20%relative,1percentage point); at least1000 successful measurement roots for each required percentile; publication lag p99<=5ms and max<=50ms. Thresholds are declared before any physical observation, and cannot be silently changed after collecting results. The exact matrix must demonstrate that every mandatory metric is estimable; low-success cases may need a separate prospectively declared metric suite rather than weakening a failed sample gate.

No fitting is planned for this draft. If fitting becomes necessary, freeze disjoint fitting/held-out identities and all fitted parameters before held-out predictions. No best-run selection, hidden retry or threshold change. Exact scenarios, versions, traffic, repetitions, fresh seeds, event tolerances and total wall/work budget are still to be specified; the seven families are a proposal rather than a frozen executable matrix.

## Remaining work before execution authorization

1. Build and offline-test the independent collector, containment/ownership cleanup, clock/dispatch/resource observations and deliberate-fault probes. Synthetic/injected tests must not launch live services or masquerade as collected evidence.
2. Connect a versioned scenario/prediction adapter through an exact pinned transitive import closure, without rewriting frozen hostdist. Define aggregate-vs-root metric mapping and extension lifecycle conservation/tolerance checks.
3. Freeze exact fixtures, prospective pass/invalidity/sample rules, repetition/arrival identities, host/software/power/resource requirements and collection budget. Register all required cases; no missing case may be averaged away. Reconcile with accepted M2 numerical contracts.
4. Prepare raw artifact byte hashes, inactive receipt/registration and one-attempt ledger; validate authorization/package bindings and failure cleanup offline. Review the complete source inventory and plan before requesting owner physical execution authorization.

Then, only after separate authorization, collect and analyse every required cell on the eligible quiet host. A proposed minimum2048MiB RAM/four logicalCPUs/AC gate has not been physically checked here. Do not reuse Stage8 approval or call these extensions calibrated by Stage8's prior pass. Full M4 real-backend persistence/run/cancel/compare/export acceptance and later M5–M7 gates remain.

No physical collection, native loading/compilation, service launch, activation, model fitting, commit or push occurred. Work is uncommitted; solo/no subagents. Existing dirty work preserved.
