# Region Lab service-variability calibration pilot — specification R1

Prepared 2026-12-25. Status: DOCUMENTATION DRAFT FOR REVIEW. Design identifier: RL-SV-P1-R1. No implementation, executable packet, collection, fitting, model call, receipt activation or physical execution is authorized by this document. The owner authorized preparation of the specification and compatibility plan only.

Repository baseline: `ba246e651c7b4adc1f2ebe364bd28dfeb5819f20`, branch `codex/phase2-contracts`. Initial tracked tree clean; pre-existing untracked `STRESSFORGE_UPGRADE_ANALYSIS.md` is not part of this pilot. See [compatibility plan](REGION-LAB-CALIBRATION-PILOT-COMPATIBILITY-R1.md) for protected identities and required checks. This is a bounded first experiment within the proposed [realism roadmap](STRESSFORGE-REALISM-UPGRADE-PLAN-R1-2026-12-16.md), not approval of that entire roadmap.

## 1. Decision and scientific question

Select one bottleneck application service with one occupied service slot, finite FIFO waiting space, independent Poisson offered arrivals and a single read operation. Compare nearly constant service occupancy with right-skewed variable occupancy of approximately the same mean. Ask:

1. Can an existing Region Lab service distribution, fitted from separate low-load service observations, predict held-out throughput, error fraction, p50 and p95?
2. Does accounting for variability improve the targeted p95 predictions beyond a mean-matched constant-service control?
3. Is a residual error caused by poor inputs/distribution fit, load-dependent physical service behavior, instrumentation, or an actual engine mechanism limitation?

Do not assume a new kernel is needed. Constant/exponential/lognormal inputs already exist in `engine/component-input.ts`; V2 executes them through `sample()`. The ordinary properties controls inspected chiefly expose constant durations. An accurate existing kernel would justify better profiles/editing controls in a later task, not an engine rewrite.

## 2. Scope and exclusions

Primary prediction target: unchanged `region-lab-regions-v2` through the existing V2 scenario adapter and public-schema-valid custom profiles, with all extension control arrays empty. No new engine/schema version is assigned by this plan.

Proposed minimal valid graph: client → app → database stub, all in one modeled region. The app has one replica, one service slot and 100 waiting positions. The database stub has declared zero service time and no physical database; the reference acknowledges it synchronously. Payload transfer contributes zero modeled time using zero request/response bytes where admitted. One-way local delay is zero. Implementation must first prove the exact graph passes existing schemas; it must not bypass validation or silently substitute a different topology.

The physical reference is a small independent FIFO service fixture, not the StressForge API, PostgreSQL, Redis, an HTTP server or a cloud service. It measures request scheduling, queueing and occupied-slot wall time with a monotonic clock. An occupied slot is not exclusive CPU demand or OS CPU utilization. CPU, blocked I/O, networking, real databases, caches, faults, retry/pool/breaker/autoscale/DNS interactions and general production accuracy are excluded.

The reference must not import production engine state transitions, scheduling, random sampling or percentile functions. It may share a separately specified, content-addressed data interchange contract. If a delay implementation cannot produce adequate independent instrumentation on the laptop, stop at engineering qualification; do not invent timing accuracy or borrow an existing accepted fixture's results.

## 3. Proposed workloads and fixed matrix

All numbers below are review proposals for this new pilot, not changes to historical gates. The later engineering qualification must establish feasibility before a fresh physical packet is frozen.

