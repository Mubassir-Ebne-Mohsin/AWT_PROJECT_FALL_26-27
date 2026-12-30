# Codex V7 forced-cleanup diagnosis review

2026-12-02. **Source-only path reconstruction and observability-gap diagnosis ACCEPTED. Choose Option1: telemetry-only diagnostic contract FIRST. Root-cause identification remains inconclusive; Option2 PartB drain behavior is not approved.** Antigravity remains sole implementation owner. No new native execution, retry, rebuild or source correction is authorized by this review.

## Reviewed evidence

Diagnosis report SHA256fa1d22c0c4b48a548111e33874b4073b04f59cd086714478ba788126ad2e5b8d; reproduction699207393334e5f1efa80687a5f08d34b8cf91bf99437aff8618ecb291cfe3f9; submitted auditbe24765c72399c13d0ce160235be5cd6334d81aedf18f3fe98f593684b9cb97c. Inspected sampler cleanup escalation and broker/client verify contracts against saved sample5 and shutdown reqId20.

Fresh exclusive replay passed5/5 synthetic cases against unmodified live V7 modules;33 V7 pins/13 saved run evidence files/2 frozen V7 binaries/13 consumed screen1 files/44 frozen V4 pins preserved. R2 ledger remains absent. Reproduction's counterfactuals support the reconstructed initial verify -> forced terminate -> post-terminate verify path and show why pre-cleanup failure/malformed-proof branches would differ. Original raw verify replies are still absent; reconstruction is source-and-request-count inference, not a recovered native wire trace.

Antigravity additionally reports58/60 existing R2 tests, with2 failures caused by live receipt expectations after authorized activation. Those suites were not rerun in this review. Do not describe the overall existing suite as green, erase this result, reset the activated receipt or weaken tests. Future diagnostics should use explicit immutable/disposable receipt fixtures; follow AGENTS.md before changing existing assertions.

## Cause is not uniquely established

All3 synthetic H1/H2/H3 payloads yield the same outward failure. This demonstrates non-identifiability from saved records; it does not establish which kernel event occurred. The ~2.45ms cleanup and extra RPCs are compatible with several causes and do not empirically rank rundown lag above query failure. Keep H1 as a candidate, not a confirmed cause. No external evidence was consulted to establish the report's asserted sub-millisecond Windows rundown behavior.

Precision: acPower:true establishes successful parsing of an accepted Online token, not its exact newline representation (the parser accepts Online, Online+LF and Online+CRLF). Future observation of rootExited:true/assignedCount1/remainingPids[root] confirms that observed snapshot only; proving a transient rundown requires later EMPTY transition without termination, with no intervening ownership changes. A diagnostic that immediately performs existing forced cleanup cannot by itself establish spontaneous drain. Do not label H1 '100% confirmed' from one root-only snapshot.

## Next Antigravity task: Part A telemetry-only bounded diagnostic contract

Prepare a concrete source-only diagnostic plan/schema and exact proposed packet BEFORE any physical run. Preserve verification behavior: no new retry/poll/grace interval, no50ms drain, no changed termination rule or cadence. Capture existing first verify raw reply before normalization, derived proof, role/generation/scope/job/root identity, reqId, monotonic request/receipt times, forced escalation cause, terminate reply, second verify reply and cleanup outcome. Retain failures and missing fields honestly; if old native wire omits win32Error, record unavailable/null with provenance rather than invent0.

Prefer reusing frozen V7 helper/broker when JS-side wire capture suffices to distinguish existing reply cases. Any request for new native error-code telemetry needs an explicit versioned source/build rationale and separate reviewed authorization. Do not modify/rebuild V7 in place. Instrumentation must be bounded and observed; its timings are diagnostic, not automatically accepted performance evidence.

Propose ONE Phase1-only session, at most30 anchored1s samples, unchanged60s phase watchdog, original immutable5s cleanup, preflight2048MiB/during1536MiB/4CPUs/AC gates, stop on first non-affirmative initial verification (after completing existing required owned cleanup), host/power/overlap/watchdog failure or30 clean samples. No auto retries. A clean30-sample session without recurrence is INCONCLUSIVE for root cause, not evidence that V7 failure vanished. Define H1-compatible/H2/H3/other/invalid outcomes without prescribing a speculative fix.

Pin full instrumentation/source/packet closure and any reused frozen binary hashes, use exclusive output paths and a distinct diagnostic receipt/one-shot authorization contract. Preserve V7 activated/archived receipts, markers, failure evidence, binaries and R2 ledger absence. Return the bounded telemetry-only contract to Codex for review. Native run/build requires separate explicit owner authorization; none granted now. Do not combine diagnosis with PartB behavior changes. Source implementation can be separately scoped after contract review.

Evidence: docs/audit/region-lab-calibration-2026-11-28/r2-stage-b-v7-diagnosis-codex-review-20261202. No pinned source edits/native/receipt changes/ledger reset/commit/push by Codex. Review/shared notes uncommitted; claim released. Stage8 incomplete; historical full accuracy29passed/9failed/4inconclusive of42 unchanged.
