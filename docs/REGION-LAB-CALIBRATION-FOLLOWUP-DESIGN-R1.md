# Region Lab calibration follow-up design R1

**Status: proposed source-only design, not an executable or registered campaign.** This task creates documentation, non-executable design data and read-only consistency evidence only. No new predictions, bootstrap analyses, implementation, physical measurements, native compilation/loading, services, provider calls, receipt activation, commit or push are authorized or performed.

Machine-readable design: `docs/audit/region-lab-calibration-followup-design-r1/design.json`, SHA-256 `d6b1da79d4701c5bd333c842901c051d162605f1ed728b429783bee716e8a1c8`. Its authorization fields are false and authorized attempts zero. `preservation.json` freezes the prior campaign/diagnostic evidence; `design-checks.json` records document/data/count/hash consistency checks, not execution qualification.

## 1. Question and current evidence

Campaign-r2 collected all 20 cells successfully and demonstrated input-profile improvement, but three held-out cells failed strict numerical acceptance. Diagnostics R1 retained 108 reconstructed predictions with zero historical-comparison differences; they represent 27 distinct scenarios. C/0.80/2 p50 predictions are 61.511/61.044 ms versus measured 52.046 ms; V/0.20/1 p95 is 59.686 versus 75.065 ms; V/0.80/3 p95 is 276.978 versus 213.588 ms. Original numerical/release acceptance and production-calibration flags remain false.

Conditional moving-block ranges did not include the failing predictions, but they omitted joint fit/prediction uncertainty and had no calibrated coverage guarantee. The constant-family fitting mean also differs from later held-out service timing. Existing family/load/time ordering is confounded, so the saved data cannot isolate a causal timing-drift mechanism.

The follow-up asks three separate questions:

1. With the point fit and exposure fixed, how much do predictions vary over a fixed public seed panel?
2. With exposure still fixed, how much does a fitting-only profile perturbation change predictions, and how does it interact with seed choice?
3. Do measured service overshoots vary over collection time, and would paired repeat workloads support that interpretation if later physical confirmation is justified?

This is a **bounded sensitivity investigation**, not a new acceptance rule, power calculation or claim that longer windows will solve the misses.

## 2. Preserve the numerical and resource authority

All 27 R1/R2 rule values are copied unchanged into `design.json`, canonical hash `475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005`. In particular: throughput 10%; p50 max(1 ms, 15%); p95 max(2 ms, 20%); errors max(0.01, 20%); 1000-success tail floor; 20% improvement threshold; original six-variable/high-load-cell improvement aggregation; engine 45 s / 256 MiB / 2,000,000 events / 2-MiB result and 90-KiB input ceilings. Historical gates and reports are never recomputed into a favorable replacement verdict.

Future physical prerequisites remain 2048 MiB available before / 1536 MiB during, 4 logical CPUs, AC, 500-ms monitoring with at most 1000-ms gaps, generator p99/max 5/50 ms, qualified Job flags 0x2308 with 256-MiB aggregate/per-process commitment and two active processes, 300000-ms campaign-type Job work maximum and 30000-ms cleanup maximum. Committed memory is not an RSS cap. The separate R3 engineering-case 90000-ms bound stays unchanged; proposed 265000-ms probes cannot be routed through that shorter engineering-case runner.

An exploratory interval, a good seed median, a favorable fit perturbation or a completed drift check cannot convert `numericalAccepted`, `releaseAccepted` or `productionCalibrated` to true. Any later confirmatory numerical campaign needs its own explicitly reviewed registration while retaining the original strict criteria; this document is not that registration.

## 3. Offline phase A: public-seed sensitivity

Use both C/V families, all three registered load labels 0.20/0.50/0.80 and M/D candidates. Retain the original three seeds **314159, 271828, 161803** for an exact legacy comparison panel. Add nine prospective nominal-panel seeds:

`1201613866, 138893651, 4082020412, 1851003110, 2142168945, 2590119878, 353045902, 1977935729, 1762966055`.

They are fixed from the documented SHA-256 namespace before observing any of their predictions. All fit, model and physical-workload stream namespaces are distinct; zero or an unintended seed collision invalidates the design rather than triggering outcome-driven replacement.

