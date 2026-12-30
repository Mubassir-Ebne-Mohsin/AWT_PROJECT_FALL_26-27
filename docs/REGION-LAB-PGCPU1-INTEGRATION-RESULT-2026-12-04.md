# S8-M4 PG-CPU1 adapter design and qualification integration — 2026-12-04

**ACCEPTED_SOURCE_ONLY. M4 ACTIVE; Stage8 INCOMPLETE.** This delivery completes the requested physical-adapter design and isolated synthetic clock/provenance/qualification-analysis integration. It does not implement or authorize a live SQL adapter. Historical full accuracy remains29pass/9fail/4inconclusiveof42.

## Deliverables

- Design: docs/REGION-LAB-PGCPU1-ADAPTER-DESIGN-2026-12-04.md
- calibration/region-lab/lib/pgcpu1-clock-v1.mjs
+- calibration/region-lab/lib/pgcpu1-provenance-v1.mjs
+- calibration/region-lab/lib/pgcpu1-qualification-v1.mjs
+- calibration/region-lab/test/pgcpu1-integration-v1.test.mjs

The design assigns the parent generator/client/handler/monitoring/manifest roles and worker SQL/lease roles, defines future setup/start/collect/drain/teardown ordering, and identifies required source/binary/plan/namespace/clock/cleanup proofs. It explicitly forbids relabeling synthetic allocator snapshots as physical measurements. The physical-start function currently always throws; no live pg driver or socket is imported by these modules.

Clock integration computes an uncertainty interval from ordered synthetic message brackets, refuses inconsistent/wide/gapped/uncovered evidence and returns no midpoint or physical-clock verification. Worker resource durations remain local. Host evidence must cover the **entire translated exposure interval**, including uncertainty, not only nominal timestamps. The constant-offset/equal-rate assumption and1ms/2sengineering profile are explicit; a physical drift/rate/source contract must be substantiated and frozen before an executable packet. Passing synthetic brackets does not establish hardware drift bounds.

Byte provenance binds externally pinned exact registration/manifest bytes to the unchanged PG-CPU1proposal7b78939a..., exact9cells/order/RPS/seeds, parent/worker clock IDs, complete registered plans and every cell's byte length/SHA256. Exposed run/seed/hash collisions, extra/missing files, wrong phases or changed plans fail closed. Inputs are bytes, not arbitrary filesystem paths. Source-inventory/exposure-registry completeness/authenticity and real Poisson-generator proof remain future packet responsibilities.

The qualification analyzer composes those guards with the accepted allocator replay, declared setup/host/cleanup evidence and the prescribed statistics. It exercises108mean/p95contrasts over queryElapsed/leaseLower/leaseUpper, pooled and per-client;54lag/cross-clientdependencechecks; global/per-client/pair sample minima; resource/lateness/cleanup gates; and inconclusive-before-unsupported-before-candidate classification. Admitted completed work stays in resource statistics even if its client timed out. Numerical/dependence flags from available valid cells remain visible when another cell is inconclusive. No averaging, successful-client resource filtering or automatic phase transition is introduced.

Every result remains labeled synthetic withacceptance:false,canFit:false,physicalExecutionAuthorized:false,productionCalibrated:false,stage8Complete:false. Fake cleanup declarations cannot authenticate a stopped physical worker/cluster or sampler wire proof. No fitted channel or measured profile is produced.

## Verification

-19/19final focused integration tests passed; combined existingM4/PGCPU1suites89/89passed;4syntaxchecks passed.
-18distinct actual-sourcefaultchecks caught:17checked against the18-test suite, then the explicit timeout-work filtering fault against the final19-test suite. Original code bytes remained unchanged. Faults cover clock uncertainty/coverage/gaps, byte/plan/phase provenance, physical-start promotion, resource coverage/RAM/cleanup, sample/pair/dependence/contrast gates, invalidity precedence, fitting promotion and dropped late work. Initial subset and final targeted results are retained separately.
-Independent read-only reviewer Plato accepted the design/integration with0blockingfindings, reran the final19tests and checked the last timed-out-work regression. Acceptance is strictly source-only.
-Initial new-suite result13/14was retained: its plan-mismatch fixture accidentally changed the registration hash too, causing a correct earlier manifest rejection. The corrected fixture keeps original registered-plan trust and still asserts the strict CELL_PLAN guard. No existing frozen tests were edited.
-11prior protocol/source/evidence hashes remain unchanged. Official offline R3verification passes64sourcepins (measurementAuthorized:false,nativeExecuted:false). No application/legacy runtime integration changed; only new tests and new qualification imports reference these modules.

Run synthetic checks from the repository root:

    node --max-old-space-size=192 --test calibration/region-lab/test/m4-occupancy-v1.test.mjs calibration/region-lab/test/m4-fitting-lineage-v1.test.mjs calibration/region-lab/test/pgcpu1-source-v1.test.mjs calibration/region-lab/test/pgcpu1-integration-v1.test.mjs

Audit: docs/audit/region-lab-calibration-2026-11-28/pgcpu1-integration-20261204/ contains initial fixture failure, mutation-results.json,late-work-fault.json, source-hashed independent review, preservation and checkpoint JSON with runnable fault-check scripts. No commit or push; all new work remains uncommitted.

## Remaining boundary and next action

No real SQL/query syntax/oracle/performance check, client/session connection, physical worker/cluster/native process, measured host/clock evidence, fitting, receipt/registration activation, ledger consumption or physical qualification occurred. The future physical binding is absent, not just a hidden enabled flag.

Next source-only task: implement a bounded driver/session/stop-and-cleanup adapter behind the disabled physical boundary, using injected fakes for connection/setup/query failures, late completion and unresolved teardown. Integrate authoritative physical manifests/sampler/containment interfaces, and substantiate the physical monotonic-clock/rate/drift policy before source freeze. Then independently review a concrete exact qualification packet and request separate owner execution authorization. Fresh fitting/whole-campaign acceptance and remaining stochastic/coverage/saturation decisions remain open. This does not add or complete a milestone; M4 stays active and Stage8 incomplete.
