# Service-variability pilot tooling R1

Status: SOURCE-ONLY PARTIAL / BLOCKED BY R1 TOPOLOGY. No physical driver, service launcher, receipt or numerical acceptance is present. All modules remain outside the hosted application dependency graph.

Read the [specification](../../../../docs/REGION-LAB-CALIBRATION-PILOT-SPEC-R1.md), [compatibility plan](../../../../docs/REGION-LAB-CALIBRATION-PILOT-COMPATIBILITY-R1.md) and [offline report](../../../../docs/REGION-LAB-CALIBRATION-PILOT-OFFLINE-R1.md).

## Implemented, with synthetic evidence only

- `contract.mjs`: strict bounded artifact/fit/plan contracts, canonical identities, unchanged proposed safety/accuracy rules and nearest-rank quantiles.
- `plan.mjs`: 20 fixed fitting/held-out cell identities, disjoint independently generated stream seeds, bounded truncated-lognormal target demands, deterministic hashed plans and fit-dependent rates.
- `reference.mjs`: independent one-slot FIFO fixture with injected clock/scheduler; early wakeup rearming, deadline-first ordering, finite queue, queued cancellation, retained in-flight occupancy and terminal conservation. `replaySynthetic` advances a virtual clock only.
- `collector.mjs`: bounded row decoding, root/slot/timestamp/monitor checks, separate scheduled-cohort and completion-window estimands, lateness/resource rejection, all-outcome retention and replayable synthetic captures. It explicitly rejects physical capture modes. Fabricated synthetic monitor samples never claim host qualification.
- `analysis.mjs`: service-occupancy-only fitting, held-out contamination rejection, fit hashes, accuracy/floor rules and descriptive improvement scoring. Campaign evaluation is synthetic rule testing, not a physical evidence verifier or release authority.
- `binding.mjs`: streaming SHA-256 verification of 140 pre-existing source/evidence files, allowlisted in-memory TypeScript loading of pinned engine code and runtime version identity. No dotenv/application startup imports; no numerical source changes. The loader is not an untrusted-code security boundary.
- `adapter.mjs`: draft public V2 custom-profile projection and unchanged adapter/kernel binding. The exact R1 zero-service stub is intentionally retained and rejected by the public adapter. Successful prediction and parity paths remain blocked.
- `pilot.test.mjs`: synthetic unit/integration/rejection checks and nine baseline-gated deliberate faults in disposable in-memory module copies.

## Current regression result

From the repository root, the offline command is:

```powershell
node --max-old-space-size=768 --test --test-reporter=tap --test-concurrency=1 calibration/region-lab/pilots/service-variability-r1/pilot.test.mjs
```

It currently exits **1**: **33 pass / 3 fail / 36 total**, with **9/9 deliberate faults detected**. The three failing tests are required graph-admission/prediction/legacy-dispatch checks, not skipped or converted into green rejection tests. All encounter `UNSUPPORTED_CAPABILITY: Unsupported typed profile: pilot_stub`. This command does not bind physical timers, start services, collect hardware measurements, build the application or activate AI.

The failure is source-contract evidence: `scenario-v2.ts` explicitly rejects constant zero processing demands; `component-input.ts` also requires positive processing demand. The earlier plan's zero-work database stub is not expressible through the unchanged public contract. Do not cast around that boundary, use a private empirical interface, alter the engine, or quietly replace zero with an epsilon to pass.

## Required next decision

Review a narrowly revised pilot specification before changing the topology. Preferred design direction: a positive-demand acknowledgement stub, explicitly measured/accounted separately from application service time, with corresponding reference occupancy/queue/deadline semantics. Its mean is not automatically one millisecond; precision and timer feasibility need engineering evidence. The fitting artifact/raw row contract must identify the stub contribution so it is not folded into app demand and then counted twice. Recompute the offered-load interpretation and window/capacity assumptions under the revision.

An alternative is a foundation-only one-service experiment, explicitly surrendering the claim that it tests public V2 scenarios. Neither alternative is implemented or silently selected here.

After the owner-approved revision: finish adapter admission and actual numerical parity; strengthen complete artifact-to-plan/fit/prediction campaign binding before a physical evidence verifier; execute applicable unchanged legacy offline regressions; then prepare—not activate—an engineering qualification package with exact monitor/process/resource bounds. Colab remains disconnected and optional.