Count: **2 families × 3 loads × 2 candidates × 12 seeds = 144 role records**. Each prediction is compared descriptively with all three existing held-out captures in the corresponding family/load group; 432 comparisons are correlated comparisons, not 432 independent experiments. Repeated/identical scenarios must be grouped by canonical scenario/input hash.

Report every seed's offered/success/failed/unresolved counts, throughput, p50/p95, loss against each observation and original comparison reasons. Summaries may show finite-panel ranges, moments and ranks, but do not estimate a population pass probability from 12 fixed seeds. The public seed affects simulator stochastic draws; the panel does not isolate arrival randomness from service randomness or assert root-for-root common random numbers across M/D.

## 4. Offline phase B: crossed fitting-only perturbations and new seeds

For each original fitting capture only, retain the original service-start cohort and paired app/stub/hold sample ordering. Use circular moving-root block lengths 32 and 128. Each currently has at least eight nominal fitting blocks. Keep the original 512-root panel marked insufficient; do not shorten its minimum-block requirement to make it usable.

For each family/block length, use **eight draws**, indexed 0–7, with their exact seeds recorded in `design.json` (32 derived profiles total). The draw uses all fitting-sample positions through contiguous circular blocks, paired across app/stub/hold. Derived profiles carry a new diagnostic-derivation identity, source capture/sample hash, block length and resampling seed; they must never masquerade as new physically fitted artifacts or overwrite `fit-C.json`/`fit-V.json`.

Cross every derived profile with all three loads, both candidates and four additional disjoint seeds:

`2567038281, 1104184792, 1401891711, 2855757875`.

Count: **2 families × 2 block lengths × 8 fit draws × 3 loads × 2 candidates × 4 seeds = 768 role records**, compared against the corresponding three saved observations (2304 correlated comparisons).

Fit-derived app mean/CV and stub mean/CV enter ordinary custom profiles. Preserve the existing M/D distinction: C remains a constant-app control in both candidates; V/M is mean-only and V/D lognormal. Stub selection and parameters are identical for each paired M/D comparison, including the existing CV 0.01 switch. Invalid, ineligible, non-finite or inadmissible draws are retained as errors; never clamp, redraw or select favorable profiles. No held-out or prospective drift-probe data may enter these profiles.

Eight fit draws and four joint seeds are deliberately modest for an initial screen. They are **not sufficient by declaration for a calibrated joint 95% interval** or a probability-of-acceptance claim. All block panels are reported separately; shared fitting data do not turn resampled profiles into independent physical training campaigns.

## 5. Required new builder and exposure control

The frozen R2 pilot adapter admits only the three original seeds and enforces rate = rho × 1000 / the same fitted total mean. Expanding its seed allowlist or passing perturbed fits to it would either weaken an old contract or unintentionally change arrival rate. Neither is allowed.

A future implementation must therefore add a **separate diagnostic scenario builder and record schema**, using the unchanged public `adaptRegionalScenarioV2`, event estimator and engine. This is not permission for a private calibration hook, widened production budget or bypass of the old adapter. The old builder, `validateFit`, seed list, scenario identity and legacy tests stay unchanged.

`fixedExposures.familyLoadAnchors` binds the exact original rate, warmup, measurement, drain, deadline, queue capacity and rate-anchor fit hash for each family/load. Hold these fixed while perturbing the service profile; otherwise the supposed fit sensitivity would partially cancel itself by renormalizing load. Measurement stays **189000 ms for C / 190000 ms for V**, with warmup 20000 ms and drain 5000 ms. Effective utilization under a perturbed profile is a diagnostic output, not something to normalize back to the load label.

The new record must distinguish the frozen rate-anchor fit from the candidate profile derivation. It must retain the full public scenario, adapted input, profile/sample derivation, seed, immutable source/dependency identities, raw result and errors. Nominal legacy-seed scenarios must be byte/canonical-hash identical to the existing adapter's output, and reconstructed comparisons must reproduce the old records before the expanded grid is admitted. C/M versus C/D controls must remain identical. Actual adapted-input hashes must be checked, not accepted from a caller assertion.

## 6. Finite-grid decomposition and interpretation

For each family/load/candidate and block length, let y[b,s] be p50 or p95 in the complete 8-fit × 4-seed grid. Compute overall mean m, row means f[b] and column means g[s]. Report:

