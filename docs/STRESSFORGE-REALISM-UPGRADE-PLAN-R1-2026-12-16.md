# StressForge Realism Upgrade Plan R1

Date: 2026-12-16. Status: PROPOSED ROADMAP ONLY. No implementation, measurements, receipt activation or new release acceptance is authorized by this document. Six fixed milestones, R0 through R5. Later findings attach to these milestones; they do not restart the numbering.

## 1. Goal and priority decision

Make a small set of supported simulations agree better with observed behavior, expose the remaining uncertainty, and preserve every accepted legacy result. More components, animations or decimal places are not measures of realism.

The first cycle is deliberately limited to four improvements: evidence-backed service profiles, observed arrival replay, finite-key cache behavior, and a small coupled CPU/I/O resource model. Build the validation/reporting spine once and use it for each. Broader database internals, packet networking and enterprise infrastructure are later scopes.

| Priority | Work | Expected benefit | Relative effort / feasibility | Dependency |
|---|---|---|---|---|
| P0 | Freeze compatibility and protect the baseline | Avoid losing verified behavior or mixing old evidence with a new model | Small, high feasibility | None |
| P1 | Measured-input/provenance and independent validation spine | Reduces invented capacity/timing assumptions and enables an objective accuracy test | Medium, high feasibility with bounded files | R0 |
| P2 | Replay observed arrivals, operation mix and payloads | Captures bursts and demand ordering that a single average RPS misses | Medium; existing event scheduler is reusable | R1 contracts |
| P3 | Keyed finite cache with TTL and LRU | Produces hit/miss behavior from access history instead of only a configured hit ratio | Medium; bounded generic cache scope | R1/R2 |
| P4 | Coupled CPU service and blocked-I/O resources | Explains why replicas, CPU-bound work and I/O-heavy work scale differently | Larger and highest modeling risk in this cycle; narrow scope essential | R1/R2 |
| P5 | Held-out qualification, result explanation and release checks | Establishes whether the additions improve prediction rather than only complexity | Medium; reuse qualified tooling under fresh registration | R1-R4 source readiness |

Priority is an engineering judgment from the current implementation, not a measured customer ROI score. No calendar or completion percentage is promised before resource qualification and contracts.

Existing Region Lab already models finite service slots/queues, payload and bandwidth effects, read/write service distributions, replication-apply timing, connection pools, breakers, retry budgets, modeled autoscaling and DNS cohorts. Those mechanisms are not to be rebuilt or described as absent. The new cycle improves selected assumptions and state transitions around them.

## 2. Protected baseline and compatibility contract

Baseline ledger:

- Accepted Stage 8 V6 controlled-fixture evidence: preserve protocol.v6.proposed.json (SHA-256 1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0), fitting/held-out separation, all results and failure history.
- Accepted Stage 9 isolated evidence: preserve INV-01 V23, INV-02 run5, INV-03 V9, INV-04 V6 and INV-05 V12 packets, approvals, consumed ledgers, raw artifacts and MAN-01 record. Their acceptance is scoped to the tested inputs and versions.
- Current published code: b06a9369a3d351ec82ede90c03ad06151b0a0aac, with the latest verified UI corrections. Its 1,147-file candidate source hash is d5132c562081472a86a07daa1c25c3d77549cc68b9d60b4921d857ecf89c4b21. The corrected UI has functional checks; it has not inherited a fresh production-image/real-backend/manual-screen-reader acceptance.
- Historical accepted application image-source hash: e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81. Do not relabel newer code as matching those images.

Implementation rules:

