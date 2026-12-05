# Codex final narrow review: broker V2 shutdown fix

2026-11-30. Decision: narrow shutdown finding resolved at source/synthetic level. Recommend exact owner approval of prospective V4 packet 4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3 for compilation/binary freeze and isolated controlled native V2 containment tests only. This is a recommendation, not approval or native acceptance.

## Independent verification

Replayed all 18 synthetic tests: 18 passed, zero failed. Rechecked the exact prior counterexample with current production adapter code and synthetic state: broker exited code1, now6000, cutoff5000, no protocol fault. verify remains unavailable and shutdown now returns ok:false, inBudgetVerified:false, expiredBeforeShutdown:true. Never-started versus unverified-exit versus repeat-after-recorded-valid-shutdown cases are separated. Historical evidence is explicitly distinguished from fresh verification and cached only on a successful in-budget clean shutdown path.

Verified submitted audit b782a51f0645a806a26ffcd4fd5fd902c6746330b36c13dfcd1e5eb3c6018bfd and all three updated file hashes. Verified unchanged exact V4 proposal, uncompiled C# source145b476f..., prior V2 audit987f947d..., eight earlier frozen broker submitted hashes, ten diagnostic source hashes and22 saved PostgreSQL artifact hashes. Broader preservation and seven fault catches remain submitted evidence, not a full independent replay. V2 executable absent; measurement receipt deferred/zero attempts/unconsumed.

Coordinator checker initially expected submittedHashes rather than the new audit's updatedHashes key and stopped before tests. Corrected only the reviewer checker to use the actual schema; rerun passed. No submitted implementation/test/audit file changed.

## Next authorized boundary

Owner approval is required by the V4 packet authorization.exactOwnerApprovalBeforeCompilationOrNativeExecution. Suggested approval: "Approve exact V4 containment packet 4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3 for one compilation/binary freeze and isolated controlled native V2 containment tests only."

After approval Antigravity should record the exact receipt, compile using the pinned compiler, preserve build provenance, freeze the new binary hash and run the specified native verification (including parent registration before resume, negative rollback proof, near-cutoff multiple-job cleanup, immediate framing rejection and previous containment guarantees). Return evidence for Codex review before harness integration or separately authorized timing measurements.

No protocol redesign or further synthetic-only revision is requested by this narrow review. Native correctness and timing feasibility remain unverified. No compiler/broker/native workload, physical campaign, SQL, implementation edit, commit or push performed by Codex. Stage8 remains incomplete. All review outputs local/uncommitted; reviewer claim released.

Evidence: docs/audit/region-lab-calibration-2026-11-28/broker-shutdown-fix-coordinator-review.json; reproducible checker: docs/audit/region-lab-calibration-2026-11-28/review-broker-shutdown-fix.mjs.
