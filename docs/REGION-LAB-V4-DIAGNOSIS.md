# Region Lab v4: saved-evidence diagnosis

Date: 2026-11-29, Asia/Dhaka. Run: `stage8-v4-20261129-125605`.

The campaign remains **FAIL**, acceptance=false and productionCalibrated=false. Collection succeeded for all 112 cells. This diagnosis explains observed mismatches; it does not repair, rescore, refit or renew the consumed campaign authorization.

## Findings and confidence

| Finding | Evidence | Interpretation |
| --- | --- | --- |
| Worker occupancy is incompletely represented | Physical worker dispatch-to-completion spans exceed fitted CPU processing; the numerical mapping uses CPU demand and puts a residual at client return | Confirmed representation gap. Its exact contribution to each failed result is not isolated by this analysis |
| PostgreSQL demand varies with offered load | Frozen fitting mean 17.7706 ms; heldout-1 means 16.9044/16.7878/16.8300 ms; heldout-2 means 15.8843/15.8911/15.8860 ms | Confirmed descriptive shift. A fixed independently sampled distribution cannot reproduce every load regime; timer/OS/database causes remain unproven |
| Cache success cohorts differ | Measured successful requests are all hits; model has successful slow misses | Confirmed mechanism for the large p95 change, with routing/queue history and occupancy as candidate causes |
| Overload leaves too few successful observations | Single high-load cases have zero successes; replica/pool high-load cases have zero or very few | Correctly inconclusive latency metrics; not missing collection and not grounds for imputing percentiles |
| Some saturation bounds are too separated to pass | Overlapping measured/model intervals have worst-case separation above 15% | Correct frozen-rule inconclusive result; no threshold or interval substitution |

No production algorithm was changed. No complete root-cause attribution or successful repair is claimed.

## 1. Worker occupancy versus a return delay

The physical Fleet reserves a worker, posts its job, and releases that worker only after receiving its completion message. The CPU timer records a narrower interval inside that round trip. Under sustained backlog, inter-job dispatch/message gaps reduce effective capacity.

For the cache fitting cohort (473 backend jobs):

| Interval | Mean |
| --- | ---: |
| Recorded CPU processing | 10.003875 ms |
| Reserved worker round trip | 10.206164 ms |
| Round-trip minus processing | 0.202289 ms |

In the seed1103 cache heldout-2 cohort, corresponding means are 10.004525 ms and 10.149180 ms. Successive queued CPU jobs also have a mean 0.148540 ms gap between the previous processing end and the next processing start. These spans overlap conceptually: **do not add the full round-trip residual and the inter-job gap together**.

Replica fitting round trips similarly average about 10.211–10.214 ms, versus 10.003 ms CPU processing. The high-load replica observations retain roughly 0.10–0.11 ms round-trip residual per job.

The numerical adapter uses fitted CPU processing as the pool's service demand. Its separately fitted client observation complement is applied once at return, without holding the server slot. That can account for a request's own overhead at low load while failing to reproduce its cumulative effect on following queued jobs.

A synthetic arithmetic counterexample verifies the distinction: ten serialized jobs with 10 ms service plus 0.2 ms occupied overhead complete the last job at 102 ms. Ten 10 ms jobs with a single 0.2 ms return delay finish the last observation at 100.2 ms. An intentional assertion equating them fails. This is a conceptual check, not a measured benchmark or simulation replay.

Source trace:

- `calibration/region-lab/lib/fixture.mjs`: Fleet completion handler, enqueue and dispatch (around lines 222–307); stage recording around line 438.
- `calibration/region-lab/lib/fixture-worker.mjs`: processing timer and completion message (around lines 55–100).
- `calibration/region-lab/lib/model-adapter.mjs`: CPU demand mapped to app/backend pools (around lines 319–389).
- `calibration/region-lab/lib/model-adapter-v3.mjs`: fitting-only observation complement and private input channels. The v4 wrapper intentionally reuses this numerical mapping.
- Backend `src/modules/region-lab/engine/component-engine.ts`: startCall/dispatch and return observation delay (around lines 577 and 933).

Any future repair must define exactly which intervals occupy a resource and reconcile the observation complement to avoid counting the same overhead twice. Do not simply inflate every service time or add the heldout residual to the frozen fit.

## 2. Cache: why 0.33 ms becomes 613.73 ms

At 550 rps, seed1103:

| Outcome | Measured | Saved numerical prediction |
| --- | ---: | ---: |
| Successful requests | 13,439 | 14,229 |
| Successful cache hits | 13,439 | 13,489 |
| Successful cache misses | 0 | 740 |
| p95 successful latency | 0.332180 ms | 613.725799 ms |
| Error ratio | 19.771954% | 15.055818% |

The 740 successful misses are 5.2006% of predicted successes. They move the 95th percentile into the slow cohort. By contrast, seed3301 has 368 successful predicted misses out of 13,558 successes (2.7143%): p95 remains under 1 ms despite slow successes. Seed2207 has no successful predicted misses. A passing p95 for those seeds therefore does not prove that their miss path matches the physical queue.

Measured backend queue wait averages about 1,252–1,261 ms across these three cohorts, beyond the 1,000 ms client deadline. Admitted work still completes later; late completion is not a successful client response.

