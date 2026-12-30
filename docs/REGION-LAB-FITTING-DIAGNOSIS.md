# Stage8 fitting rejection diagnosis

Run: stage8-20261128-232919. Descriptive inspection only; no new measurements, refitting, model edits or acceptance claim.

All eight saved raw artifact byte hashes match measurements.json. Each eligible sample set uses the same fitting measured-arrival roots and sent-root selection as fitCell. Full per-stage counts, means, CV, min, median, p99 and maximum are in fitting-diagnostics.json. Raw collections passed their existing collection-validity checks; that does not establish instrumentation accuracy or successful model calibration.

## Findings

19 stage distributions violate the supported fitting domain across eight cells. The failures concentrate in synchronous controller, Map lookups, cache lookup and queue acknowledgement bookkeeping. They are real short measured spans, not known unit-conversion mistakes. performance.now and the subtraction remain in milliseconds; PostgreSQL sleep converts configured milliseconds to seconds explicitly.

Examples: single/controller mean0.000516694ms (0.517us), CV5.758; single/db mean0.000612602ms (0.613us), CV2.238. The first violates approved CV<=3; the second has variable mean below the engine lognormal minimum0.001ms (1us). Both rejection reasons are justified by the current rules. Main CPU processing averages approximately10ms and fits these bounds; real PG service averages17.86ms including query/loopback overhead and fits. These main-stage observations do not validate complete paths.

The constant/variable choice and CV ceiling are explicitly frozen in protocol.fitPolicy.method. component-input.ts restricts lognormal mean>=0.001ms and CV0.01..3. fitProcessing rejects samples outside those domains. Sub-microsecond operations have occasional much longer observed spans; the relative scatter is high. Timer granularity, JIT, allocation, garbage collection and scheduling are plausible contributors, but the retained evidence does not isolate their individual causes. No claim that these are clean intrinsic service-time distributions is justified.

## Implementation finding

The central problem is a fixture-to-model compatibility gap in the prepared calibration design: directly instrumented micro-operations cannot all be represented by its approved family of distributions. No verified arithmetic or units defect was found that would solve these rejections while preserving all approved fitting rules. The previous green correctness suite established rejection behavior, not empirical representability. Do not clip CV, round tiny means upward, force a constant, drop outliers/stages, pool held-out data or substitute configured demands to obtain a pass.

## Concrete next scope for separate review

Preserve both original campaigns as inconclusive. Before another measurement attempt, review a revised calibration method for nuisance microstages. One candidate is bounded empirical service-time distributions built solely from fitting samples, preserving zero/tiny samples and tails, with explicit clock-resolution and sample/storage limits. This requires numerical-engine/schema/sampler work, deterministic replay and boundary tests, and a new approved protocol/source freeze; it is NOT an implementation correction under the current approval. Empirical resampling alone does not prove the traces represent intrinsic demand or solve correlated timing noise. Another option is a separately specified fixture with realistic measurable work per stage; that changes the workload and needs fresh approval too.

Keep existing throughput/latency/error tolerances and all-case failure retention in any proposal unless explicitly reviewed. Neither option guarantees acceptance, fixes the limited host RAM, or authorizes an automatic retry. Do not retroactively accept this data. Only after a concrete revised design is approved should implementation and a new registered campaign proceed.
