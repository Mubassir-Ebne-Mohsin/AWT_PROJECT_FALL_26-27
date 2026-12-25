# Service-variability pilot R2 — positive acknowledgement stub

Status: adapter and prediction verification completed offline; no physical qualification or execution is authorized. Read the [R2 timing amendment](../../../../docs/REGION-LAB-CALIBRATION-PILOT-AMENDMENT-R2.md) and [offline checkpoint](../../../../docs/REGION-LAB-CALIBRATION-PILOT-OFFLINE-R2.md).

R1's zero-stub rejection and 33/36 checkpoint remain untouched in `../service-variability-r1/`. R2 has new artifact/stream identities and protects all 140 original baseline files plus 15 R1 source/planning/evidence files. No production engine, schema, reference profile, worker policy, existing test, receipt or saved result is edited.

## Timing contract

- App processing targets remain constant 20 ms or bounded variable service.
- The stub targets a positive 5 ms in the independent reference. This is a declared synthetic target, not a measured hardware/database claim.
- Rows retain separate app start/end, stub start/end, app slot release and root terminal times. Fit app and stub demand separately, hash both populations, and do not fit response latency as app service time.
- The app normally holds its slot through the stub; deadline handling preserves processing occupancy but removes queued work. Both resources have explicit conservation checks.
- Offered rate uses `rho * 1000 / (appMeanMs + stubMeanMs)`. A fixed fitting-only duration rule retains the success floor without extending any cell after held-out inspection.
- M and D use identical stub parameters. Only the variable app distribution changes; the constant family has byte-identical M/D scenarios.

## Offline checks

From the repository root:

```powershell
node --max-old-space-size=768 --test --test-reporter=tap --test-concurrency=1 calibration/region-lab/pilots/service-variability-r2/pilot.test.mjs
```

The checkpoint records 46/46 tests, including 13/13 baseline-gated in-memory deliberate faults and all 108 held-out cell/seed/candidate numerical predictions. Numerical predictions use the unchanged public adapter/kernel, production default computation guards, bounded profiles, hash identities and root/remaining-call conservation. A hand-computed case confirms 20+5 ms is counted once and p95 stays null below 1,000 successes. The exact audit/report includes retained initial failures and separate legacy regression results.

The suite uses virtual reference clocks and ordinary offline numerical computation only. No real timer driver, monitor, process spawner, service or physical evidence collector is bound. Synthetic captures force acceptance/provenance flags false. The synthetic campaign score evaluator remains a rules exercise, not a fully linked physical evidence verifier.

## Before any physical run

Review the engineering qualification design and complete artifact-to-plan/fit/prediction binding; fix exact process-tree/clock/monitor coverage, bounds, stop and cleanup rules; then freeze a fresh inactive packet for separate execution approval. No receipt or standalone run command is supplied here. Actual stub precision, resource demand, latency accuracy, public API persistence and release behavior are unqualified. Colab remains optional and disconnected.