- Fit mean square: average_b (f[b] − m)^2.
- Seed mean square: average_s (g[s] − m)^2.
- Interaction mean square: average_b,s (y[b,s] − f[b] − g[s] + m)^2.

Their sum equals the finite-grid total mean square for a complete balanced grid. This is an algebraic descriptive decomposition, not an unbiased population variance-component estimate or causal separation of individual RNG streams. Report the same paired-grid loss difference between M and D against each saved observation without treating the three observations as extra independent seed draws.

If a grid contains errors, missing results, unresolved roots, null p95 or failed sample/admission checks, preserve its full missingness pattern and mark the decomposition unavailable. No imputation, complete-case cherry-picking, favorable seed replacement or pooling of different block lengths is permitted. A descriptive mean must not hide original per-seed failures.

## 7. Offline phase C: timing-residual analysis

From all saved fitting and held-out captures, compute ordered app duration minus its recorded service target, stub duration minus its recorded 5-ms target, and hold minus app/stub duration. Check accounting identities and separate queue waiting and dispatch lag from occupied-service overshoot; do not count timing overhead twice.

Report paired components, descriptive quarters, serial dependence and all fixed block-size sensitivities with sample counts and insufficient-block labels. Timing differences in the existing fit-first, family/load-ordered collection are descriptive: load, family, session position and host conditions are confounded. Do not infer that a RAM difference, Windows timer policy or a particular process caused the drift. Do not refit the primary profile on held-out residuals.

## 8. Optional later physical timing-drift probes

Only if the offline screen leaves a question worth measuring, propose a **fresh six-probe diagnostic registration**, not a rerun of failed held-out cells:

| Order | Position | Family | Shared workload seed |
| --- | --- | --- | --- |
| 1 | early | C | 1618434440 |
| 2 | early | V | 2381906823 |
| 3 | middle | V | 2381906823 |
| 4 | middle | C | 1618434440 |
| 5 | late | C | 1618434440 |
| 6 | late | V | 2381906823 |

Within each family, arrivals and service targets are **identical across positions**, intentionally reused under distinct observation IDs. This reduces workload-realization confounding; it is not three independent arrival streams. The C workload has a 20-ms app target; V uses the original 20-ms / CV 0.75 truncated target family. Both retain the positive 5-ms stub, 5 rps, 20-s warmup, 240-s measurement and 5-s drain. Each planned worker window is 265 s, below the 300-s campaign/V6 ceiling; all six total **26 min 30 s of planned worker windows**, excluding startup, checks and cleanup. These are estimates/design arithmetic, not executed timing measurements.

Use a new versioned probe schema and collector; do not add unregistered IDs/phases to the frozen campaign's `CELL_ORDER` or bypass its validation. Pair the exact scheduled-root cohort across time positions and compare per-root timing residuals, with the same resampling indices across paired observations. If roots, targets or required service stages do not match/complete, retain the outcome and mark paired inference inconclusive rather than silently dropping pairs. Tail acceptance still needs the existing 1000-success floor; no window extension or retry is allowed to rescue it.

The probes are **not training data, held-out acceptance replacements or a way to refresh fits until they pass**. No artificial memory/CPU pressure, Defender/service changes, new unqualified observer or expensive telemetry loop is proposed. Keep observer implementation and metadata allowlist consistent across positions. Results apply only to those recorded conditions, not every laptop/session or production capacity.

A physical packet still needs qualified source/host compatibility, exact precomputed workload plans and hashes, seed/target identity tests, mandatory retention, byte admission, cleanup/failure checks, inactive receipt, exact review and separate owner authorization. Current authorized probes: **zero**. No native rebuild or physical invocation is part of this design task.

## 9. Feasibility on the 8-GB laptop

Default path is offline-only, one JavaScript calculation at a time, 256-MiB Node old-space ceiling, no Docker, database, browser, GPU, Colab or service stack. Old-space is not a bound on total process RSS; memory fit is not certified by this document.

The 912 role records are split into **19 logical offline batches of at most 48** (3 nominal + 16 joint). These are not 19 physical runs or 19 required standalone PowerShell invocations. The proposed offline study allows at most **three separately registered calculation invocations**, each capped at **300000 ms including persistence/finalization**, and **900000 ms cumulative active invocation time**. These are proposed new-study scheduling allowances, not a change to any existing R1/R2/R3 invocation's budget. Authorization for them is currently zero.

