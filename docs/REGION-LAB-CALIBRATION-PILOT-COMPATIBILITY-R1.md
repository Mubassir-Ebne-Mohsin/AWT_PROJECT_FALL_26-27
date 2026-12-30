# Region Lab calibration pilot — compatibility and preservation plan R1

Prepared 2026-12-25. Companion to [pilot specification](REGION-LAB-CALIBRATION-PILOT-SPEC-R1.md). Status: DOCUMENTATION ONLY / NOT EXECUTABLE. Neither document authorizes implementation or physical execution.

## 1. Baseline and evidence boundaries

Current source baseline: commit `ba246e651c7b4adc1f2ebe364bd28dfeb5819f20` on `codex/phase2-contracts`. Tracked application files were clean before planning. The pre-existing untracked `STRESSFORGE_UPGRADE_ANALYSIS.md` is excluded and must not be staged or modified. Recent security changes are part of this current baseline; historical Stage 9 images are not relabeled as containing them.

Accepted historical evidence remains scoped to its exact source, environment and workload:

| Baseline | Identity / scope | Preservation obligation |
|---|---|---|
| Stage 8 V6 | Run `stage8-v6-20261206`; protocol SHA-256 `1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0`; source manifest `3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183` | Preserve protocol, consumed approval, samples, model forks, native evidence and all failure history |
| Stage 9 closure | INV-01 V23, INV-02 run5, INV-03 V9, INV-04 V6, INV-05 V12 and MAN-01 | Preserve registrations, source inventories, receipts, attempt ledgers, raw/sealed artifacts, accepted decisions and qualification boundaries |
| Historical Stage 9 images | Image-source hash `e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81` | Keep source/image identity distinct from current HEAD; no rebuild or new release claim |
| Existing V1 and V2 experiments | Their recorded engine, schema, profile, input and result identities | No migration, resubmission, reinterpretation, replacement or silent recomputation |
| Standard Designs engine | Separate numerical kernel, limits/preview/fixes/investigation consumers | No routing to Region Lab and no distribution/default changes |
| R5 and W13/R8 Investigation | Existing component and full-workspace rehearsal artifacts | Leave untouched; these are not pilot validation evidence |

Historical scopes are read from closure documents, not newly reverified by this planning task. The old Stage 9 closure's then-uncommitted wording is historical; current Git identity governs current source. Neither Stage 8 nor Stage 9 becomes incomplete merely because a new optional experiment is proposed; neither acceptance automatically extends to that experiment.

## 2. Compatibility matrix

| Input / path | Existing behavior | Pilot rule | Later evidence required |
|---|---|---|---|
| Standard Designs, preview, limits, fixes, Investigation | Analytic engine and current contracts | Entirely unchanged | No changed files/imports/dispatch; applicable existing checks remain green |
| Region Lab V1, reference/custom profiles | Existing adapter and engine | Preserve route and normalized input exactly | Baseline/candidate numerical parity, including error and budget refusal |
| Region Lab V2 with no controls | Existing V2 adapter/kernel | Reuse unchanged, pilot custom profiles opt-in | Canonicalization/identity parity; constant/variable support validated with synthetic vectors |
| Region Lab V2 with pools/breakers/retries/autoscaling/DNS | Existing controls and telemetry | Excluded from pilot, not disabled in product | Retain representative all-feature/interaction regression cases unchanged |
| Trusted reference or measured profile | Exact registry identity/hash checks | No edits, replacement or promotion | Registry digest and rejection of modified trusted profiles preserved |
| New pilot profile | Existing supported custom-profile format | Fresh ID/version/provenance and hash; `origin: custom`; description says experimental | Full schema/ownership/hash validation; fit lineage outside raw scenario |
| Public empirical service input / imported arrivals | Not an ordinary V2 API feature | Remains unsupported | Negative-schema tests continue to reject it |
| Private Stage 8 empirical/measured paths and occupied-slot forks | Accepted calibration-specific implementations | Read-only historical dependencies; no reuse under a different evidence label | Protected hashes and historical integrity rules retained |
| Saved-run Compare | Existing compatibility restrictions | No bypass or schema relaxation | Existing acceptance/rejection rules unchanged |
| Offline M-versus-D scientific report | Separate profile identities/assumptions | Explicit paired workload projection, not a saved-run Compare result | Frozen estimands and all input differences disclosed |
| Existing exports/result codec/storage | Current shape and budgets | No new telemetry injected into legacy responses | Contract parity; additive pilot diagnostics stay outside result blobs |