| Field | Proposed value |
|---|---|
| Constant family C | Target occupied duration 20 ms per admitted request |
| Variable family V | Independently generated lognormal target, nominal mean 20 ms and CV 0.75, rejection-sampled into [1, 200] ms; resulting distribution explicitly labeled truncated |
| Reference service order | One slot, FIFO, no preemption; target duration assigned by offered-root ID, independent of queue state |
| Fitting load | 5 offered requests/s; 20 s warmup, 240 s observation, 5 s drain; one fitting cell per family |
| Held-out loads | For each family: lambda = rho / fittedMeanSeconds, rho in {0.20, 0.50, 0.80}; do not round before constructing the admitted input |
| Held-out window | 20 s warmup, 150 s measurement, 5 s drain per cell |
| Repetitions | Three per family/load: 18 held-out physical cells |
| Deadline | 2,000 ms from scheduled arrival; one attempt only |
| Queue | 100 waiting roots; reject new roots when full |
| Initial state | Empty queue and idle slot at start of every cell; warmup offered normally |
| Planned fitting/held-out count | 2 fitting + 18 held-out = 20 physical cells, if later authorized |

Nominal physical-window duration is about 61 minutes including drain, excluding process startup, analysis and engineering qualification. This is an estimate, not a deadline or a promise of exactly one invocation. The first engineering qualification is separate; do not execute this matrix now.

Fresh streams are assigned by stable logical keys (`fit/C`, `fit/V`, `heldout/C/0.20/1`, etc.). The future packet must contain the exact seed list, PRNG/version, bounded-sampling algorithm, canonical request target sequences, arrival-plan hashes and fixed cell order before execution. Do not use production RNG code to generate the reference. Fit/held-out streams are disjoint. No new seeds are selected after outcomes are inspected.

If the observed service mean is outside [10, 40] ms or the observed variable-family CV is outside [0.25, 2], declare the proposed fixture representation unsuitable and stop before held-out execution. These eligibility bounds are proposed fixture checks, not grounds to discard a valid held-out miss. Never silently clamp mean/CV or substitute the nominal values. The model's fitted lognormal is untruncated, so the input approximation must be disclosed; boundary observations remain present.

## 4. Clocks, cohorts and terminal semantics

Each offered root carries: ID, family, repetition, scheduled-relative timestamp, actual dispatch timestamp, queue admission/rejection, service start/end if any, target occupancy, actual occupancy, deadline, terminal outcome/time and any cancellation cleanup. Include warmup roots with a phase tag. All timestamps within a process use the same monotonic clock; record parent/child clock mapping if the design introduces another clock domain.

The measurement cohort is roots scheduled in [warmup, warmup + measurement). Latency is terminal timestamp minus scheduled timestamp, not actual dispatch timestamp. Generator lateness is separately actual dispatch minus scheduled arrival. Work generation is open-loop and never waits for prior responses. No loss or delayed issuance may masquerade as reduced demand.

Record two throughput quantities: successful completions physically inside the measurement window (including their cohort attribution), and measurement-cohort successes by observation cutoff divided by measurement duration. The latter must not be labeled steady-state capacity. Compare only quantities available with identical definitions on both prediction and reference sides; if the unchanged V2 summary cannot expose the former, keep it reference-only and compare the latter explicitly.

Successful-only p50/p95 use nearest rank, x[ceil(n*p)-1], matching V2 summary semantics. Always accompany them with offered/success/error/deadline/unresolved counts. Drain resolves the measurement cohort; warmup outcomes do not enter its latency distribution. Every offered measurement root has exactly one terminal outcome; unresolved > 0 prevents acceptance. Do not average percentiles across repetitions or hide censored/failed requests behind a success-only percentile.

Queue-full rejection consumes no service. Deadline cancellation and in-flight service occupancy must match the unchanged V2 contract. Source tracing of `endContext`, call cancellation, event priority, slot release, and same-time deadline/completion ordering is a mandatory offline implementation exit check. The exact reference behavior must be written and tested before freezing the packet. The specification does not assume that returning a timeout cancels physical work automatically. A mismatch is a stop condition, not permission to edit the legacy engine.

## 5. Fitting and predictions

Use actual service occupancy from fitting roots whose service began inside the fitting observation window and completed by the cutoff; report both boundary-censored and canceled-service observations. Any incomplete fitting service makes the primary fit inconclusive rather than silently removing long requests. Require at least 1,000 complete fitting samples per family.

