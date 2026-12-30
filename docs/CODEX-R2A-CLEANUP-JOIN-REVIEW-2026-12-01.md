# Codex narrow R2a cleanup-join review

2026-12-01. **CHANGES REQUIRED: one affirmative cleanup-proof handling gap.** The original total-timeout premature-finalization race is corrected in the reviewed delayed-cleanup case. Antigravity remains sole implementation owner; this review grants no native authorization.

## Checkpoint and fresh verification

Reviewed runner SHA256 1a747ba88cd518a1c445f530afd8777e6ce9128cf88be6469d6042fb5bcd3ffb and submitted V2 audit 83a35ca5356caacb7340cb7ebc221bafd9c32c4c774b94ca3279c9ea64f3dcf8. Inspected expiry notification, immutable shared-cutoff join, phase teardown clamping, partial/debt records and finalization. Fresh exclusive replay:44 R2+53 compatible frozen tests=97 pass;8/8 assertion mutations caught without timeout;3 syntax checks pass.44 V4 pins/13 consumed screen1 files/21 historical hashes preserved; deferred CLI refusals and absent R2 binaries/ledger confirmed. Existing audit was not overwritten.

Independent delayed-positive probe nests the REAL Phase3 in the REAL orchestrator. At180000ms cleanup is pending and summaryReturned/summarySaved are false. At182000ms, after explicitly releasing cleanup, the summary retains Phase3, cleanup proof and the timeout failure;0 active timers remain. This confirms the previously reported early-finalization counterexample is fixed.

## [P1] Phase3 discards negative cleanup outcomes and manufactures affirmative proof

In calibration/region-lab/lib/timing-r2-stage-b-runner.mjs, runStageBPhase3ControlledSuiteR2's cleanup fn awaits check.onAbort(ctx) and onAbortCleanup(...) but discards both return values. It counts unresolved debt only if runBoundedCleanupR2 throws/times out. It then constructs cleanupComplete:true when the callbacks merely settle. Settling is not affirmative evidence of successful owned cleanup.

Two independent nested fake-clock counterexamples return {cleanupComplete:false,unresolvedContainers:3,reason:'OWNED_CHILDREN_STILL_ALIVE'} from (a) check.onAbort and (b) global onAbortCleanup. Both produce phase3.cleanupProof.cleanupComplete:true, phase3.unresolvedContainers:0 and cleanupCoordination.cleanupComplete:true, with the negative result/reason absent. The overall timeout decision remains FAILED_NO_GO, but cleanup status is false and ownership debt is erased. No actual child processes are used in these probes.

## Next narrow correction

Define and validate a concrete cleanup-hook proof contract before deriving positive cleanup status. Preserve each hook's raw outcome and negative reason, propagate unresolved ownership/debt into the check, phase and final coordination summary, and fail closed for malformed/missing proof where owned cleanup is required. A resolved Promise, void callback, or absent hook must not alone establish that owned resources exited. Keep affirmative positive controls and explicitly distinguish a verified no-owned-resources case. Avoid double-counting identical owned resources when merging proofs; retain conservative debt when identities are unknown. Do not expand into R3/R4 fixture/CLI wiring.

Add new fake-clock nested regression cases for explicit negative check-level and global-level results, malformed/missing proof, and affirmative positive proof. Preserve the original delayed/never-settling cutoff tests and existing assertions. Add a runtime mutation that discards a negative cleanup outcome and prove an assertion catches it. If existing void-return fixture expectations require correction, follow AGENTS.md's owner-approval rule rather than weakening assertions. Archive this baseline and return another narrow checkpoint for review.

Evidence and scripts: docs/audit/region-lab-calibration-2026-11-28/r2a-cleanup-join-codex-review-20261201. Independent evidence contains the delayed-positive control and both explicit-negative counterexamples. No implementation edits, C# compilation, native execution, physical preflight, measurements, receipt activation, ledger reset, commit or push. Review/shared notes uncommitted; claim released. Stage8 incomplete; historical full accuracy29passed/9failed/4inconclusive of42 and consumed R1 attempt preserved. R3/R4 remain deferred.
