# Codex review: corrective broker V2 and prospective protocol V4

2026-11-30. Packet 4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3. Decision: protocol direction accepted, one narrow adapter correction before native freeze/activation approval. No further protocol redesign requested.

## Verified progress

Independently ran all 16 synthetic regression tests: 16 passed, zero failed. Native C# checks in this suite are static; no compilation or kernel behavior was tested. Verified native V2 executable absent, submitted audit SHA256 987f947d96e725b04c2e47e2cfbbd640862fe40781b336a103c78f8b6794a0ed and all six submitted hashes. Prior broker submitted hashes (8), frozen diagnostic sources (10) and saved PG artifacts (22) agree. The submitted six adapter faults, six proposal faults and broader preservation groups remain submitted evidence rather than independent full-run replay.

The candidate adds the requested explicit suspended-launch / parent-register / resume sequence, strict negative rollback handling, shared-budget clamping and bounded UTF-8 framing. These are substantial corrections to the prior review. The new seven-command protocol and controlled slow-exit profile are explicit in the prospective V4 packet; compilation/native tests still require exact owner approval. The nine-cell timing screen remains deferred with zero attempts.

## Remaining finding: [P1] already-exited shutdown fabricates in-budget verification

In calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs, shutdown() begins with an early return for !this.child || this.exited, setting inBudgetVerified: !this.protocolFault. It bypasses cleanup deadline evaluation and requires neither a prior successful shutdown acknowledgment nor verified empty-job evidence. Ordinary broker crashes do not set protocolFault.

Independent zero-process counterexample: broker exited with code 1; now=6000ms; immutable deadline=5000ms; no framing fault. verify() correctly returns exited:false, verified:false, BROKER_EXITED_PROOF_UNAVAILABLE, but shutdown() returns ok:true, alreadyExited:true, inBudgetVerified:true. Broker process exit alone is not evidence that all owned descendants exited and were proved empty within the shared cutoff. KILL_ON_JOB_CLOSE is a safety mechanism, not retrospective in-budget proof.

## Narrow next task for Antigravity

Correct this early-return branch only and add focused regressions. Distinguish a never-started client, an unverified/crashed broker, and a repeated call after a previously verified shutdown. Cache successful immutable shutdown evidence only when collected within the original deadline; never infer it from protocolFault being null, exitCode zero or current process absence. Abnormal exit, no prior proof and late cleanup must not report inBudgetVerified:true. A repeat may return explicitly identified historical proof without claiming a fresh in-budget verification. Preserve unresolved ownership and avoid silently converting it to success.

Preserve current candidate/audit and frozen earlier broker evidence. Submit corrected adapter/test hashes and fresh exclusive audit; no new harness fork or protocol revision is needed for this JS-only correction unless actual method/source contract changes. Keep the C# candidate uncompiled and do not activate native tests or timing measurements before the applicable exact approval. Return for final narrow review, then owner V4 compilation/native-test approval can be considered.

Evidence: docs/audit/region-lab-calibration-2026-11-28/broker-v2-coordinator-review.json; reproducible zero-process checker: docs/audit/region-lab-calibration-2026-11-28/review-broker-v2.mjs. All outputs local/uncommitted. No broker compiled/executed, implementation files changed, measurement, SQL, commit or push. Stage8 incomplete; reviewer claim released.
