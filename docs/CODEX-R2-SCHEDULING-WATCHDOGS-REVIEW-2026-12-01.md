# Codex narrow R2 scheduling and watchdogs review

2026-12-01. **CHANGES REQUIRED: one total-watchdog cleanup coordination blocker.** Antigravity remains sole implementation owner. This is source/synthetic review only, not native authorization or Stage 8 completion.

## Reviewed checkpoint

Runner SHA256 7d67b3c3cc6bdafcc08153ed31e26dc1484ee4c1893c3b56f1138e5996ebcc89; submitted audit 3452d4405be66dba73e2bdf6e167787a0518b0dc44d7493a1db3cdb57e55e927. Fixed tick pre-arming, early-wake rearm, overlap detection and pending-operation watchdogs are present. Accepted R1/R1a transport remains intact. R3/R4 CLI/native-fixture/count/partial-build evidence work stays explicitly deferred.

## Finding [P1]: total watchdog finalizes before phase cleanup completes

In calibration/region-lab/lib/timing-r2-stage-b-runner.mjs, runBoundedPhase races the entire phase promise against totalWatchdog. At total expiry it returns null immediately. Actual runStageBPhase3ControlledSuiteR2 simultaneously enters its awaited runBoundedCleanupR2 path. The orchestrator therefore writes its final summary while owned phase cleanup is still pending; the phase result and unresolved cleanup outcome are absent (phase3:null). Promise.race does not cancel or join the phase promise. Phase 1/2 finally teardown has the same structural exposure. A failure verdict is appropriate, but does not establish cleanup completion or preserve its eventual outcome.

Independent deterministic probe uses the REAL Phase 3 function nested in the REAL orchestrator, fake timers only, a hanging first check, and an onAbort cleanup held behind a controlled promise. At 180000ms both watchdogs fire. Observed: summaryReturned:true, summarySaved:true, cleanupStarted:true, cleanupFinished:false, activeTimerCount:1, phase3:null. After explicitly releasing the cleanup promise, cleanup finishes and timers clear. No child/native process is involved. Evidence and reproducible script are in docs/audit/region-lab-calibration-2026-11-28/r2-scheduling-watchdogs-codex-review-20261201.

## Required narrow correction (R2 only)

Keep the 180000ms failure boundary and existing 5000ms cleanup limit unchanged. Separate expiry/abort from finalization: notify the active owned phase, stop further work, then join its teardown under one immutable shared cleanup cutoff before final summary. Capture the partial phase and affirmative cleanup proof, or explicit unresolved debt if teardown cannot be proved. Avoid detached cleanup and avoid renewing cleanup budgets between layers. A forever-pending injected phase must also finish as a bounded failure with explicit unresolved state, never silent null. Preserve late-operation/failure evidence and do not convert timeout into success.

Add deterministic integration regressions with the actual Phase 1/2 or Phase 3 implementation nested under total timeout, delayed cleanup success and cleanup that never completes. Assert no final summary before cleanup settlement/cutoff, no next phase, fixed cutoff, captured unresolved evidence and no pending timers after finalization. Add a mutation that restores early finalization and fails via assertion. Archive current source/audits; do not edit accepted transport or frozen artifacts. Return another narrow R2 checkpoint before R3/R4.

## Verification and limits

Fresh submitted verification replay passed 42 R2 + 53 compatible frozen tests (95 total), all 7 assertion mutations and 3 syntax checks. Replay verified 44 frozen V4 pins, 13 consumed screen1 files and 18 preserved historical hashes; deferred CLI refusals remain and R2 binaries/ledger absent. The green suites do not exercise the nested cleanup race demonstrated above. Existing verification output was not overwritten. No implementation edits, C# compilation, native execution, physical preflight, measurements, receipt activation, ledger reset, commit or push.

Review and shared status notes are uncommitted; claim released. Stage 8 remains incomplete; last full reported accuracy is 29 passed / 9 failed / 4 inconclusive of 42. Consumed R1 timing attempt remains consumed.