1. Use a new implementation branch, proposed codex/realism-r1, when implementation is approved. Do not create it merely for this planning task.
2. Preserve the legacy numerical kernels, schemas, reference profiles and calibration fixtures. Add versioned mechanisms in a new namespace. Shared dispatch/storage additions require explicit diff review and backward-compatibility evidence.
3. Existing V1/V2 experiments retain their original engine/profile/input identities and execution route. New behavior is opt-in. Saved experiments are not silently upgraded or recomputed.
4. Freeze an explicit capability-to-engine matrix. Use a new engine version for changed numerical semantics; introduce a new public schema version only where the new fields require it. Version numbers are selected in R0 contracts, not retroactively assigned to old data.
5. Comparison refuses incompatible versions, modes, profiles or workload identities unless a separately defined comparison method applies. No direct numerical subtraction across incompatible engines.
6. New datasets/profiles are immutable, owner-scoped and content-addressed. Editing a reference/measured profile creates a custom fork; a changed profile never retains unsupported validation claims.
7. Keep immutable snapshots, idempotent submissions, cancellation/fencing, timeout accounting, raw-evidence hashes and failure/inconclusive outcomes. Do not weaken prior tests or acceptance thresholds.
8. Retain admission and execution protection. Current worker controls include 256 MiB, 32 PIDs and 45-second job wall time. Simulated duration is separate from computation wall time. New events, objects and dataset storage have explicit additional budgets; no silent cap increases.
9. A feature flag is a rollout mechanism, not proof of compatibility. Verify legacy outputs directly. Same-format legacy inputs should reproduce exact deterministic outputs; any metadata normalization in a comparison must be documented narrowly, never used to hide metric drift.
10. Do not claim this cycle makes the product generally production-calibrated. Validation labels identify a fixture, environment, workload envelope and exact versions.

## 3. R0 - Freeze the contract and acceptance design

Work:

1. Record the baseline ledger, working-tree state, hashes, source/image distinction and all current safety rules.
2. Reconcile the outstanding latest-UI production-image/real-backend/manual accessibility checks as their own release activity. They need not block offline realism design, but they remain open before any claim that the latest UI is production-release verified.
3. Write exact contracts for profile observations, arrival datasets, keyed-cache mode, resource mode, outputs and ownership/retention. Decide the numerical/public schema versions and dispatch compatibility matrix.
4. Freeze explicit inclusions/exclusions. Approve the first-cycle matrix and numerical acceptance protocol before physical collection or held-out inspection.
5. Specify conservation, event ordering, state transitions, clocks, deadlines, cancellation, random-stream identities and every memory/event/result-size contribution.
6. Separate development completion, engineering runtime qualification and numerical acceptance in the status ledger. A source/test pass is not numerical acceptance.

Exit: reviewable contracts, frozen old/new compatibility cases, resource budget proposal and a draft acceptance matrix with no undefined pass criteria. No implementation or physical approval is implied by the plan.

## 4. R1 - Build measured-input and validation foundations

Start with bounded local CSV/JSON import; do not begin with production agents, a live OpenTelemetry collector or cloud integrations.

Steps:

1. Define measurement kinds: offered arrival, actual dispatch, exclusive service/CPU demand, pool wait, queue wait and end-to-end response latency. Normalize units and define each clock domain.
2. Require context: dataset hash, collection method/version, environment, load level, warmup/measurement/drain windows, sample count, operation class, outcomes, sampling policy and excluded rows. Include observed failure/deadline/unsent counts.
3. Keep end-to-end latency out of a service-time fit unless the model explicitly expects it. Feeding queued response latency into service demand and then simulating queueing again double-counts delay. Parent span duration minus child durations is not generally exclusive service/CPU demand when calls overlap.
4. Accept only allowlisted fields. Remove payloads, credentials, raw customer IDs and arbitrary URLs. Validate owner access, finite numbers, units, sorted/bounded timestamps, duplicates, schema version and malformed-file behavior.
5. Proposed initial import envelope for contract review: at most 2 MiB per file, 20,000 rows and a bounded empirical representation (proposed maximum 256 CDF knots/bins). These are new input-design proposals, not permission to alter existing limits. Measure overhead before freezing them.
6. Store imported observations separately from the scenario JSON. Reference them by owned dataset ID/hash; do not bypass the existing scenario/result size limits by embedding raw traces.
7. Prefer a bounded empirical distribution where justified. Preserve raw lineage and disclose binning/tail-resolution loss. A mean or p50/p95 pair does not uniquely determine a latency distribution and must not silently become a fabricated sample population.
8. Distinguish UI states: assumed, reference, observed dataset, and validated within a declared envelope. A measured input is not a validated prediction. Unknown context or insufficient success samples must remain visible.
9. Build an independent comparison/report adapter for throughput, success/error counts, latency distributions and mechanism-specific counters. Never average p95 values across runs or average percentiles to make a combined percentile.

Development exit: deterministic import, provenance, ownership, size/format/adversarial tests; round-trip lineage; no code execution from imported data; no silent fitting or outcome deletion. Numerical validity remains pending R5.

## 5. R2 - Add representative arrival replay

This is first because using the right offered demand can improve an existing model without adding a large new subsystem.

Steps:

