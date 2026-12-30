# Codex review: frozen broker V2 native checkpoint

2026-11-30. Implementation progress and frozen build verified. One focused native coverage item remains before claiming the approved native checklist complete or moving to harness integration/timing authorization.

## Independently verified

Audit f650c91951fc9f3e927fc7da1babeb2488d06004618d153a34d2a789f111cc97 and all nine submitted hashes match. Frozen V2 binary is42496 bytes, SHA256 3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f. Compiler/source/binary/receipt provenance checked; C# source still145b476f.... Eight earlier frozen broker submitted hashes, ten frozen diagnostic sources and22 PG artifacts match. Replayed current18 synthetic tests:18 pass,0 fail. Reviewed the native test source and submitted8 native passes/7 assertion faults; did not independently replay native workloads. An unchanged native replay would not cover the branch below. Measurement receipt remains deferred,zero attempts,unconsumed. No compiler/broker run or implementation edit by reviewer.

## Remaining native verification gap: positive remaining budget

Native test5A starts shutdown with approximately4500ms available, exercising ordinary in-budget cleanup. Test5B sets the cutoff to now+120ms, sleeps140ms and then calls the adapter's shutdown. The adapter sees the expired cutoff, destroys stdin and returns before sending a shutdown RPC. Therefore5B proves expired-adapter EOF/KILL_ON_JOB_CLOSE cleanup; it does not exercise native HandleShutdown with a small POSITIVE remaining budget. Its elapsed<1500ms assertion is not a demonstration of the native per-job remaining-budget waits. This is a coverage gap, not an observed kernel-wait overrun or a request to redesign the broker.

The exact V4 packet requires a near-cutoff, multi-job, slow-exit remaining-budget check, including rechecks between jobs/proof and correct late-evidence handling. Synthetic clamping tests and ordinary/fully-expired native tests are useful but do not establish that specific native path.

## Antigravity next task: one focused test/evidence addition

Preserve the frozen source/binary/provenance and all prior audits. Add a separate controlled native regression using the existing hardcoded test_slow_exit_for_cutoff profile with two live jobs. Enter the real shutdown RPC while a measured small positive budget remains; capture that the RPC was actually written before the adapter cutoff, plus the broker reply and elapsed/budget evidence. If the call expires before native dispatch, record it as not exercising the intended branch rather than a pass. Assert that accepted proof is in-budget, and any late/unresolved proof remains invalid while emergency cleanup leaves no owned processes. Exercise the native per-job recheck path where feasible and retain focused fault/static coverage showing fixed fresh per-job waits cannot satisfy the contract. Do not weaken deadlines or force late evidence to pass.

Use the existing exact V4 isolated-native-test authorization; no timing campaign or new workload profile is requested here. Avoid another binary build or broad harness fork. Return the added test/hash, fresh exclusive native evidence and preserved initial failures for a narrow review. Existing5B should remain described accurately as expired-entry cleanup. Do not rerun unrelated campaigns/full fault suites unless the new work justifies it.

## Boundaries

After this native checklist item is verified, next is separately scoped harness integration engineering, followed by review and separate owner authorization of the nine-cell timing screen. Stage8 incomplete. No V4 harness activation, SQL, measurements, commit or push performed here; all coordinator files local/uncommitted and reviewer claim released.

Coordinator evidence: docs/audit/region-lab-calibration-2026-11-28/broker-v2-native-coordinator-review.json. Reproducible source/hash/synthetic checker: docs/audit/region-lab-calibration-2026-11-28/review-broker-v2-native.mjs.
