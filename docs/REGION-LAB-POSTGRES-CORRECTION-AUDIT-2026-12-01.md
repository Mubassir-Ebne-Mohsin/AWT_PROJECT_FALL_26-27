# PostgreSQL correction audit and prospective scope

2026-12-01. Read-only parallel task completed while Antigravity reviews V4. Evidence: docs/audit/region-lab-calibration-2026-11-28/postgres-correction-scope-audit-20261201.json. This is a correction checklist/scope draft, not a revised approved protocol or execution request.

## Independently recomputed saved evidence

Verified all22 saved manifest artifacts and10 registered source hashes. First-cell raw evidence has605 scheduled clients,605 queries and605 successful clients.49 sends were early; none were actually unsent. Dispatch p99=14.786728581842908ms, exceeding the unchanged5ms gate; maximum=15.453041835022304ms. All605 acquisition records differ from their uniquely joined acquire-event timestamp; there are zero missing/duplicate acquire joins. 605 query completion observations differ from client terminal observations; adjacent observations must not be treated as one captured instant. These are observations of old data, not repaired rows.

The diagnosis retained2378–2661MiB available memory and successful owned-cluster cleanup. That does not erase scheduling/lineage invalidity.17 cells were not executed. Old report remains inconclusive; no database-demand inference or fitting is justified from an invalid diagnostic.

## Correction candidates: what is and is not established

pg-stability-correction-pool.mjs captures the acquisition observation once and reuses it in the acquire event. pg-stability-correction-v2-collector.mjs adds deadline rechecks for dispatch/expiry/end, expiry cancellation and one observed completion instant. Its tests use injected endpoints/clocks; it explicitly refuses physical execution. The original physical pg-stability-worker.mjs still imports pg-stability-pool.mjs. The live campaign still imports the original collector. Corrections are not integrated merely because a candidate's synthetic tests pass.

The candidate still awaits endpoint.terminate() after its cleanup race without bounding that await, and its early-wakeup rearming has no explicit per-chain rearm limit. These are source-level integration requirements, not newly observed physical overruns. The future corrected diagnostic must explicitly bound all cleanup work and define/test timer-chain evidence under the approved method; importing the old candidate unchanged is insufficient.

## Priority checklist for the future corrected diagnostic

| Priority | Required outcome | Evidence required |
|---|---|---|
| 1 | Finish timing-harness review and separately authorized nine-cell screen | Actual host timing valid under unchanged gates; synthetic fixes alone cannot demonstrate it |
| 2 | New prospective PG version and fresh attempt policy | New exact packet/hash and separately authorized attempt; retain old ledger/data |
| 3 | Correct event identity/timestamp semantics | Single observation reused for acquisition and completion; unique root/worker/connection/acquisition joins; real error paths preserved |
| 4 | Bounded monotonic scheduling | No early dispatch/expiry/end, no backdating/clipping, settled timeout cancellation and finite rearm guard; retain all scheduled roots |
| 5 | Clock and ownership bounds | Parent-only/worker-only interval arithmetic; explicit validated mapping for cross-clock differences; valid synchronous release/acquire handoff within recorded uncertainty bounds |
| 6 | One bounded teardown | Stop/drain/close/terminate/verify owned worker, pool and disposable cluster within the same absolute cutoff; no indefinite wait; preserve failed proof |
| 7 | Physical wiring and isolation | New versioned worker/collector/campaign; two distinct prewarmed clients; fixed queries/pool limits; only owned loopback cluster, stop on port conflict |
| 8 | Statistics and provenance | Observation cohort based on scheduled offsets, all admitted queries including late client completions; chronological dependence sequences, connection groups and every contrast retained; exact source/runtime/plan pins |
| 9 | Controlled verification then authorization | Meaningful fault coverage and scoped checks, exact engineering review, then separate owner measurement approval |

## Attempt-consumption boundary

The authoritative old ledger records pg-stability-20261129-ready as consumed. approval.postgres-stability-r1.json still has attemptConsumed:false, but that stale receipt flag does not override the ledger. Never reuse it for another run or reset/delete the ledger. The old runner reads host information before its gate and relies on an exclusive ledger write later, after registration. A future corrected runner must check the authoritative consumed-attempt state and authorization before native side effects, and retain consistent partial registration/ledger evidence if writing fails.

## Prospective scope, not implementation approval

Retain the18-cell matrix shape: fixed SELECT1 and parameterized10ms pg_sleep, rates40/80/220, three repetitions. Original timing is5s warmup+10s observation+3s drain per cell with5s between cells;409000ms scheduled total, before lifecycle overhead. A new exact version must declare fresh seed identities/order/plan hashes prospectively; no seeds or run ID are chosen here. Retain old seeds6011/6029/6047 and their failed evidence unchanged. Any method changes—including scheduler/cleanup/instrumentation integration—must be explicitly reviewed in that new packet; this scope does not silently approve them.

Preserve all existing resource and accuracy gates. Diagnostic query p95 requires200 complete spans; that does not replace the simulator's1000 successful-client requirement. Checkout wait, query round-trip elapsed, release interval and connection-held uncertainty bounds are different quantities. queryElapsed is client-observed SQL round trip, not pure server CPU demand. Control-query differences cannot uniquely identify OS/server/IPC causes. Stationary_candidate_only is permission for a future investigation, not calibration or acceptance.

## Diagnostic, fitting and held-out separation

This diagnostic is exploratory and selects no fitted profile/model automatically. If it yields valid evidence, define a separate prospective fitting experiment. Final held-out data must be fresh/disjoint and unseen during tuning, collected after model freeze under its own approved acceptance protocol. Do not refit from old failed evidence, reuse diagnostic/tuning samples as unbiased held-out acceptance data, or change thresholds to obtain agreement.

## Outcome and parallel boundaries

No need to rerun already-documented synthetic suites for this source/data audit. No PostgreSQL process, SQL, native host probe or campaign executed. Canonical sources, protocols/receipts, candidate files and Antigravity outputs unchanged. Original query/source/artifact hashes reverified; all new audit outputs local/uncommitted. Immediate dependency remains independent V4 review and later nine-cell timing authorization. Stage8 incomplete; this task closes the requested preparatory audit only.
