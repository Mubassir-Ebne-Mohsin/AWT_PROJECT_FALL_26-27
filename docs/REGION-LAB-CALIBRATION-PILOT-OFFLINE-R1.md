# Region Lab calibration pilot — source-only offline checkpoint R1

Date: 2026-12-25. Status: **PARTIAL — R1 ZERO-DEMAND STUB NOT ADMITTED**. The owner approved source-only pilot tooling and offline regressions, preserving all gates/evidence and excluding physical execution. This report records a blocked compatibility contract, not successful pilot qualification.

## Baseline and changed scope

HEAD: `ba246e651c7b4adc1f2ebe364bd28dfeb5819f20`, `codex/phase2-contracts`. Earlier documentation changes and pre-existing untracked `STRESSFORGE_UPGRADE_ANALYSIS.md` were retained. New source files exist only in `calibration/region-lab/pilots/service-variability-r1/`, with an immutable current-source `baseline.json`. Shared project records and this additive report/audit are the only other changes from this task. No production source, existing test, schema, profile, migration, policy, historical packet, receipt or run result was edited. No commit or push.

The preparation's two pilot documents remain unchanged and retain their original design/proposal status. The current source authorization is recorded in shared state and this report, not retroactively inserted into those historical planning statements.

## Implementation boundaries

The new modules implement strict bounded synthetic contracts, independent arrivals/service streams, separate fitting/held-out identities, virtual-clock one-slot reference behavior, raw row/lifecycle checks, sample and resource-gate rejection, fitting and accuracy-rule evaluation, a pinned trusted-source binding and a draft V2 prediction projection. Detailed module scope and a reproducible offline command are in the [tooling README](../calibration/region-lab/pilots/service-variability-r1/README.md).

Physical collection is deliberately unavailable: no real-clock/process spawner, launcher, active receipt, resource qualification or acceptance ledger is created. Synthetic artifacts and campaign summaries force `acceptance:false`, `physicalProvenanceVerified:false` and `productionCalibrated:false`. The synthetic campaign evaluator is not a completed physical packet verifier; end-to-end artifact binding and authoritative runtime observation remain future work.

## Exact blocker and retained failures

The specification requested client → one-slot app → database stub with zero stub service demand. The unchanged public adapter rejects that stub:

- `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/scenario-v2.ts:1081-1105` checks `serviceTime`, `readServiceTime` and `writeServiceTime` for constant zero demand and throws `UNSUPPORTED_CAPABILITY` for the profile.
- `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/component-input.ts:156-167` rejects processing demand <= 0.

This is an incompatibility in the proposed pilot topology, not evidence that the existing engine is broken. The earlier specification explicitly required stopping for review if the unchanged public path could not express the experiment. No epsilon-duration substitution, private-schema bypass, relaxed processing guard or alternate topology was introduced.

Initial execution: **24/27 passed, 3 failed**, exit 1. Added independent baseline-gated fault checks without changing or weakening the three existing failing requirements. Final execution: **33/36 passed, 3 failed**, exit 1. The same failing checks are:

1. Minimal pilot graph admission through the actual V2 adapter.
2. Actual V2 deterministic predictions and identical constant controls.
3. Actual V2 lognormal projection and subsequent V1 dispatch verification.

All three stop at `Unsupported typed profile: pilot_stub`. The V1 assertions in the third test are not reached and are not claimed verified. Existing full legacy engine/control suites were not rerun after this blocking incompatibility; source preservation is not a substitute for numerical parity. No successful new V2 pilot predictions are claimed.

## Passing offline checks

The 33 passing checks cover seed/plan identity, canonical hashes, strict/finite schemas, bounded row decoding, nearest-rank quantiles, independent hand-calculated FIFO cases, queue overflow, timeout slot retention, exact deadline/completion ties, early and late timer behavior under virtual clocks, clock regression rejection, missing/duplicate/overlapping roots, resource and monitoring gaps, synthetic provenance refusal, capture replay, service-demand fitting, held-out contamination rejection, fit hash changes, candidate identity and numerical gate/sample-floor logic. The source-binding checks reject imports outside the pinned engine allowlist.

All nine baseline-gated deliberate faults were detected using disposable in-memory module copies; original files were not mutated:

| ID | Deliberate fault | Result |
|---|---|---|
| F01 | Accept omitted final root | Detected |
| F02 | Relax generator p99 limit | Detected |
| F03 | Reduce during-run RAM floor | Detected |
| F04 | Allow missing monitor coverage | Detected |
| F05 | Use wrong nearest-rank index | Detected |
| F06 | Fit response latency as service demand | Detected |
| F07 | Allow held-out refitting | Detected |
| F08 | Relax p95 accuracy tolerance | Detected |
| F09 | Invert protected-source hash check | Detected |

Recorded evidence: [offline verification](audit/region-lab-service-variability-r1/offline-verification.json), [full final TAP log](audit/region-lab-service-variability-r1/pilot-run2.tap). The first run's counts and failure messages above are recorded from the tool result; a separate raw first-run log was not saved.

## Preservation and remaining work

The protected baseline covers 140 existing Region Lab/simulation/common-contract TypeScript and selected Stage 8/Stage 9 protocol/approval/closure records. The final audit records exact unchanged counts; this is targeted preservation, not replay of all historical saved-run verifiers. R5/W13-R8 files are not changed by this task. Numerical gates, profiles and resource policies remain untouched.

Next task: review a topology/timing amendment before further implementation. Preferred direction is a positive-demand acknowledgement stub whose timing is separately recorded and included in both prediction and physical reference; do not assume an unmeasured 1 ms constant or treat the stub as a real database. The amendment must define fitting separation, app slot hold through the stub, deadline ordering, queue behavior and the offered-load denominator. An explicitly foundation-only scope is another option, but cannot claim public V2 workflow qualification.

After that amendment is approved: close the 3 failed checks, validate pipeline provenance, finish unchanged legacy compatibility regressions and review the resource/clock/lifecycle engineering plan. Only later, separately authorized engineering execution may measure hardware behavior. No physical attempt, Colab connection, package install, native build, provider call, service, owner port/database/container access or qualification receipt activation occurred here.