1. Add an opt-in arrival-dataset mode in the new engine version. Each row carries bounded relative arrival time, operation, request/response size and an optional sanitized logical key class for keyed-cache scenarios.
2. Preserve offered timestamps independently of response duration. Record actual collection dispatch separately so a weak load generator cannot disguise missed demand as lower offered load.
3. Replay bursts, quiet periods, operation-mix changes and size variation through the existing bounded event scheduler. Explicitly preserve the chosen warmup and observation window.
4. Reject infeasible traces before unbounded allocation; account for downstream fanout/retries. No silent downsampling, burst smoothing, dropped arrivals or rescaling. A selected subwindow or derived/rescaled dataset receives a new identity and explicit labeling.
5. Keep existing constant/Poisson modes unchanged. Add deterministic conservation and ordering tests, zero-rate windows, simultaneous arrivals, deadline/drain behavior and disabled-mode parity.
6. Add a workload preview showing offered rate, mix and payload distribution before a run. Keep modeled outcomes separate from the imported input observations.

Development exit: exact replay of admitted timestamped inputs, bounded memory/event estimates, preserved offered-load counts, reproducible hashes and clear incompatible-comparison handling. Closed-loop user sessions, think time and correlated business transactions are deferred.

## 6. R3 - Replace fixed hit-ratio assumptions with optional keyed cache state

Keep the legacy fixed-ratio mode. Add a separate discriminated mode; do not apply a fixed hit ratio on top of the keyed cache.

First-cycle scope: one generic finite-key, read-through cache, equal-sized entries, TTL, LRU, bounded keys and explicit cold/warm initialization. Support an explicit read-only key stream initially. Unsupported writes/invalidation requests are rejected or routed under an explicitly documented bypass policy, never assigned invented coherence behavior.

Steps:

1. Map sanitized key classes to a bounded keyspace and preserve hot-key access order from the replay/synthetic input.
2. Define lookup, miss forwarding, fill completion, TTL start, expiry, eviction and concurrent-fill ordering. Freeze tie-breaking at identical simulated times.
3. Model finite entry capacity and LRU. Label capacity as entry count; do not present it as measured memory bytes unless an explicit size model exists.
4. Derive hits/misses, origin demand and lookup delay from state. Distinguish cold start from steady state; a warm start must have a documented initial key set.
5. Let concurrent misses generate the work implied by the declared fill semantics. Do not silently assume request coalescing. Coalescing, distributed invalidation, write-through/write-back and CDN hierarchies remain later extensions.
6. Add explanatory outputs: hit/miss/bypass, expirations/evictions, origin fetch count, cache occupancy and cold/warm phase context. Keep result aggregates bounded.
7. Test exact small traces analytically; use a separate reference implementation for cold-start, hot-key, TTL-boundary and capacity-pressure cases. Physical qualification uses an independently implemented generic cache fixture, not a claim of Redis/CDN equivalence.

Development exit: exact counter/state agreement on deterministic reference cases, no stale timer/refill corruption, explicit unsupported paths, legacy fixed-ratio parity and bounded resource accounting. Model accuracy remains pending R5.

## 7. R4 - Add a narrow CPU/I/O resource model

This is the highest-risk first-cycle feature. Keep its scope small enough to identify parameters and validate them on the available laptop.

Steps:

1. Define one generic shared resource group with CPU service capacity and bounded blocked-I/O service/wait capacity. Make explicit which deployments/replicas share that group; replicas on one host must not create unlimited CPU.
2. Distinguish CPU demand in CPU milliseconds from wall-clock response time and blocked-I/O delay. Unknown demand is not inferred by subtracting arbitrary nested spans.
3. Initially support a simple declared sequence of CPU work and blocked I/O. Reuse existing queues, deadlines and pool accounting without double-counting waits or service.
4. Connect autoscaling to the explicitly selected modeled utilization. Preserve the current service-slot mode, and never label a modeled counter as measured OS CPU percentage.
5. Show CPU-service wait, blocked-I/O time, queue delay and downstream delay separately, with conservation checks. Admission estimates cover all new events and live objects.
6. Qualify against independent CPU-bound and asynchronous-I/O fixtures. Fit from separate data, hold out different loads/mixes and record environment/warmup/thermal context. Reusing the simulator's own state transitions as the reference is forbidden.
7. Reject or label unsupported combinations rather than inventing effects for memory pressure, GC, swap, disks, NUMA, GPU or hypervisor throttling. Those are not part of this first resource model.

