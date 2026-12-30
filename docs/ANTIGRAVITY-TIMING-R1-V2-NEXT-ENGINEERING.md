# Codex V2 review: next engineering task before physical timing

2026-11-30. Antigravity remains implementer; Codex reviewer only. No submitted sources/audits edited. Codex independently replayed all20 new V2 tests (20pass/0fail/exit0), verified9 candidate file hashes and audit SHA256bffb545e063d6c1ef48272bc4241e2e744ba468ab293de8d2960f7f86ecaff19. Full72-test/10-fault/syntax/lint results are verified submitted evidence, not independently replayed in this review.10 frozen diagnostic sources/22 measured artifacts and9 V1 candidate files remain unchanged. Measurement receipt deferred/0attempts remains unchanged.

## Assessment

V2 improves the original review gaps: descendant proof is no longer invented by default; errors do not imply exit; worker-owned sampling, resource origin/delivery checks, complete timer-chain validation and parent-side cleanup bounding have new tests. Preserve these corrections. Fail-closed refusal without a real containment backend is correct safety behavior, but it is an unfinished native integration task, not completion of the approved native harness.

## 1. Complete real containment and end-to-end wiring

There is currently only a provider interface plus synthetic providers. timing-r1-resource-worker-v2.mjs:14 passes containment:null to GuardedHostSamplerV2. The default CLI/campaign supplies no concrete provider; createPhysicalWorkersV2 does not connect a parent registry/provider bridge to the actual worker entry. Therefore even an authorized physical receipt cannot make this path function.

Implement an OS-verifiable owned-tree backend with real identity/handle-bound exit proof and containment that survives resource-thread termination. Ensure the containment is established before a child can escape ownership; assigning a token after ordinary spawn is not sufficient proof. Roll back or quarantine bind/launch failures without leaking a newly spawned process. Parent ownership/registry must be real, not only an injected map in synthetic tests. Wire the physical preflight, parent sampler, resource worker and campaign to the same verified ownership design. Do not remove NATIVE_CONTAINMENT_UNAVAILABLE unless a concrete backend has met its contract. Never replace it with a Boolean claiming verification.

If the feasible backend requires new helper processes, changed workload, changed clock method, dependencies/install or altered observation overhead beyond the approved packet, prepare an exact prospective method proposal for owner approval before activation. Do not silently redesign the protocol to get a runnable screen. Continue approved engineering where possible; do not request permission again for unchanged engineering.

## 2. Fix immutable cleanup deadline propagation across delayed RPC

NodeWorkerEndpointV2 sends remainingMs:gracefulBudget (workers-v2 around235). Resource handler around100-108 reconstructs deadlineAt=clock()+rem at receipt. This resets the budget after transport delay instead of preserving the sender's absolute cutoff. Parent-side bounding is improved, but it cannot make the later worker deadline immutable or prevent the worker attempting a later native cleanup action.

Reviewer pure-handler counterexample (no actual thread, process or clock measurement): parent cleanup starts0, fixed parent cutoff5000, remainingMs3000 sent at0, handler receives at2500 and gives sampler.close a deadline5500. This demonstrates deadline translation, NOT an observed real OS500ms overrun.

Transmit and enforce the original immutable deadline in a declared shared coordinate or conservative bounded mapping; reject an already-expired request before starting cleanup actions. Do not add a new duration at receipt. Parent provider and worker must consult the same cutoff; no new kill/verify operation may begin after it. Preserve all current parent-side bounds and stale/unknown evidence behavior. Add delayed close-command, after-cutoff delivery and changed-origin tests, plus a deliberate reset-at-receipt fault. If a new coordinate contract is required, it needs exact method review.

## Deliverables for next Antigravity checkpoint

Create a separate versioned candidate and fresh exclusive audit rather than changing V2 hashes. Preserve all tests/evidence and prior failures. Implement the two items above with native backend contract tests, delayed-transport rejection tests, source/provenance pins and intended-assertion fault checks. Explain what actual OS containment behavior is proved versus mocked. A physical timing campaign remains separately authorized; do not run it or substitute it for containment verification. Any controlled real native integration validation must have clearly recorded applicable authorization and scope; do not smuggle it into synthetic tests.

Return concrete files/hashes, reproducible checks, results and initial failures, preservation checks, remaining physical limitations and exact next step. Do not request measured-screen authorization simply because72 or more synthetic tests pass. Codex reviews the stable checkpoint; owner grants required new method/measurement approvals. No commit/push, SQL, source/evidence rewriting or threshold relaxation.

Reproduction and reviewer evidence: docs/audit/region-lab-calibration-2026-11-28/review-timing-r1-harness-v2.mjs and timing-r1-harness-v2-coordinator-review.json. Stage8 incomplete.
