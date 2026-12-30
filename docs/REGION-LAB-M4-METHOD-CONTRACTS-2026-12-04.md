# S8-M4 prospective modeling contracts — 2026-12-04

Status: M4 ACTIVE, source-only draft. The owner approved starting M4 with “Proceed”. This document is a concrete engineering contract, not an executable campaign, an approved new numerical method, or permission to collect measurements. M0–M3 remain complete; Stage 8 remains incomplete. Historical accuracy is still 29 pass / 9 fail / 4 inconclusive of 42.

Machine-readable companion: calibration/region-lab/m4-method-contract.v1.proposed.json. Existing v4 protocol and failed evidence remain unchanged. No new fit, diagnostic, native process, database, build, receipt, or ledger is authorized by this draft.

## 1. Worker-slot accounting

Use one comparable monotonic clock domain and half-open intervals. For every admitted resource job retain root/job/resource/replica/slot identities and these ordered boundaries:

| Boundary | Meaning |
|---|---|
| enqueuedMs | Job joins that resource's admission queue |
| reservedMs | A slot is reserved, before physical dispatch |
| processingStartMs / processingEndMs | Worker-local execution, translated only by a verified clock mapping |
| completionReceivedMs | Parent receives the worker's completion message |
| slotReleasedMs | Parent actually makes the slot reusable |

Queue wait = reserved − enqueued. Occupied demand = released − reserved. Partition occupied demand into dispatch, processing, completion messaging and final release bookkeeping; their sum must equal the complete occupied interval. Queue wait is excluded. Slot-release after a failed job follows the same actual ownership rule.

**Candidate representation chosen for isolated engineering:** sample one complete occupied-slot span, with processing/overhead retained only as diagnostic partitions. Do not also sample/add the partitions. This choice removes an accounting ambiguity; it does not establish that independent empirical resampling is statistically supported. Fresh fitting and representability evidence are required before activation. Preserve correlations or refuse fitting if future evidence invalidates the independence assumption.

One-slot worked example: job A is enqueued/reserved at 0, begins processing at 2, ends at 7, completion arrives at 10, slot releases at 11. Queue wait 0, processing 5, occupied overhead 6, total occupancy 11 ms. Job B enqueued at 1 cannot reserve before 11: its queue wait is 10 ms. If A's response-only return delay is 4 ms, A may complete at 15 while B is already executing. Do not hold A's worker to 15. With two distinct slots B may start at 1; equal timestamps are legal, same-slot overlap is not.

Fixture-specific downstream behavior must be declared: release-before-call or hold-through-call. Neither policy may be silently substituted. A client deadline never releases ongoing resource work or changes a late completion into client success. Finite drain, admission, watchdog and cleanup gates remain mandatory.

## 2. Observation residual without double counting

For a complete eligible fitting root, let R = client terminal − scheduled arrival, H = server handler end − begin, and E = R − H. Keep E as one observation-envelope channel at client return; H already includes resource queueing and occupied messaging overhead. Do not add occupied overhead both to resource demand and as a separate residual. Refit the complete decomposition with fresh fitting data; old v4 observation samples are not reusable repair constants.

Example: scheduled 0, handler begin 3/end 23, client completion 27 gives R=27, H=20, E=7 ms. Adding an internal 6 ms dispatch/completion overhead again would produce a false 33 ms. If R < H, the root is not silently clamped to zero: chronology/mapping eligibility fails. Only complete uniquely matched successful fitting roots are residual-eligible under an exact prospective rule; retain all failed roots and reject an ineligible fit rather than quietly selecting favorable survivors. Resource-span collection retains admitted work even when its client times out. The cohort used for client percentiles is a separate successful-client cohort.

## 3. PostgreSQL: explicit unresolved method gate

The accepted R3 diagnostic found stationary_distribution_not_supported. Its 18 valid cells and query ordering are diagnostic evidence only, not a new fit. Keep UNSUPPORTED_STATIONARY_MAPPING_REFUSE_FITTING. Do not choose a mean per measured load, infer pure SQL demand by subtracting the control, or fit a worker IPC roundtrip that includes checkout waiting.

Connection checkout wait stays separate from query roundtrip. Acquisition→releaseBegin and acquisition→releaseEnd bound connection ownership; release-call instrumentation does not prove the exact instant another borrower could obtain the connection. Never silently choose one bound as an exact capacity demand.

**No alternative PostgreSQL model is selected here.** A state/load-conditioned method would need exact causal inputs available at prediction time, within/across-connection chronological dependence, a bounded supported domain and out-of-domain refusal, a bounded fresh training design, support/representability rules, and untouched validation identities. Changing the controlled fixture is another material method choice. Both need their own exact prospective proposal and owner approval before physical execution. Without that resolution, the required pool family cannot pass M4; it cannot be dropped, substituted with a timer or labeled calibrated.