Development exit: no artificial CPU multiplication with replica count, correct CPU-bound versus I/O-heavy behavior in analytical/reference tests, cancellation/failure conservation, unchanged old mode and bounded resource usage. If parameter identification or measured benefit fails, record the failure and revise the proposal; do not silently remove the case and call the milestone accepted.

## 8. R5 - Prove improvement and release the exact candidate

Do not wait until this phase to design pass rules: R0 freezes methodology before measured collection. This phase executes the reviewed plan against the completed source.

Proposed compact held-out matrix: six mandatory scenarios, each with three predeclared independent repetitions (18 held-out cells):

1. Profile + arrival replay at a low calibrated load.
2. Profile + arrival replay near the declared capacity envelope with burst/mix variation.
3. Keyed cache cold-to-warm behavior with a stable hot set.
4. Keyed cache TTL/capacity pressure with a shifted hot set.
5. CPU-bound shared-resource contention near its declared limit.
6. I/O-heavy asynchronous work near its declared limit.

Use separate fitting datasets for each reference family. Exact fitting cells, identities, loads, seeds, durations, order, sample floors, tolerances and resource budgets are fixed in the execution packet; 18 cells are a proposed scope ceiling, not an activated protocol or a claim of universal coverage. Analytical/negative cases are additional offline checks, not extra unregistered physical repetitions.

Acceptance gates:

- Data lineage, physical collection validity, clocks and cleanup must pass before numerical results can be accepted. Unsent offered work, censored deadlines, collection errors and resource failures remain explicit.
- Use metric-specific predeclared accuracy tolerances for throughput, successful latency distributions, errors and mechanism counters. Select them using the intended claim and measurement uncertainty before inspecting held-out results. Historical Stage 8/9 thresholds stay frozen; they are not automatically transferred to a different mechanism or loosened to pass.
- Require enough successful observations to support the reported tail metric. Insufficient data is inconclusive. No p99 accuracy claim from an input representation or sample count that cannot resolve p99.
- For the old-model accuracy baseline, project the same observed workload into its admitted legacy inputs using a method frozen before held-out collection (for example, its supported schedule and a fixed cache ratio fitted only on fitting data). Disclose the lost information. This is an offline model-validation report, not permission to bypass ordinary Compare compatibility or subtract incompatible saved-run values.
- The new mode must meet its absolute accuracy gates and demonstrate the predeclared improvement over the old model on the targeted cases. Merely matching a simpler baseline with more parameters is not sufficient value. Preserve all failures; no best-run selection or post-hoc extra repetitions.
- Exact analytical cache/resource counters pass their frozen oracle rules. Disabled additions retain the agreed legacy output parity.
- Report statistical sampling variability separately from systematic prediction error. A repetition interval is not a model-accuracy guarantee.
- Run the exact new API/worker/schema path end to end: save/reopen, import ownership, run/cancel, compare refusal/compatibility, exports and retention. The standalone reference harness alone cannot qualify the user-facing model.
- Build and identify actual release images; run affected real-auth HTTPS, security/cancellation/cleanup, desktop/narrow/keyboard/reduced-motion tests and the applicable manual screen-reader check. Keep ordinary Designs and the new canvas interaction responsive.
- Finish with an independent evidence review when available, or an explicitly named fresh-context review under the owner's review policy. A source/offline review cannot substitute for measured acceptance.

The intended final label is specific: "Validated on the declared controlled fixtures and workload envelope for engine/profile versions X/Y." Keep general productionCalibrated:false unless a separately approved, adequately supported broader claim is established.

## 9. Laptop/resource execution strategy

The owner's available device has 8 GiB RAM. Avoid repeating the earlier cycle of large all-stack measurements.

