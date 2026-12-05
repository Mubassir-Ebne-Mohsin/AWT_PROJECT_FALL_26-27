# S8-M4 PG-CPU1 proposal review — 2026-12-04

**ACCEPTED_SOURCE_ONLY_PROPOSAL; owner material-method decision pending.** M4 ACTIVE; Stage8 INCOMPLETE. No PostgreSQL alternative has been activated or measured. Old R3 stationary mapping remains refused and historical full accuracy remains29pass/9fail/4inconclusiveof42.

Proposal: calibration/region-lab/m4-postgres-cpu1-method.proposed.json

SHA256: 7b78939a3880986d4b13809f0fc1e7f9001ef22044e75ec5b2e15fa87c04032b

Guide: docs/REGION-LAB-M4-POSTGRES-CPU1-PROPOSAL-2026-12-04.md

Guide SHA256: 240f17f76a5ccaa04cdad33888cd55adbfa5b008b6f6b2b6a1df91ff5472da81

## What is proposed

Replace the controlled pg_sleep query with a fixed200,000row bigint aggregation and retain two genuine PostgreSQL connections plus a bounded FIFO queue. Explicit application-owned client-lease checkpoints replace inference from pg.Pool release events. Treat conservative full leaseUpper as controller-resource demand, never pure SQL CPU; nested query elapsed and checkout are not additional demands. Qualification includes lower/upper/query mean/p95 screens and temporal/cross-client dependence checks.

Why this candidate: the rejected diagnostic does not contain enough evidence to choose a causally valid new load-conditioned/dependence-preserving model, and replaying three old traces or per-load means would not establish generalization. A prospective fixed computation/explicit allocator is a bounded alternative that can itself fail. Removing intentional sleep is not a causal claim that the old failure was caused by timers, nor proof the new query is stationary.

The proposal includes9qualificationcells and a separate fresh16RPS fitting exposure, fitting-only derived primary held-out loads0.4/0.75C, proposed120s primary observation duration and a necessary-only1250planning coverage floor. These are explicit material method/design changes, not weakened numerical/sample thresholds. Whole-campaign saturation-grid/stochastic rules and exact executable packet remain open. The pool family stays mandatory; this is not a timer substitution or production database benchmark.

## Review and offline verification

Initial independent review found one blocking contradiction: copied text still required both old queries and old metric names. It is preserved in initial-independent-review.json and the archived initial proposal/guide. The correction explicitly gates queryElapsed,leaseLower,leaseUpper for the single CPU query, pooled and per-client in every repetition. Lower is mandatory diagnostic gating, never the fitted demand. Numerical tolerances are unchanged. Narrow re-review by Halley returned ACCEPTED_SOURCE_ONLY_PROPOSAL with0remainingblockers; this does not certify support or authorize implementation/execution.

Final offline checks:11proposal consistency checks pass,14negative controls detected; direct BigInt sum and independent quotient-block arithmetic agree on checksum202810434377360. This verifies an arithmetic oracle, not SQL execution. Live syntax/result/plan/latency remain unverified. PostgreSQL17 documentation was consulted for series/aggregate/arithmetic and session setting semantics; links are in the proposal guide.

Preservation:10prior source/test/protocol/evidence hashes unchanged; official offline R3packetverification passes64sourcepins withmeasurementAuthorized:false,nativeExecuted:false. No application or numerical source, public profile, SQL session, cluster, setting, native binary, fitting, ledger, receipt, registration, build, commit or push changed. All new proposal/audit work remains uncommitted.

Audit: docs/audit/region-lab-calibration-2026-11-28/m4-pg-cpu1-proposal-20261204/

## Exact next decision

Owner may approve the exact JSON digest above **for additive source-only implementation and synthetic/fault tests only**. That is not permission to run SQL, initialize a database, compile native helpers, activate a receipt, execute qualification, fit measured profiles or run acceptance. Material changes require approval under docs/REGION-LAB-NEXT-CORRECTION-SCOPE.md: “A new load-aware model or a changed fixture is a material method change that needs exact specification and approval.”

After that decision: implement bounded query/allocator/collector/clock/provenance guards additively, verify analytical and deliberate-fault cases, independently review and freeze exact source/plan/binary/byte/cleanup packet. Obtain separate physical qualification approval. If qualification is invalid or unsupported, stop and retain it; do not auto-adjust N/query/seeds. Even a passing qualification stops before separately authorized fitting/whole-campaign acceptance. Only fresh all-case accuracy and independent closure can complete M4/Stage8.