The physical and numerical paths deliberately use independent cache decisions. Reconstructed deterministic labels match saved numerical hit counters. For seed1103, during the first measured five seconds, the physical stream selects 549 misses and the numerical stream 488; their warmup miss histories differ too. This is a documented stochastic-method difference, not an assertion that independent sampling is itself a code defect. It combines with near-capacity queue history and the occupancy gap. Their individual contributions require a future controlled experiment.

The synthetic percentile check keeps 95 fast/5 slow observations on the fast p95, while 94 fast/6 slow places p95 in the slow group. No old prediction was rerun to produce this illustration.

## 3. PostgreSQL: demand shift and amplified queueing

All three 80 rps pool cases succeed for every offered request, but fail p95 accuracy:

| Seed | Measured p95 | Predicted p95 |
| --- | ---: | ---: |
| 1103 | 40.5329 ms | 51.0550 ms |
| 2207 | 44.4798 ms | 61.9715 ms |
| 3301 | 44.0518 ms | 65.1031 ms |

The fitting database mean is 17.7706 ms. At 80 rps, physical means are about 16.8–16.9 ms, with observed mean queue wait about 6.53–7.56 ms. At 220 rps, physical means tighten to approximately 15.89 ms, and mean queue wait exceeds 1,009 ms. The unchanged model uses the fitting distribution at both rates. Small service-demand differences can produce much larger queue and deadline differences near saturation.

At 220 rps, measured successful counts are 43/21/23; predicted counts are all zero. Completion-window throughput therefore fails the fixed relative gate. A small absolute throughput is not exempt from that gate.

The workload is `pg_sleep` through a real PostgreSQL connection pool. Saved timings establish a load-dependent shift, but do not isolate whether timer coalescing, scheduling, query turnaround, connection behavior or correlations caused it. Do not label any of these as proven. Do not refit a faster distribution from these validation samples.

## 4. Replica overload and inconclusive latencies

At 220 rps, measured successes are 3/0/10 for seeds1103/2207/3301; saved predictions are 0/0/154. Physical CPU means remain near 10 ms, but workers also pay the occupancy overhead above. Physical and numerical per-replica choices are independent; reconstructed numerical choices match saved per-app offered counts.

Both facts can affect rare on-time completions when queues are near the deadline. This diagnosis does not prove an incorrect load-balancer algorithm. The seed1103 and seed3301 completion-window throughput failures remain failures. Seed2207 and the three overloaded single-worker comparisons remain individually inconclusive because required latency evidence is insufficient. Pool/replica comparisons classified FAIL also retain their inconclusive latency checks; an overall failure does not erase them.

## 5. Saturation: all eight inconclusive gate entries explained

There are nine distinct family/seed ladders. Each is reused for two heldout cases, yielding 18 gate entries; eight inconclusive entries represent four distinct inconclusive ladders.

| Ladder | Measured bracket (rps) | Predicted bracket (rps) | Worst-case separation |
| --- | --- | --- | ---: |
| Single, seed1103 | 89.9801–99.9779 | 99.9779–109.9757 | 22.2222% |
| Pool, each of three seeds | 123.7998–135.0543 | 112.5453–123.7998 | 16.6667% |

The intervals touch, so minimum separation is zero; maximum separation exceeds 15%. The frozen interval rule correctly returns inconclusive. The remaining five distinct ladders pass, accounting for ten gate entries. No missing ladder, malformed evidence or nonmonotonic rung explains these eight inconclusives.

## Verification and retained evidence

Audit directory: `docs/audit/region-lab-calibration-2026-11-28/v4-diagnosis/`.

- Detailed cohorts: `stressforge-v4-diagnosis-summary.json` (15 saved heldout cells).
- Saturation: `v4-saturation-summary.json` (all nine distinct ladders).
- Reconstructed choices: `v4-decisions-summary.json` (six cache/replica cells; no queue simulation).
- Occupancy: `v4-occupancy-summary.json` (eight selected fitting/validation cells).
- Checks: `v4-diagnosis-checks.json`; 323 artifact byte hashes plus 94 frozen source hashes verified. Report, measurements, protocol and Node runtime unchanged.
- Reproduction scripts are saved with the same directory. They read saved evidence and write only diagnosis summaries; they never launch fixtures, fit profiles or execute the numerical simulator.

The initial staging summary used a per-call sandbox temporary directory, so its later read returned ENOENT. It was regenerated at the persistent staging path and all diagnostic checks then passed. This tooling-path correction did not touch measured evidence or campaign results.

## Next engineering sequence (not activated)

1. Design a versioned resource-occupancy model that separates queue wait, occupied overhead, actual processing and client-only return delay. Prove interval accounting and prevent double counting with small synthetic checks.
2. Design controlled tests for PostgreSQL demand stability and timing correlations across load. Choose a defensible fixture/model contract before fitting new data; do not select constants to match this failed validation set.
3. Decide how a future protocol will handle independent routing/cache variability around deadline and percentile boundaries. Keep every failure; do not pick favorable seeds or silently pair streams.
4. Address evidence sufficiency and capacity-interval resolution explicitly in a new proposal. Keep current limits and current outcomes intact. Any changed workload, method or gate requires a new exact protocol and owner approval.
5. Only after engineering checks and separate measurement authorization, run a fresh fitting/validation campaign. The v4 validation set is already observed and cannot serve as untouched acceptance evidence for a repair designed from these findings.

Stage8 acceptance remains incomplete. No retry, source repair, refit, model replay, commit or push occurred during this diagnosis.