The pilot assigns no V3 schema and no new numerical version merely to exercise existing distributions. If later work changes numerical semantics or public fields, stop for a separately versioned contract and compatibility review. A custom profile does not gain a trusted measured/validated label solely because its parameters came from a file.

## 3. Proposed future file boundaries

No code is created in this task. If later authorized, use a new pilot-specific namespace (suggested `calibration/region-lab/pilots/service-variability-r1/`) for artifact schemas, independent reference, collector, analysis, adapter and synthetic tests. The exact path/claim set is reviewed before edits; it is not permission to modify all of `calibration/`.

Production Region Lab engines, `region-policy.ts`, worker admission, reference registry, UI, migrations, contracts, Standard kernel and old calibration harnesses remain read-only during pilot tooling development. The adapter invokes validated existing functions without patching/transpiling altered numerical source or disabling guards. If the unchanged path cannot express the experiment, document the blocker and request a separate scope; do not smuggle empirical demand or an unvalidated topology through a cast/private boundary.

No live telemetry agent, import UI, stored dataset API, vendor-specific profile pack, release deployment, Colab connector or MCP server is part of pilot preparation.

## 4. Preservation checks and implementation parity design

Planning-time preservation checks use read-only SHA-256 comparisons over Region Lab, simulation and common-contract TypeScript plus selected historical closure/protocol/receipt records. This is a targeted preservation check, not a rerun of all saved-run verification. A source identity appendix follows below.

Before implementation, freeze a separate current-HEAD source manifest and synthetic compatibility vectors; do not alter historical manifests to point at new code. Later parity must compare baseline/candidate outputs directly for:

1. V1 reference and custom profiles; V2 controls empty, each control family, and one existing combined-feature case.
2. Constant/exponential/lognormal demand, read/write paths, multiple replicas, queue rejection, deadline/drain cases, deterministic seeds and regional routing.
3. Profile trust rejection, invalid schemas, changed input hashes, incompatible comparison refusal, event/heap/wall/observation/result limits and cancellation.
4. Stable engine/schema/profile/input/fingerprint identities, metric values, counters and relevant extension telemetry. Dynamic timing/resource fields, if excluded from numerical equality, have a named allowlist frozen before comparison; never normalize away metric drift.

Run existing applicable tests unchanged, add only meaningful pilot tests, and demonstrate fault detection in disposable copies after a passing baseline. Proposed faults: wrong units, unsent-root omission, response-time-as-service double-count, held-out fit contamination, wrong percentile/cohort, queue-slot leak, missing monitor sample, altered source hash and accepted unknown fields. Never mutate accepted source or artifacts in place. Offline correctness is a separate milestone from physical validity and accuracy.

All parity tests above are requirements for later authorized work; none were executed for this document.

## 5. Resource and operational compatibility

Keep current admission at 90 KiB scenario input, 45 s engine wall time and 256 MiB process policy; foundational caps include 2,000,000 events, 200,000 pending events, 100,000 live calls, 600,000 observations and 2 MiB result. Event expansion, V2 extension aggregate limits and real containment apply in addition. Do not confuse physical acquisition duration with simulated duration or computational runtime. Resource values must be read from unchanged source again at packet freeze.

Pilot raw data resides in its own bounded artifact format; it does not expand scenario/result storage or bypass ownership. Future per-cell root/row/byte/stream limits and physical process-tree memory/PID/wall/observer coverage require explicit engineering verification. Whole-file duplicated buffers and one process per request are prohibited design choices. Collect serially without browser/full-stack services; stream observations and hashes where possible.

Owner ports 3000/5001, owner PostgreSQL/Redis/databases and `stressforge-dev-*` / `sf-qa-p1-*` containers remain untouched. No Docker requirement for the minimal fixture, no native compiler/download project by default, and no external model calls. A different host/Colab execution produces a separate environment identity; it does not inherit Windows/Linux qualification or alter accepted numerical gates.

## 6. Approval and rollback boundaries

| Checkpoint | What may follow after separate owner approval | What remains forbidden |
|---|---|---|
| This document review | Source-only pilot tooling and synthetic offline tests in exact agreed files | Physical collection, active receipts, rollout |
| Offline-ready review | Fresh engineering qualification package and resource/clock checks | Numerical acceptance claim |
| Engineering-qualified review | Exact inactive acceptance packet with fixed sources/seeds/fit rule/criteria | Activation or execution without exact approval |
| Exact execution approval | Only the registered fitting + held-out attempt | Automatic retry, resumption, refitting, changed gates, discarded cells |
| Accepted evidence review | Narrow choice of profile/editor upgrade or further mechanism investigation | Automatic production rollout or trusted-profile promotion |

