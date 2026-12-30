# PostgreSQL acquisition timestamp correction — 2026-12-04

**Implemented additively; exact source-only freeze independently ACCEPTED (0 P1/0 P2). No physical run or activation.** Stage8 remains INCOMPLETE; M3 ACTIVE; M4 WAITING.

## What changed and why

The consumed R2 run returned605query records with acquisition-lineage mismatches: the pool listener recorded info.acquiredAt using one clock read, then emitted the matching acquire event using another. The unchanged validator requires both to denote exactly the same instant. The additive pg-stability-pool-v2.mjs captures once and passes that timestamp into event(). Query records retain that captured value. No rounding, tolerance or numerical gate was introduced.

The correction is wired into execution: pg-stability-r3-runtime.mjs uses collector-v2, whose endpoint launches worker-v2, which imports pool-v2. collector-v2 reexports the original collectPgCell unchanged. Prior instrumentation, worker, collector and all previously frozen modules remain byte-identical.

Byte-integrity reporting is separated from cancellation. The new private binding exposes assertEvidencePins() without the cancellation gate; assertPins()/assertStart still refuse execution after abort. Campaign sourceStable uses the evidence check. An aborted experiment can therefore retain accurate byte status without permitting further native work. Real source or approval/package-byte changes still fail checks.

## Verification

- **24/24** main synthetic/fake tests passed:19retained checks in a new versioned file and5timestamp-specific regression groups.
- Advancing-clock tests expose the old mismatch, assert exactly one acquire clock read, check16queued synchronous handoffs, and generate a complete validator-valid cell using the actual corrected pool with FakePool. A deliberately changed event timestamp still fails the unchanged validator.
- Worker/endpoint wiring is checked. A disposable binding proves cancellation still fences execution while byte checks remain valid, and actual appended source bytes still fail.
- **8/8** assertion mutations caught in memory: extra event/query clock reads, old worker selection, cancellation-as-drift, missing execution fence, ignored real drift and weakened original lineage validation. No source files were mutated on disk.
- **10** offline binding checks passed (2positive/8negative), including old-R2-permit rejection. No native factory was started.
- 13 declared source syntax checks passed; fresh proposal CLI verifies all64pins. PowerShell launcher is only an unexecuted proposal artifact.
- Independent reviewer Halley ran STAMP1–5, verified64pins and32transitiveexecution sources, prior49pins plus consumedR2evidence, and exact inactive draft bindings. Main full-suite/mutation evidence is separately attributed; this is not native or calibration acceptance.

## Exact non-executable R3 proposal

| Item | Identity |
|---|---|
| Packet | calibration/region-lab/postgres-stability-r3.proposed.json |
| Packet SHA256 | 58dbc4cad5a9373a7c9c2e26ba914e3981b26a361ba1319b98d95978e4af57cb |
| Inventory | 64entries; e5b325be93dd735b7a06b7dbdc9d0cdd5adcee37aeff50a47198d7d70e3a35cc |
| Run | pg-stability-r3-20261204-timestamp1 |
| Inactive activation draft SHA256 | 1e74956eeb5e618d75def578e29dcdd79c0f09ec10265eaf6c825126c860a689 |
| Receipt destination | calibration/region-lab/approval.postgres-stability-r3.json — ABSENT |
| Registration | calibration/region-lab/pg-stability-r3-registration.pending.json — PENDING,0attempts |
| New single-use ledger | calibration/region-lab/pg-stability-runs/postgres-stability-r3-attempt-consumed.json — ABSENT |

The separate R3 namespace is only a proposal for a separately authorized experiment. It does not reset, reuse or bypass the consumed R2 attempt. R2 ledger/receipt/manifest and all49priorpins are explicitly preserved. Original physical evidence remains inconclusive; it was not repaired or reclassified.

Workload,18plans,paired controls,seeds,resource/send-lateness gates,cleanup limits and no-retry policy remain unchanged. The three frozen native binaries are reused with no compiler/code changes. No application code or simulator numerical behavior changed.

## Next step

Obtain separate explicit owner authorization for this exact R3 packet,inventory,activation draft and run before activating the receipt/registration or executing the18-cell diagnostic. Initial non-native RAM/CPU/port rejection consumes zero; failures after the new ledger is created consume the authorized attempt, including native metadata/preflight/startup failure. No automatic retry or rebuild.

The inactive draft is docs/audit/region-lab-calibration-2026-11-28/pg-timestamp-r3-20261204/activation-plan.NOT-ACTIVE.json. The previous timing-screen or R2 diagnostic authorization does not authorize R3. No PostgreSQL process, native helper/broker/pacer,physical preflight,receipt activation or real R3 ledger was created during this task. No commit or push; correction/proposal/audit/shared-status changes are uncommitted.

After a separately authorized diagnostic, retained evidence must be accepted before closingM3. M4still requires evidence-backed model corrections and a fresh approved fitting/held-out campaign. Latest full simulator accuracy remains29passed,9failed,4inconclusiveof42.

Audit: docs/audit/region-lab-calibration-2026-11-28/pg-timestamp-r3-20261204/ (preparation,verification,24-testlog,8mutationlogs,independentdecision and inactiveplan).
