# Region Lab saved-campaign diagnostics R1

Status: **source implementation and offline analysis complete; historical numerical acceptance remains false.** No physical execution, native compilation/loading, services, provider calls, Colab, receipt activation, commit or push.

This is an additive diagnostic checkpoint against committed campaign `r2`, repository checkpoint `4892ec608d79f80f3f0fef5836905103616f0d34`. Frozen Stage 8/9 evidence, campaign code, fits, captures, reports and all acceptance/safety gates remain unchanged.

## Retention implemented

New source: `calibration/region-lab/pilots/service-variability-diagnostics-r1/`. The versioned `retainOutcome` interface and offline CLI retain each cell/candidate/seed outcome once. Successful records contain the complete returned prediction (including engine raw result), full scenario, independently re-adapted input hash, Node/binding identity, fit/plan/capture hashes and source/method/data provenance. Error records retain a sanitized code and any available prediction as unverified, without automatic retry or fallback. Record and artifact hashes expose tampering; identity and raw-summary checks reject swapped seeds, fits, inputs, bindings or metrics.

These records are **offline reconstructions**, not newly recovered original prediction files. The old evaluator did not persist full predictions. The new implementation explicitly labels that distinction rather than rewriting the campaign report. The frozen physical runner is unchanged; a later physical campaign must explicitly bind the new retention interface if it is to retain predictions directly during evaluation.

The unchanged pinned JavaScript V2 engine/adapter was used sequentially under a 256-MiB Node old-space ceiling, with no engine clock, heap, seed, event or result-budget overrides. TypeScript transpilation took place in memory through the existing allowlisted binding; no native compiler or DLL was invoked. Actual reconstruction dependencies are recorded by 97 CommonJS file hashes and verified unchanged afterwards. Original campaign dependency bytes were not retained, so those current hashes are not presented as original-execution attestation.

## Verified output

- **108/108** full prediction records; **0** prediction errors; **108/108** comparisons match the historical status, reasons and p95 relative error.
- **27 distinct scenarios** across the 108 records. Constant-family M/D parity and repeated same-seed scenarios are grouped explicitly; these records are not 108 independent numerical experiments.
- Two fitting-family analyses and all 18 held-out queue analyses retained; no selection of only the failed cells for resampling.
- **115 artifacts**, **1,713,350 bytes** (about 1.63 MiB), in the new `docs/audit/region-lab-service-variability-diagnostics-r1/run1/` directory. The historical campaign's 64-MiB cap and files are untouched. The new analysis has its own separate 64-MiB output cap.
- Independent reread verified all 108 record/context/input hashes, all 114 listed artifact hashes, 97 dependency hashes, **469 protected repository files** (including the original 224 protected inputs and saved campaign evidence) plus the qualified external V6 DLL hash.
- Actual offline analysis duration: about **58.4 seconds**. This is analysis runtime, not a new physical calibration observation or performance qualification.

Primary artifacts: `run1/prediction-index.json`, `prediction-000.json` through `prediction-107.json`, `fit-stability.json`, `queue-uncertainty.json`, `loaded-dependencies.json`, `method.json`, `provenance.json` and `result.json`. Independent verification is in the parent audit directory's `artifact-verification.json`.

## Fixed exploratory method and limitations

`method.json` was pinned before this offline computation, but the investigation itself is **post-hoc**, chosen after the campaign failures were known. It is not a preregistered confirmatory experiment.

For every fit family and held-out cell, circular moving-root block bootstrap uses fixed block lengths **32, 128 and 512 roots**, **256 resamples** per eligible length, independent deterministic diagnostic seeds and nearest-rank 2.5th/97.5th percentiles. The full chronological sequence is sampled in contiguous blocks; app/stub/hold fitting observations stay paired. Sizes with fewer than eight nominal blocks receive `INSUFFICIENT_BLOCKS` and no interval. No largest/best interval is selected to make a prediction pass.

The intervals below are **conditional exploratory bootstrap ranges**, not calibrated 95% coverage guarantees or new pass marks. Circular wrapping and block joins are artificial; block size is a sensitivity parameter; host nonstationarity and fitting/prediction-stream uncertainty are not jointly propagated. The original whole-cohort 1000-success floor and all original latency/error/throughput comparisons remain unchanged. Short blocks and descriptive quarters are not independent acceptance samples. A prediction inside or outside a range neither reverses nor proves the cause of a historical failure.

## Exact failing predictions now retained

| Cell / metric | Physical value | Failing prediction(s) | Original acceptance boundary |
| --- | --- | --- | --- |
| C/0.80/2 p50 | 52.046 ms | seed 271828: **61.511 ms**; seed 161803: **61.044 ms** | upper 59.853 ms |
| V/0.20/1 p95 | 75.065 ms | seed 271828: **59.686 ms** | lower 60.052 ms; miss 0.366 ms |
| V/0.80/3 p95 | 213.588 ms | seed 271828: **276.978 ms** | upper 256.306 ms; miss 20.672 ms |

C/0.80/2's p50 values were previously only bounded by the saved comparisons. The reconstructed exact values reproduce the original P50 failures; no old result is changed. The variable-service p95 reconstruction also agrees with the earlier algebraic recovery from the shared-seed comparisons.

## Queue-aware range sensitivity