No executable receipt or launcher is created now. No exact number of future standalone invocations is promised. The intention is a small engineering qualification and one consolidated campaign if feasible; failures remain recorded and may require a new reviewed plan.

Rollback for an optional future pilot means stop invoking its new namespace and preserve its artifacts; there is nothing to revert in legacy numerical behavior. Any later production/UI integration must provide its own additive version/dispatch and rollback plan plus actual API/browser/release verification. A calibration harness PASS cannot close those gates.

## 7. Review decision checklist

- Confirm the one-slot occupied-service scope and explicitly non-database/non-CPU/non-HTTP claim.
- Review proposed 20-cell physical matrix, approximately 61 minutes of windows, and fitting/held-out separation.
- Review absolute accuracy, minimum observations and variability-improvement criteria before implementation.
- Confirm unchanged numerical resource gates and separate engineering qualification; close the exact monitor/physical bounds before registration.
- Close scenario admissibility, terminal ordering, seed/order/PRNG identity, raw schemas, clocks, fit and prediction comparison before packet freeze.
- Confirm custom-profile lineage without registry replacement and Standard/Stage 8/Stage 9 parity obligations.
- Decide on Colab only as optional sanitized analysis after a separate connection/resource approval; no dependence on GPU or hosted timings.

Current decision: PREPARED FOR DOCUMENT REVIEW, not implementation-ready or execution-ready. Development, engineering qualification, numerical acceptance and user-facing release are four distinct statuses.

## 8. Source identity appendix

The following current file hashes are snapshot anchors only. They do not replace historical source manifests or prove runtime correctness.

| Current file | SHA-256 |
|---|---|
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/region-policy.ts` | `5f899623e3a45f43e435de67d8bffbac588a970c1f887b55eaed694f1ed7c623` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/engine.ts` | `fa61214aac9e6c4f26bc14da1409ffc8f957b45b05d5491c63ae3ec698714d1c` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/component-input.ts` | `8dbb4a6ea2f796dd50ed8fdc568442e49e428b06bd0b71f16e98a3e309f4a0c9` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/scenario-v2.ts` | `1e34b978c4bcfe7b3f45d3e9ddb3c715ad8daa8cfeaa67f2d2062bd2c718f251` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/regional-engine-v2.ts` | `935ae8a8f94cb65c8fab6a9f8924fde5448b73c20b8bb036b515341e89e239f0` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/measured-calibration.ts` | `b72c725aa6cc94aae3e2db6950bb89cf27e2e83b8666073ac26de99c10d8886d` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/empirical-calibration.ts` | `d48ecf85a467dd8c22eae8059513b493616a722e13e255cc7e490685f068a22b` |
| `nest-boilerplate/nest-boilerplate/src/modules/simulation/engine/distributions.ts` | `be97a578fe63188f730c88e864f3696c37732c849583d0d40c3769570aa0f7c4` |
| `calibration/region-lab/protocol.v6.proposed.json` | `1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0` |
| `calibration/region-lab/approval.v6.json` | `e791fce8ba25bc28aa1fe2a365b7682c2461784920ba80a4e9e118f022c500ce` |
| `docs/REGION-LAB-STAGE8-CLOSURE-2026-12-07.md` | `dcf7a2252627abd1f093096612b79115a1744389a7a1827fd25cecf3b266a035` |
| `docs/REGION-LAB-STAGE9-CLOSURE-2026-12-15.md` | `417f8fed2843e46c7deae9f94caef7e96de9dc68c02c7023ea7f02a0a34b3c8b` |
| `docs/audit/s9-m7-closure-20261215/stage9-closure-verification.json` | `191d3e9959ac0786a70ae042c994c1b0368bfcf3b059bbd1984b02ec624c090f` |

## References

- [Stage 8 closure](REGION-LAB-STAGE8-CLOSURE-2026-12-07.md)
- [Stage 9 closure](REGION-LAB-STAGE9-CLOSURE-2026-12-15.md)
- [Existing realism roadmap](STRESSFORGE-REALISM-UPGRADE-PLAN-R1-2026-12-16.md)
- [Region Lab policy](../nest-boilerplate/nest-boilerplate/src/modules/region-lab/region-policy.ts)
- [V2 engine](../nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/regional-engine-v2.ts)
- [Service distributions](../nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/component-input.ts)
- [Private measured-calibration boundary](../nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/measured-calibration.ts)
