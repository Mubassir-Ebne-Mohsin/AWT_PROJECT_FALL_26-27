# Codex adjudication of Antigravity V4 integration review

2026-12-01. Decision: changes required before final source freeze, final registration or physical timing authorization. These are defects/coverage gaps in Codex's integration checkpoint; passing tests did not cover the reported failure paths. No implementation correction is claimed by this review.

## Independent replay

Verified exact review report SHA256 d337a065a3aff6c65318ebe4259e92de118dedd909239097380f2bf2213afeb0 and original reproduction script5adb6644.... Replayed the original source in memory with only import/file-location translation and an exclusive output path. All five synthetic reproduction predicates return true; all14 existing integration tests still pass. Replay evidence bytes exactly match original b0ce0d816f335e05b1dd63f87598952e4c62a66bebf308135dfeea443a4e1e08. Canonical code, original review/evidence and receipts unchanged. No native broker/worker workload, physical preflight or measurement.

## Accepted findings and qualifications

- Findings1,2,4: confirmed failure branches skip worker/sampler shutdown after broker cutoff-lock failure, retain a busy slot after clean launch rollback, and leave a ghost coordinator entry after verified resume rollback. Fix both worker and parent paths while preserving unresolved ownership for unverified rollback; do not merely clear errors.
- Finding5: confirmed a broker-truncated output flagged outputBudgetExceeded can still produce a valid sample. The V4 boundary must turn the marker into an explicit query failure, including the parent path, without altering the frozen adapter/V3 sampler just to hide the issue.
- Finding3: the injected+2ms origin offset deterministically reproduces request rejection. This establishes an offset-sensitive failure path, NOT an observed+2ms offset or a proven claim about real Node worker clock origins. Verify/declare the clock-domain contract. Use a conservative validated mapping or appropriate cap without extending an original deadline; do not reset any immutable cell deadline by accepting a fresh remaining duration on receipt. Keep original expired/non-finite/mismatched-clock refusal tests.
- Finding6: strengthen cross-container ownership regression with a valid live parent-owned binding, so a removed guard fails because an unauthorized operation is actually attempted/accepted, not because undefined data causes TypeError. Add relevant broker test suites and mutation-loader/evidence dependencies to the next source/evidence pin set where claimed. Reusing passing suites after runner-only lint-global changes was explicitly disclosed and is not itself proof of invalid tests; the corrective source changes nevertheless require a fresh verification run.
- Source-only cleanup/serialization/port-ordering comments merit scoped regression checks. They are not independently observed native leaks here. Preserve correct state and claim only tested behavior.

## Corrective scope for Codex

Preserve exact reviewed V4 source/test/runner snapshots and all old engineering results under a separate immutable baseline before editing. Add corrective integration code and NEW regression coverage while retaining prior assertions. Repair1/2/4/5 and define/test the conservative clock handling for3; improve ownership fault and source inventory for6. Keep the frozen broker binary/source/provenance, V3 modules, old measured data and both physical receipts unchanged. Any truly obsolete existing assertion remains subject to AGENTS.md's owner-approval rule; no weakened/deleted checks.

New regressions must exercise refused cutoff while original worker/sampler close still runs, clean vs unresolved launch rollback, delayed/rejected registration and resume failure, clock-coordinate differences without deadline extension, marked output truncation, and genuine cross-scope access. Run one clean complete corrective verification with assertion-based faults, syntax/lint and preservation hashes; keep initial failures. Return the corrected checkpoint for narrow independent re-verification.

The measurement preparation draft020c8430... remains a non-executable historical draft. Its provisional source pins must be refreshed in a NEW final candidate after correction/review, never silently overwritten or approved as-is. Antigravity's review is complete; PostgreSQL preparatory audit is complete; the immediate dependency is this corrective integration pass. Stage8 incomplete. No commit/push or measurements authorized by this adjudication.

Coordinator replay: docs/audit/region-lab-calibration-2026-11-28/antigravity-v4-review-coordinator-replay-20261201.json. All outputs local/uncommitted. Claim released.