Freeze the arithmetic sample mean and sample standard deviation/CV, their exact definitions, ordered observations, sample counts and content hashes before held-out collection. Do not fit end-to-end latency, queue wait or dispatch lateness into service demand. Do not refit using held-out service observations. Load-dependent changes in held-out service occupancy are reported as transfer limitations, not corrected away.

Two candidate projections run offline for every held-out cell:

- M (mean-only control): actual family fitting mean, constant service, otherwise identical scenario.
- D (distribution-aware): C uses the exact same fitted constant and profile identity as M; V uses fitted mean and CV in existing lognormal support. The truncated physical target and untruncated modeled approximation remain explicit.

The original reference-profile prediction may be reported descriptively as a third projection, but changing slot counts and mean simultaneously cannot prove the benefit of variability. The primary M-versus-D comparison varies only the service distribution.

Use three declared prediction seeds per physical cell, each separately visible. Candidate M and D share arrival seeds and scenario fields other than distribution/profile identity. Physical and prediction arrivals must have the same predeclared Poisson law and observation rules, but they are not asserted to be pathwise identical. The current private measured-arrival boundary is not a public V2 replay interface. Do not import it into V2 or claim matched-root evidence without a separately reviewed adapter.

For primary pass/fail, each of the three D predictions must meet the absolute tolerances against that physical repetition; do not select the best seed or average percentiles. The improvement score uses the median of the three per-seed relative p95 errors, explicitly labeled an error-score summary, not a pooled percentile. This deliberately exposes sampling variability. A supplemental independent discrete-event oracle may diagnose semantics; it cannot substitute for physical evidence or import the production kernel.

## 6. Proposed validity and accuracy rules

Validity precedes accuracy. Retain all invalid, failed and inconclusive outcomes. These rules borrow the established Stage 8 numerical-resource profile as a starting proposal, not a claim that old authorization transfers:

- Before acquisition: available physical RAM >= 2,048 MiB, >= 4 logical CPUs, AC connected where readable. During monitored execution: available RAM >= 1,536 MiB. No borrowing a lower build/rehearsal floor.
- Generator lateness p99 <= 5 ms and maximum <= 50 ms, zero unsent/duplicate/unaccounted roots. Early wakeups recheck the monotonic deadline; no intentional early dispatch or clock regression.
- Reference and prediction root conservation; finite valid numbers; complete resource/process coverage with a sampling interval and maximum gap fixed before registration. Missing monitoring is not a pass. No unbounded per-root logs, sample population or process creation.
- At least 1,000 successful measurement-cohort observations per physical cell and prediction for p95 accuracy. Insufficient samples are inconclusive; no replacement repetitions.
- One engine computation retains current 45 s, 256 MiB, event/observation/result limits; the physical fixture's longer measurement duration does not enlarge the engine's wall-time allowance. Physical fixture process-tree caps, observer overhead and total bounded wall timeout must be established separately in engineering qualification before executable registration.

Proposed per-cell numerical limits for D: throughput relative error <= 10%; p50 difference <= max(15% of measured p50, 1 ms); p95 difference <= max(20% of measured p95, 2 ms); error-fraction difference <= max(20% of measured error fraction, 0.01 absolute). Denominators and units must be tested; a zero success-rate denominator is inconclusive, not a division fallback. All 18 cells must be valid and pass; no majority vote.

Additional improvement criterion: across the six V-family moderate/high-load cells, compute each candidate's mean of its six median-per-seed relative p95 error scores. D must reduce M's score by at least 20%. If M's score is below 5%, record NO_MATERIAL_GAP_DEMONSTRATED instead of claiming a material improvement. Every C-family cell must pass absolute gates, and D/M identical constant inputs with identical seeds must be byte-equivalent numerically. Do not relax a criterion after seeing results. This is a proposed value test; it is not an already accepted accuracy requirement.