- Finish contracts, fake-I/O tests, analytical/reference oracles, mutation checks and source review before physical collection.
- Stream imports and hashes; retain bounded representations; avoid whole-file duplication, per-request verbose logs, one extra process per sample, or a browser beside numerical collection.
- Reuse qualified collector/time/ownership machinery and frozen binaries only where their hashes, runtime and method remain applicable. No new native compiler/broker project is planned by default. A required method change gets its own review/version.
- Numerical reference fixtures should be small independent local services. Docker is not a requirement for every measurement; the eventual release rehearsal still verifies the declared Linux release target. Do not turn a Windows-only fixture into a Linux/provider accuracy claim.
- Measure the new harness startup/peak memory in a separately authorized engineering qualification before accepting its campaign budget. The finite keyspace/CDF/event costs must fit the existing worker limits.
- Propose at most one engineering qualification invocation and one consolidated acceptance campaign initially. Freeze the exact plan after implementation. This is an attempt to consolidate compatible checks, not a promise that failed prerequisites require no later authorization.
- Schedule all cells serially. Use the established standalone PowerShell strategy if the desktop agent/browser competes for memory. Keep owner apps/services untouched unless explicitly authorized.
- Reuse the appropriate approved numerical-resource rules. The M7 release-build profile's 512 MiB mid-run OOM floor is not automatically suitable for numerical accuracy collection. Any new physical profile needs explicit justification and authorization; old gates do not change.
- State precisely when the new attempt ledger is consumed. No automatic retry; do not resume partial acceptance evidence as though it were one complete run.
- If the hardware cannot meet unchanged numerical gates, keep the feature experimental and continue safe offline work. No silent threshold reduction, discarded cases or generalized accuracy claim.

## 10. Later backlog, ordered by value and risk

After the first cycle has accepted evidence:

1. Bounded failure timelines: selected latency/loss/blackhole events and explicit in-flight outcomes; validate compositions with existing DNS/breaker/retry mechanisms. Do not immediately promise arbitrary partitions or whole-region disasters.
2. Database workload classes: query-mix/service-demand profiles and bounded pool/replication effects before a full SQL optimizer or consensus model. A genuine consistency/promotion model is a separate contract and evidence program.
3. Queue/broker extensions: explicit persistence/recovery or partition/consumer semantics only for one justified use case at a time; no generic Kafka compatibility badge.
4. Trace-conversion convenience: a bounded offline OpenTelemetry export converter after the canonical import format works. Respect sampling, missing spans and overlapping timing; never infer a complete population from an arbitrary sampled trace.
5. Validated provider/hardware profile packs: only from documented authorized measurements with environment/load envelope and expiry/revalidation rules. Static provider labels are not measurements.
6. Closed-loop sessions and richer correlated workloads once offered-arrival replay and capacity validation are reliable.
7. AI/MCP authoring, more component icons, packet animation, vendor cost estimates and cosmetic density. These may improve usability, but do not fix numerical realism by themselves and must not displace the measurement/model work.

## 11. What this cycle will and will not establish

Expected result, conditional on R5 passing: better-supported input distributions, preserved real arrival ordering, state-driven generic cache outcomes and one identified shared-resource bottleneck model. Users can inspect the data and conditions behind each claim.

Still excluded: executing arbitrary customer applications, live production monitoring, generalized cloud accuracy, real Internet DNS, complete packet transport, full SQL/transaction/consensus behavior, distributed cache coherence, unrestricted broker semantics, actual provisioning, security/compliance certification and guaranteed business/cost outcomes.

## 12. Next action and stop boundary

Immediate next implementation task, only after owner approval: R0 compatibility/provenance contracts and the exact scope/acceptance design. Then R1's bounded import and validation spine. No bulk implementation of the 47 earlier boundary items.

This plan does not activate a new stage's implementation, authorize existing-test changes, start a calibration/measurement campaign, connect production telemetry, deploy services, create a branch, commit or push. Each numerical/physical milestone advances under its documented owner authorization. No obsolete acceptance receipt is reused.

## References

Project sources: current PROJECT-STATE/HANDOFF; REGION-LAB-STAGE9-CLOSURE-2026-12-15.md; REGION-LAB-POSTCLOSURE-UI-CORRECTIONS-2026-12-15.md; engine/arrivals.ts, component-input.ts, component-engine.ts, regional-input.ts, v2/scenario-v2.ts and region-policy.ts. Older scope checkboxes describe design history; current implementations and accepted evidence take precedence.

External method references, checked 2026-12-16:

- OpenTelemetry, Sampling: https://opentelemetry.io/docs/concepts/sampling/ - sampled observations need provenance and representativeness; tracing is not automatic unbiased population measurement.
- Grafana k6, Open and closed models: https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/open-vs-closed/ - offered arrivals versus response-coupled request generation and coordinated omission.
- Prometheus, Histograms and summaries: https://prometheus.io/docs/practices/histograms/ - histogram/quantile semantics and why percentile summaries cannot simply be averaged into an aggregate percentile.

No implementation or physical experiment was performed while preparing this proposal.
