# PostgreSQL stability R2 source-only takeover review — 2026-12-03

**CHANGES REQUIRED: 0 P1, 5 P2. Do not activate or execute this proposal.**

Codex took over the interrupted independent review after Antigravity's reviewer quota failure. Read current source, packet and status instead of relying on the screenshot alone. Main examined campaign/verifier and reran6existing synthetic tests; a separate read-only Planck subagent examined the runtime and executed fake-only counterexamples. No native helpers/brokers/pacer, PostgreSQL process or physical preflight were started.

## Preserved progress

The saved M3 V3 screen official offline verifier passed all23artifacts with classification timing_screen_passed_on_this_host_once. The nine-cell timing item remains accepted; it is not reopened by defects in this new diagnostic. PostgreSQL R2 packet CLI verifies39pins, but that proves identity, not correctness. Existing6tests pass; prior8mutation results remain historical and were not rerun.

Proposal: calibration/region-lab/postgres-stability-r2.proposed.json, SHA256 983cc55063e5276371d0f450783d4de8a30ed11c5dee59322d4abc72842c2502; inventory d722ac7e5bc24d4dd747f26d4c5e01a7a811462a2814fb0d3d561bb77bef7aaf. Original packet/source bytes remain unchanged. Live diagnostic receipt, ledger and proposed run directory remain absent.

## Required corrections

### PGR2-R1 — Watchdog does not bound awaited operations

calibration/region-lab/lib/pg-stability-r2-campaign.mjs:137

Evidence: Source-controlled short watchdog fired and aborted preflight signal, but campaign remained pending and abortCleanup was not invoked until fake preflight was manually released.

Correction: Race awaited operations against a referenced cancellation/watchdog promise and enforce one shared bounded cleanup cutoff; retain partial results. Include hung-preflight/collect/start/cleanup tests.

### PGR2-R2 — Executed raw lost before lineage validation failure

calibration/region-lab/lib/pg-stability-r2-campaign.mjs:174

Evidence: One fake collection returned raw with wrong run identity; campaign saved zero raw files and marked all18cells notExecuted.

Correction: Register execution before collection, persist returned raw before validation and retain executed/rawUnavailable state if collection fails; never relabel executed work notExecuted.

### PGR2-R3 — Invalid saved preflight does not invalidate classification

calibration/region-lab/lib/pg-stability-r2-verifier.mjs:89

Evidence: A fully synthetic18cell saved run with preflight valid/acPower/cleanupComplete false, both preflight copies and manifest hashes updated consistently, still verified as synthetic_stationary_candidate_only. Not a demonstrated forged physical authorization chain.

Correction: For non-inconclusive classification reconcile preflight gates and detailed owned-resource cleanup, rather than only comparing serialized copies.

### PGR2-R4 — Rearm exhaustion dispatches early

calibration/region-lab/lib/pg-stability-r2-runtime.mjs:53

Evidence: After6earlyrearms, callback invoked at9ms for10msdeadline. Independently found and reproduced again by Codex.

Correction: Never invoke user callback while before deadline. On exhausted bounded rearm fail/abort with retained reason, or enforce reviewed bounded non-early behavior.

### PGR2-R5 — Invalid periodic host samples are not enforced

calibration/region-lab/lib/pg-stability-r2-runtime.mjs:373

Evidence: Independent runtime reviewer fake broker returned verified-empty helper exitCode1, sample valid:false/acPower:null/cleanupComplete:true and HOST_QUERY_FAILED/HELPER_NONZERO_EXIT. Inherited collector rejects acPower===false only and drops valid/reasons; sampler final cleanup may pass.

Correction: Enforce valid===true, cleanupComplete===true and acPower===true at the R2 periodic wrapper boundary and retain failure details. Add a failed periodic helper regression after valid preflight.


## Reproduction and scope

Exclusive audit: docs/audit/region-lab-calibration-2026-11-28/codex-pg-r2-review-20261203/. main-counterexamples.json records the campaign/verifier probes, early-fire-counterexample.json records the independent adapter finding reproduced by Codex, and review-decision.json attributes each check. The watchdog test shortens only the injected timer callback in a disposable synthetic test; no frozen packet limit or source was edited. Fully synthetic saved evidence was modified only in a disposable directory and then removed. These are engineering counterexamples, not physical measurement results.

Next: correct these gaps in an additive/versioned implementation, preserving this rejected39pinproposal/source baseline; add targeted regressions and meaningful mutation evidence, refresh exact proposal/source identities and obtain narrow re-review. No physical authorization should be requested until accepted. The existing timing-screen authorization does not cover the18cellPostgreSQLdiagnostic.

S8-M3 ACTIVE; S8-M4 WAITING; Stage8 INCOMPLETE. Full simulator accuracy remains29passed,9failed,4inconclusiveof42. No source fixes, receipt activation, build, native execution, database launch, commit or push occurred during this review. Audit/report/shared-status changes are uncommitted.
