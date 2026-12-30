# Region Lab calibration pilot — positive-stub offline verification R2

2026-12-25. Status: **REQUESTED SOURCE-ONLY ADAPTER/PREDICTION REVISION VERIFIED OFFLINE**. This does not mean physical readiness, numerical acceptance, a deployed feature or general production calibration. The owner approved the positive-demand stub revision and offline verification only. Source baseline remains `ba246e651c7b4adc1f2ebe364bd28dfeb5819f20`.

## Changes and explicit timing amendment

New code lives only in `calibration/region-lab/pilots/service-variability-r2/`. The R1 namespace, failed logs, documents and audit are protected unchanged. The [R2 amendment](REGION-LAB-CALIBRATION-PILOT-AMENDMENT-R2.md) explains why the positive stage changes timing, load and observation windows; it does not silently substitute an epsilon into R1.

The independent reference now models app processing followed by a synchronous positive-demand acknowledgement stub. Each has a service slot and finite FIFO queue. App start/end, stub start/end and parent app release are separate raw fields. The app normally holds its slot through the stub; a parent deadline releases a waiting parent but leaves active stub processing occupied. Independent hand-computed traces cover processing/queued deadlines, late completion, overlapping parent/stub resource lifetimes and same-time priority.

Fit artifacts retain separate app/stub sample hashes, means, variability and observed parent hold. App demand is never response time or app-plus-stub hold. The model receives app and stub distributions separately; the load denominator is their sum, counted once. M and D use the identical fitted stub, and constant-family M/D scenarios/results remain identical.

The held-out duration follows a fitting-only rule targeting 1,500 expected offered roots at the lowest load, with the existing 1,000-success acceptance floor untouched. At nominal 20+5 ms timing it is 188 s, approximately 73 minutes for the future 20-cell matrix including warmup/drain. This is a reviewed design rule and estimate, not a current physical registration or permission to run.

The adapter now passes a public-schema-valid positive stub and the event estimator's required `runOptions`. V1 dispatch uses its required baseline mode. Prediction calls pass no custom clocks, heap readers, fault hooks or increased limits. The legacy guard still rejects zero stub processing demand.

## Verification and retained failures

Evidence is under [R2 audit](audit/region-lab-service-variability-r2/offline-verification.json).

| Check | Result |
|---|---|
| R2 first run | 42/45 pass, 3 fail: missing event-estimator `runOptions`; a one-second synthetic test violated the existing ten-second minimum |
| R2 second run | 44/45 pass, 1 fail: a one-success case incorrectly expected p95 despite the existing 1,000-success floor |
| Final pilot suite | **46/46 PASS**, exit 0; initial logs retained |
| Deliberate faults | **13/13 detected**, each gated by its passing unmodified baseline; disposable in-memory copies only |
| Complete offline prediction matrix | **108/108 verified**: 18 held-out cells × 3 seeds × M/D; ordinary admitted V2 scenarios, finite p95/sample floors, hash identities, conservation and zero remaining calls |
| Unchanged legacy engine suites | **5/5 PASS, 152/152 tests**, exit 0; no existing test edited |
| Syntax / rules / preservation | **8/8 module syntax PASS; all 27 R1 safety/accuracy rules equal; 155/155 protected files unchanged** |

The single-root oracle still checks p50=25 ms and **p95=null**. An additional nonqueueing 1,000-root case checks p50=p95=25 ms. This corrects the test to respect the engine's tail gate; no existing test, engine guard or sample threshold was weakened. The three R1 failing tests and their evidence remain intact in R1 rather than converted into green rejections.

The four added faults specifically detect stub double-counting as app demand, omitted/reduced stub demand, an app-only offered-load denominator, and premature parent slot release. The earlier nine check missing roots, generator/resource/monitor gates, percentile indexing, response-time fitting, held-out refitting, accuracy limits and source hash verification.

The 108 computations are synthetic offline predictions using synthetic fits, not 108 physical measurements. No assertion of empirical prediction accuracy is made. Five legacy numerical suites, if listed above as passed, cover the Standard engine, Region Lab foundation, queueing, components and regional behavior; the full deployed application and all extension workflows were not requalified here.

## Preservation and remaining boundaries

R2 protects 155 pre-existing files: the original 140 baseline source/evidence files plus 15 R1 source/planning/audit records. Historical Stage 8/9 accepted artifacts, policies and receipts are unchanged; R5/W13-R8 artifacts were not edited. Earlier untracked analysis and shared-document changes are preserved. No commit or push.

All R1/R2 safety/accuracy rule values are identical. Private empirical/generated-arrival interfaces remain private; the pilot does not bypass public validation. Code is outside hosted application imports. Default AI/provider flags and execution authorization remain unchanged.

Remaining before physical work: engineering clock/timer accuracy and resource peaks; real per-job containment, process ownership, wall-time/monitor/cleanup binding; immutable complete artifact-to-plan/fit/prediction verification; full appropriate compatibility review; fresh inactive packet and exact separate execution authorization. The synthetic campaign score evaluator is not yet an authoritative physical evidence verifier. No physical driver, standalone launcher, receipt activation, measured dataset, native build, service, browser, Colab connection, owner database/container action or external model call occurred.

Next task: prepare and review the source-only engineering qualification design and remaining evidence-binding requirements. Do not run a new campaign merely because these offline checks pass.
