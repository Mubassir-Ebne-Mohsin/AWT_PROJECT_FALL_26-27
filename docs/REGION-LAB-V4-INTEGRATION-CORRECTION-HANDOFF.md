# Corrected V4 integration checkpoint

Status: READY_FOR_NARROW_INDEPENDENT_REREVIEW. Date2026-12-01. Owner-requested corrective engineering complete; Antigravity re-review remains outstanding. Verification SHA256 ca8b6fd29265f7037a18c754879cc14c6fb3f43ccfe65302a554a49151101cd8.

## Corrected scope

1. Broker cutoff-lock rejection no longer bypasses resource/echo/parent close. closeAfterBrokerLockV4 records lock failure and still invokes the original close path. Preflight also closes the sampler in finally; collector exceptions invoke endpoint close before restoring methods. Broker cleanup stays invalid on refusal rather than masking it.
2. A resource launch that rolls back cleanly releases its busy slot only if no owned/coordinator entry or new unresolved rollback remains. Unverified rollback keeps capacity blocked and cleanup invalid.
3. Absolute per-query requests are validated for finite/non-expired values and conservatively capped by parent-now+5000ms and the established immutable cell cutoff. The original absolute requested timestamp is retained when smaller, so delayed requests do not get a fresh duration. The injected+2ms test is robustness coverage, not evidence of real Node clock skew. Cell cutoff identity/expiry remains unchanged. Inspect this contract in narrow review; it does not authorize a methodology change for measurement.
4. A V4 backend boundary composes rollback callbacks on both parent and worker paths. It removes a coordinator entry only for matching scope and verified complete exit proof; failed/missing proof retains ownership. Frozen V3 sampler/coordinator and broker adapter remain untouched.
5. Broker outputBudgetExceeded becomes QUERY_OUTPUT_BUDGET, including remote completion messages, so truncated output cannot produce a valid power sample. Both parent/common host-sample paths have regressions.
6. A well-formed common scope with a different live parent-container ID is rejected before any backend verify. Removing the guard now causes unexpected acceptance/operation, caught with AssertionError rather than undefined-entry TypeError. The source inventory includes broker synthetic/native/positive-budget tests, correction tests, both relevant loader scripts and correction runner.

Additional scoped hygiene: cyclic/oversized worker messages fail fast and invalidate the session; synchronous postMessage errors settle pending RPCs; parent-sampler generation includes cell position, and construction failure closes its broker session. Optional comments not physically exercised remain subject to independent review rather than blanket claims.

## Fresh verification

102/102 synthetic/regression tests pass in one complete fresh final run: core16, V3 harness24, host sampler18, integration14, NEW corrections12 and broker V2 synthetic18. Six deliberate in-memory assertion faults caught: cleanup short-circuit, busy slot retained, verified ghost retained, ignored output marker, missing deadline cap and valid foreign-container mismatch accepted. Three changed/new ESM files pass syntax/scoped ESLint.64 frozen/prior hashes match, all six reviewed original files archived before edits and unchanged existing test assertions retained.

Full TAP/fault output: docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/verification-v3.json. Exact current36-file source inventory and candidate hashes: docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/ready.json. Archived reviewed baseline: baseline.json and baseline/. Source/test changes are limited to timing-r1-integration-v4.mjs, timing-r1-harness-v4.mjs and NEW timing-r1-integration-v4-correction.test.mjs; all other V4 source and existing tests remain as reviewed. New correction runner/loader and audit outputs are additive.

Initial verification.json retains a timeout from the new cyclic-message test: its receiving MessagePort was not started. Fixed that new fixture and confirmed it alone. verification-v2.json retains102 passing tests but a cleanup mutation that escaped as Error rather than AssertionError. Strengthened only the NEW fixture to mimic collector all-settled close handling, and asserted the clean second launch explicitly. Final verification-v3.json reruns the complete suite and all faults cleanly. No previous test or evidence was weakened, deleted or overwritten.

## Antigravity task and boundaries

Follow docs/ANTIGRAVITY-V4-CORRECTION-REREVIEW-ASSIGNMENT.md. The checkpoint is now stable; inspect ready.json hashes, compare baseline copies and independently check findings1-6, especially negative proof handling, delayed/expired deadline semantics, parent cleanup and genuine ownership fault behavior. Use exclusive new review artifacts. Do not modify canonical code or run native workloads. Return an evidence-backed verdict; no independent approval is claimed here.

Timing receipt remains deferred/0 attempts/unconsumed. Frozen broker source/binary/provenance, V3 modules, original failed measurements, earlier protocols/receipts and Antigravity review artifacts remain intact. No compilation, physical preflight, nine-cell screen, SQL, application-service change, commit or push. All work uncommitted. Prior non-executable measurement draft remains historical with provisional old pins and must be replaced by a new reviewed final package after re-review. Stage8 incomplete.
