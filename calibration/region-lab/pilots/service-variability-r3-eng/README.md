# Service-variability pilot R3 — engineering qualification & 9-link verifier

Status: **SOURCE-ONLY PREPARATION COMPLETE; INACTIVE PACKET NOT AUTHORIZED FOR EXECUTION.**

Read:
- [Engineering qualification design R3](../../../../docs/REGION-LAB-CALIBRATION-PILOT-ENGINEERING-DESIGN-R3.md)
- [Inactive packet review R3](../../../../docs/REGION-LAB-CALIBRATION-PILOT-ENGINEERING-PACKET-REVIEW-R3.md)

R1 (`33/36` zero-stub checkpoint) and R2 (`46/46` positive-stub offline checkpoint) remain untouched. All 172 protected files and all 27 R1/R2 rule values (`475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005`) are preserved verbatim.

## Modules

- `baseline.json` — 172 protected files + hashes of frozen prebuilt Win32 helpers (`timing-r2-win32-job-broker-v5.exe`, `timing-r2-win32-power-status-v2.exe`).
- `eng-contract.mjs` — `RL-SV-P1-R3-ENG-1`, 27 unchanged rules, `ENG_BOUNDS`, strict Zod schemas, handshake/clock-map validator, status separation.
- `eng-plan.mjs` — 4 fixed-order engineering cases (`eng/C/low`, `eng/V/low`, `eng/V/stress`, `eng/V/deadline`) with disjoint SHA-256 streams.
- `fixture-worker.mjs` — minimal independent two-stage FIFO worker core (R2 app/stub/parent-hold/deadline semantics).
- `collector.mjs` — bounded NDJSON row/monitor collector with phased monitor coverage through `persisting` & `cleanup`, cleanup proof, and strict synthetic/physical anti-relabeling.
- `driver.mjs` — pure injectable `runEngineeringScreen(deps)` enforcing receipt → prelaunch (`>= 2048 MiB`, `>= 4` CPUs, AC) → atomic attempt consumption → serial case execution → retained evidence on failure.
- `verifier.mjs` — complete 9-link semantic verifier covering both engineering bundles and full 18-cell R2 campaign bundles.
- `eng.test.mjs` — comprehensive offline regressions + 16 baseline-gated in-memory deliberate faults.

## Offline test command

```powershell
node --max-old-space-size=768 --test --test-reporter=tap --test-concurrency=1 calibration/region-lab/pilots/service-variability-r3-eng/eng.test.mjs
```

No physical execution, receipt activation, launcher execution, native compilation/loading, Docker, PostgreSQL, Redis, browser, or live model call is authorized here.