Batch boundaries never reset an invocation deadline. Admit a new prediction only with at least 75000 ms remaining (the unchanged 45000-ms engine maximum plus up to 30000 ms finalization reserve). Stop before starting work that cannot fit. A later registered slot may continue only work never started; completed or failed prediction records cannot be retried. Exhausting the three slots leaves the study incomplete rather than extending a deadline. A future supervisor/checkpoint implementation must prove these rules with fake-clock and deliberate-fault tests; no enforcing orchestrator exists or is qualified by this document. Existing 108-record reconstruction took 58.4 s; linear scaling suggests roughly eight minutes of comparable calculation, but new builders, dependencies and host conditions make this an unmeasured estimate, not a promise.

New-study artifact storage has one **cumulative 64-MiB cap across every offline batch and any optional probes**, with no per-batch reset. Existing raw captures are referenced by immutable hashes rather than copied. Before any offline call, reserve the 3-MiB full-record envelope plus 64 KiB for failure metadata; retain the original 2-MiB engine-result limit. Before a physical unit, calculate its prospective root cardinality and worst-case raw/collection/monitor/provenance byte bounds from the fixed plans. If the remaining budget cannot safely admit a unit, stop before it starts. Do not discard raw data, truncate predictions, silently partition away the cap or raise thresholds to finish the matrix. Typical observed record size is not a worst-case storage guarantee.

## 10. Implementation/review checklist and stop boundary

Future source-only implementation should add a separate builder, fitting-only draw planner, full retention integration, fixed-grid aggregator, timing-residual analysis and bounded budget/checkpoint logic. Offline tests must cover:

- Original three-seed scenario/input parity and unchanged all-27-rule hash; all new seeds admitted by the public uint32 schema.
- Fixed rate/window anchors under every fit draw; no hidden use of perturbed fit mean as rate denominator.
- Paired sample identity, training-only eligibility, every draw/error retained and no redraw/clamp.
- Full seed/profile grid, identity hashes, constant control parity and grouping of duplicate scenarios.
- Algebraic variance decomposition on hand-computed complete grids; refusal on incomplete grids.
- Explicit reconstruction versus direct-capture provenance; full raw/failed-outcome retention.
- Cumulative artifact reservation and 256-MiB sequential execution path; invocation deadlines never reset at batch boundaries, the three-slot cumulative bound is enforced, and original engine limits are preserved.
- Prospective probe target/arrival equality across positions, strict cohorts, legacy plan/receipt rejection, missing pairs and cleanup failures.
- Baseline-gated deliberate code faults demonstrating that those protections detect broken implementations.

The earlier `campaign.test.mjs:366` inactive-receipt expectation remains reported, unmodified and outside this design. Its lifecycle-aware correction requires separate approval; do not claim a fully green historical suite or reset the consumed campaign receipt.

## 11. Design consistency and preservation review

The non-executable design passed **24 consistency checks**, including the complete 27-rule hash, exact frozen exposures, seed derivation/range/collision checks, factorial/batch counts, training-only perturbations, timing and byte limits, paired-probe identity and inactive authorization. **Nine invalid-design variants were rejected**, covering execution activation, weaker RAM, seed replacement, rate renormalization, deadline resets, byte-cap increase, longer invocation/probe work and new acceptance gates. Three hand-computed finite-grid decomposition vectors matched the proposed algebraic identity. These are document/data checks, not tests of an implemented future executor or statistical-coverage qualification.

All **599 protected source/evidence files plus the qualified V6 binary** matched their hashes, including the existing diagnostics' source, 108 retained predictions, failed-test logs and the inherited Stage 8/9/campaign evidence. The only existing files edited are the claimed shared status/handoff/progress records. No prior source, test, fit, capture, receipt or gate changed. New design/report/audit files and shared records remain uncommitted; no unrelated proposal was edited.

Next owner scope: **source-only implementation and offline contract/fault tests for this new diagnostic design**. This does not authorize the 912-prediction screen or any physical probe today. New source, larger analyses, physical registration/execution and eventual product promotion remain distinct review boundaries. Existing Stage 8/9 work and the failed numerical acceptance decision are preserved.