## 4. Cache, routing and successful-client coverage

Retain independent physical/model streams as the current baseline. Shared exogenous choices can be a separately proposed diagnostic, not a silent acceptance change. Never replay observed held-out hits/successes to improve agreement. A hit bypasses backend demand; a miss reaches the declared backend. Store complete counts of offered, sent, admitted, completed, timed-out and errored roots, plus actual hits/misses/routes. Retain admitted service completions whose clients timed out.

For a nearest-rank synthetic illustration only, 100 successful responses with 94 fast hits and 6 slow misses put rank 95 in the misses; 95 hits move rank 95 into hits. This illustrates mixture sensitivity, not a substitute for the unchanged acceptance sample requirement or the implementation's frozen quantile estimator. Before implementing a regression, use that estimator and test ranks on both sides of its actual boundary. Do not diagnose every percentile jump as a percentile-code defect or excuse a mandatory failed comparison as random noise.

Preserve p50 minimum 1, p95 minimum 1,000, descriptive p99 minimum 10,000 successful-client observations, and the complete error denominator. Too few successes remains inconclusive. No all-request latency substitution, post-hoc absolute throughput floor, new favorable seed, repetition extension or best-run selection. The future exact packet must prospectively specify bounded observation durations/load design and stop rules adequate to assess sample coverage; none is approved in this draft.

## 5. Saturation and fixed acceptance limits

Keep the existing conservative interval rule: for M=[mL,mU], P=[pL,pU], dmax=max(|pL/mU−1|,|pU/mL−1|), dmin=max(0,pL/mU−1,1−pU/mL). Pass dmax≤0.15; fail dmin>0.15; otherwise inconclusive. Overlap alone is not a pass. An identical bracket [100,110] gives dmax=0.10, pass; [100,120] gives dmax=0.20, inconclusive, despite identical endpoints on both sides.

Any finer bounded ladder is a future protocol change: derive identical absolute physical/model rungs only through a preapproved fitting-only rule, freeze every rung before validation, require all rungs valid and a monotone first crossing, and never extend after observing a failure. Existing [0.7,0.8,0.9,1,1.1,1.2] multipliers are retained as the baseline; no replacement grid has been selected.

| Mandatory comparison | Unchanged limit |
|---|---|
| Cohort completions within observation window | 10% relative |
| p50 | max(15%, 1 ms) |
| p95 | max(20%, 2 ms) |
| Complete error fraction | max(20% relative, 1 percentage point) |
| Saturation interval | conservative 15% rule above |
| Outage phase durations | max(5%, 50 ms) |

Preserve exact existing metric denominators, phase definitions, inclusive boundaries and validity rules. Resource gates remain ≥2,048 MiB before / ≥1,536 MiB during, ≥4 CPUs, AC where readable, scheduled-send p99≤5 ms/max≤50 ms, bounded transport/drain/cleanup and zero unresolved roots. Exact copied rule bytes and the baseline protocol digest are in the companion JSON. This table does not supersede the protocol. Every mandatory case/repetition must pass; no aggregate can erase a failure.

## 6. Implementation and evidence order within M4

1. Implement additive isolated resource accounting with analytical examples for one/two slots, backlog, downstream release, failed jobs and deadlines. Deliberate faults must detect omitted occupancy, duplicate occupancy, early release, cross-slot serialization and late-success relabeling. No public engine/profile change in this first implementation.
2. Implement fresh-fitting lineage/residual validation in an independently versioned private calibration mapping. Test unknown clocks, duplicates, missing/inverted intervals, discarded timeout work and nested-residual double counting. Never edit frozen v4 sources in place.
3. Resolve PostgreSQL's exact alternative prospectively, together with stochastic/sample-coverage and saturation design. The current unsupported mapping is a blocker, not a default constant. A narrowly specified method review must resolve all choices before any campaign packet is submitted.
4. Freeze new source/model/mapping versions, fit and untouched-held-out identities, all-case rules, budgets and exact packet bytes. Source-only tests and targeted mutations must pass; independent review precedes physical authorization.
5. Request separate exact owner campaign authorization; collect fresh fitting and untouched held-out data once under that packet. Recompute raw lineage/hash/mapping and all gates independently before any M4/Stage 8 closure.

All earlier v4 validation, R3 diagnostic and known seeds/results are exposed evidence. None may be relabeled untouched validation. Fresh identifiers alone do not make reused observations independent. Preserve raw failures, invalid attempts, consumed ledgers and original source/binary pins. No commit or push is implied by this work.

## Checkpoint boundary

This delivery defines the contract and validates its worked arithmetic offline. It does not implement a new engine or a statistical PostgreSQL model. Next authorized engineering task is step 1 above. M4 stays ACTIVE, not complete. Physical/protocol approvals remain separate; source-only continuation within this already approved milestone does not require another milestone-start approval.