Use all observations/repetitions to explain uncertainty. Any bootstrap interval is descriptive, preconfigured and separate from pass marks. No independence assumption for individual requests in an autocorrelated queue; use physical repetition or predeclared time-block resampling. Do not claim p99/p99.9 qualification or a saturation knee from this three-load matrix. Optional M/G/1 mean-wait calculations are diagnostics under their explicit assumptions, never an analytical p95 oracle.

## 7. Evidence and status contract

Later tooling must retain a fresh immutable protocol and approval, source/runtime hashes, exact reference/collector/adapter sources, raw fitting and held-out observations, fixed seed/order list, fit manifest, normalized scenario/profile identities, every prediction, diagnostics, monitoring, cleanup proof and summary. No writes into historical packets or run directories. Keep secrets, payload bodies, customer IDs, arbitrary URLs and production traces out of the dataset.

Allowed statuses: DRAFT → OFFLINE_READY → ENGINEERING_QUALIFIED → REGISTERED_INACTIVE → AUTHORIZED → CONSUMED, with terminal PASS / FAIL / INCONCLUSIVE and retained reason codes. These are design states, not executable receipts. This document is DRAFT only. A physical host failure consumes an attempt only at the point explicitly frozen in its future authorization; no inherited or guessed consumption rule.

Possible result labels: EXISTING_MODEL_ADEQUATE_FOR_FIXTURE, INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED, NO_MATERIAL_GAP_DEMONSTRATED, MODEL_OR_PROFILE_GAP_OBSERVED, or INCONCLUSIVE. Even PASS keeps `productionCalibrated: false`. No source-only, synthetic or calibration-only result qualifies API persistence, UI distribution editing, security or release deployment.

## 8. Colab MCP role

Colab is optional analysis infrastructure, not the collection authority. A future separately authorized connection may receive only sanitized, hashed fitting observations first, then sealed held-out observations after the fitting artifact is frozen. CPU execution is sufficient for fitting, error charts, sensitivity analysis and bounded prediction batches. GPU allocation has no identified benefit here.

Record remote runtime/package versions, uploaded artifact hashes and result hashes; retain outputs locally. Never upload `.env`, credentials, owner databases, the full repository or unreviewed traces. A source allowlist must explicitly include transitive dependencies before any remote prediction execution; match local synthetic contract vectors before accepting remote calculations. Do not use transient Colab wall-clock timing as laptop or production capacity evidence. No public server, tunnel, provider call, package download, compute-unit spend or MCP installation is authorized by this document. Local analysis remains a supported path if Colab is unavailable.

## 9. Next scope and stop boundary

Next owner-approved task would be source-only independent fixture/collector/analysis design and offline tests in a new namespace, using synthetic vectors. Before freezing any physical packet, close: valid minimal graph; deadline/slot semantics; exact seed list and fixed order; stream algorithms; fit calculations; artifact schemas; monitoring gap/clock rules; bounded fixture resources; candidate comparison; negative/fault tests; and full legacy compatibility evidence listed in the companion plan.

Do not create an engine branch, code, tests, executable launcher, dataset, active receipt, service, browser or measurement under this documentation task. No historical thresholds or evidence are modified. No new default, measured-profile promotion or wider realism milestone is approved.

## Source anchors

- `src/modules/region-lab/engine/component-input.ts:10-28`: distribution and service-slot contracts.
- `src/modules/region-lab/engine/v2/regional-engine-v2.ts:484`, `:949`, `:1467`: termination, configured cache-hit selection and nearest-rank quantiles.
- `src/modules/region-lab/engine/measured-calibration.ts:24-36`: private generated-plan restrictions.
- `src/modules/region-lab/engine/empirical-calibration.ts:38`: private empirical boundary, not ordinary API support.
- `src/modules/region-lab/region-policy.ts:29-35`, `:184-195`: resource admission and immutable trusted-profile checks.
- `calibration/region-lab/lib/v6-method.mjs:39-46`: historical frozen-rule/resource checks; retained unchanged.

Backend `src/` references above are relative to `nest-boilerplate/nest-boilerplate/`. Citations describe inspected source, not newly executed verification.
