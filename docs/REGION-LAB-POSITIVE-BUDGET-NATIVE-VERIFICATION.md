# Focused positive-budget native shutdown verification

2026-11-30. Completed the user-requested focused test closing the coverage gap in ANTIGRAVITY-WIN32-BROKER-V2-NATIVE-REVIEW.md. No existing broker source, adapter, binary or test changed. New test: calibration/region-lab/test/timing-r1-win32-positive-budget.test.mjs.

## Recorded outcome

Three checks pass: real native positive-budget shutdown, five deliberately invalid proof variants rejected with AssertionError, and native source clamping guard rejecting an in-memory fixed2000ms-per-job wait mutation. The latter is a static source contract check, not execution of a modified native binary. Scoped syntax and lint checks pass.

Two existing hardcoded10-second test_slow_exit_for_cutoff jobs were alive before shutdown. The exact frozen binary3981d195... received a shutdown RPC (recorded reqId7) with 245.4239ms left in a250ms parent cleanup window. Native acknowledgment reported shutdown:true, expiredBeforeOrDuringShutdown:false, allVerifiedEmpty:true, inBudgetVerified:true and unresolvedCount:0. Adapter completion/process exit occurred 72.5876ms after dispatch, 172.8363ms before the parent deadline. Both job PIDs and broker PID independently confirmed dead. Actual command write and native acknowledgment establish the positive-budget native path rather than the prior fully-expired adapter-only EOF path.

Fault variants: no native dispatch, expired dispatch, late proof receipt, invalid native proof and unresolved ownership. They are pure proof-validator faults against a valid fixture. All five fail with AssertionError. The static guard also catches removal of GetRemainingWaitMsLocked from per-job shutdown waits. This check does not force a kernel wait to consume the entire budget or establish arbitrary scheduler behavior. It supplies the previously missing controlled native positive-budget path, alongside preserved synthetic/expired-entry checks.

The run passed on its first attempt; no retry or threshold adjustment.45 frozen/prior artifact hashes reverified before/after. Frozen C# source/binary/provenance, all prior native/synthetic tests and saved evidence remain unchanged. Timing receipt remains deferred, zero attempts and unconsumed. No rebuild, SQL, application-service changes, nine-cell timing campaign, commit or push. All new work local/uncommitted.

## Evidence and next step

docs/audit/region-lab-calibration-2026-11-28/positive-budget-native-20261130/native-evidence.json records timestamps, raw acknowledgment, owned PID exit checks, faults and hashes. test-run.json retains complete TAP output; verification.json records lint/preservation and summary. baseline.json preserves pre-run hashes. Helper scripts retained for review; never overwrite existing evidence. To rerun the test, supply a fresh exclusive STRESSFORGE_POSITIVE_BUDGET_EVIDENCE path and run node --test --test-concurrency=1 --test-reporter=tap calibration/region-lab/test/timing-r1-win32-positive-budget.test.mjs, only under the applicable isolated-native authorization.

The identified native checklist gap is closed. Next is separately scoped timing-harness integration engineering with the verified frozen V2 backend; then review integrated source pins, resource accounting, lifecycle and deadline evidence before separate owner authorization of the nine-cell timing screen. Stage8 remains incomplete and production accuracy is not established by containment tests.