| Cell / metric | 32-root blocks | 128-root blocks | 512-root blocks |
| --- | --- | --- | --- |
| C/0.80/2 p50 | 48.789–56.259 ms | 49.087–56.153 ms | 48.514–58.151 ms |
| V/0.20/1 p95 | 65.273–85.852 ms | 66.527–86.588 ms | insufficient: 2 nominal blocks |
| V/0.80/3 p95 | 190.106–240.857 ms | 181.987–271.758 ms | 176.454–273.005 ms |

Every failing prediction is outside all reported ranges for its affected metric. This does **not** constitute a formal significance test: the ranges describe only resampling of each saved physical cohort, not combined uncertainty of two independently generated queues and the fitted profile. It does strengthen the reason not to dismiss all three misses as obvious physical sampling noise.

Waiting-time lag-one correlations are 0.917 for C/0.80/2 and 0.925 for V/0.80/3; at lag 128 they are 0.097 and 0.025. The original request counts therefore cannot be treated as independent tail observations. The much wider high-load p95 ranges under longer blocks show why root-IID intervals would be inadequate here.

## Fit stability

| Family | Recorded fit | 32-root exploratory range | 128-root exploratory range |
| --- | --- | --- | --- |
| C app mean | 20.151 ms | 20.123–20.186 ms | 20.124–20.184 ms |
| C app CV | 0.03196 | 0.02506–0.03915 | 0.02512–0.03892 |
| V app mean | 20.236 ms | 19.467–21.093 ms | 19.579–20.802 ms |
| V app CV | 0.72434 | 0.67447–0.77742 | 0.67768–0.76942 |

Both fit samples are too short for the configured 512-root/eight-block requirement. The constant target is exactly 20 ms, but its measured fitted mean includes scheduler/service-timer overhead. Its held-out C/0.80/2 app mean is **20.071 ms**, below the conditional fitting-mean ranges; the total fitted hold is 0.368% above this held-out mean hold. That supports a real timing-profile difference between the saved fitting and held-out captures, without proving its exact temporal cause.

Variable-service quarter app means range **19.023–21.083 ms**, with quarter CV **0.655–0.789**. Its held-out V/0.20/1 CV is 0.786, versus fit CV 0.724; the held-out CV itself is uncertain and no formal equality test was performed. At V/0.80/3 the fitted total hold is **25.279 ms** versus measured **24.878 ms** (1.612% excess). Thus a single frozen point fit omits visible fitting-sample variation and differences in timing overhead.

## Saved-stream decomposition

Descriptive FIFO arithmetic uses only recorded arrivals and service timings, maintaining pre-measurement queue state. It does not use the production engine's independent arrival streams, does not introduce new random inputs and is not a new admission/deadline validation oracle. It is limited to the recorded all-success traces.

| Cell | Recorded latency | Nominal target-service FIFO arithmetic | Fitted-mean-rescaled target arithmetic |
| --- | --- | --- | --- |
| C/0.80/2 p50 | 52.046 ms | 51.266 ms | 52.895 ms |
| V/0.20/1 p95 | 75.065 ms | 74.990 ms | 74.494 ms |
| V/0.80/3 p95 | 213.588 ms | 213.095 ms | 228.202 ms |

For the variable-service failures, nominal target arithmetic is within 0.5 ms of the physical p95. Timer overhead is not their dominant latency explanation. Correcting only the realized mean toward the fitted mean also does not bridge the full gap to the failing predictions. Remaining candidates include independently realized arrival/service stream effects and distribution/model approximation. These computations do not isolate a causal simulator defect or establish that longer physical windows alone will suffice.

## Tests and retained regression issue

- New suite: **35/35 PASS**, including **8/8 baseline-gated in-memory code mutations**, provenance rejection, full error/failed-outcome retention, deterministic block behavior, insufficient-block refusal, paired fitting observations, serial-dependence sensitivity and artifact bounds.
- Unchanged R2 suite: **46/46 PASS**, including its existing 13 faults and 108-prediction synthetic matrix.
- Unchanged campaign-r2 suite: **5/6 PASS**. Initial combined invocation from the staging cwd produced an ENOENT in its repository-relative test (combined 86/87); this operator invocation error is retained in `regression-tests.tap`. Correct-cwd rerun reached the actual remaining historical assertion: `campaign.test.mjs:366` expects `approval.authorized === false`, but the completed campaign's receipt is authorized. Its old inactive-receipt expectation was not edited, suppressed or reset. See `campaign-correct-cwd.tap`. This is a reported legacy regression limitation; no completely green combined-suite claim is made.
- Six new JavaScript modules syntax-checked. No production code, prior tests, receipt or safety rule was changed.

## Decision and next scope

The retention gap is closed for offline reconstruction and the reusable new source interface. The original status remains **engineering valid; demonstrated profile improvement; numerical acceptance false; release acceptance false; production calibrated false**.

Do not rerun only the failed cells, select new favorable seeds, loosen gates, refit on held-out data, or promote the profile based on bootstrap overlap. A useful next separately scoped step is a source-only follow-up design separating fitting uncertainty, prediction-stream uncertainty and host timing differences, with full prediction retention and a predeclared joint analysis. Any later physical collection needs a new packet and explicit authorization. The historical inactive-receipt test requires a separately reported/approved lifecycle-aware test change if a green historical suite is needed; it is outside this preservation-only task.

All new source, audit and report files and shared status updates are uncommitted. No unrelated proposal was edited.
