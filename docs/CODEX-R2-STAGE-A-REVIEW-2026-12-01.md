# Codex R2 Stage A implementation review

2026-12-01. **CHANGES REQUIRED. Three ownership/deadline blockers before Stage B.** Antigravity remains sole implementation owner. Reviewed helper C# source, broker profile/hash-binding changes, new R2 core, sampler, package binder, harness and tests/audit. No compilation or native execution; static C# contracts do not certify actual Windows containment behavior.

## R1 [P1] Restore strong exit-proof validation

calibration/region-lab/lib/timing-r2-host-sampler.mjs:59-67 accepts only exited=true, empty remainingPids and inBudget!=false; it ignores verified/rootExited/descendantsChecked/ok. cleanupScope uses that predicate to delete ownership and return successful cleanup. Fresh synthetic counterexample passes explicit ok=false, verified=false, rootExited=false, descendantsChecked=false with exited=true/remainingPids=[]: predicate accepts; sample.valid=true, sample.cleanupComplete=true, subsequent close.cleanupComplete=true. This weakens the existing R1 verified-exit contract. Require a positive complete root/descendant verification proof and valid in-budget deadline evidence; missing or negative fields must retain unresolved ownership and invalidate the sample/close.

## R2 [P1] Reject post-spawn-only ownership handles

Sampler verifyHandle at220-233 checks treeBounded only, omitting preExecutionBound and survivesWorkerTermination guarantees required by the approved method. Fresh synthetic handle explicitly sets both false; otherwise complete positive proof/output still yields sample.valid=true. Require affirmative atomic pre-resume containment, survival-of-worker-termination and coherent identity binding before accepting handle/completion. Invalid/unbound launched handles must remain accounted for and go through verified rollback/quarantine; do not merely throw and lose ownership.

## R3 [P1] Enforce one deadline through launch, stop and cleanup

At388, perform awaits dependencies.startOwnedQuery without a bound; the first host timeout is armed only at404 after launch resolves. Fresh synthetic never-resolving launch leaves sample pending with ZERO deadline timers and unverifiedQueries=1. The five-second host-call bound therefore does not cover launch.

cleanupScope at236-277 establishes a new now+5000ms deadline on every call, passes no deadline/budget options to terminateOwnedTree or verifyExited, and close at468-474 accepts no shared deadline and starts another5000ms wait. Synthetic forced cleanup captures verify/terminate/verify each called with undefined options. This is not the specified immutable cell-wide shared cleanup cutoff; an outer race alone cannot bind the native operation or descendants.

Bound launch from the original sample deadline without resetting on resume/completion; establish/propagate one immutable monotonic cleanup cutoff (and explicit clock mapping) across close, rollback, terminate and verify. Reject stale/late proof, keep unresolved/unverified state after timeout, and handle late launch resolution as owned quarantined work requiring bounded verification. Do not let late completion or a second close clear debt or renew the window. Add fake-clock tests for hung launch, early and expired cutoff, near-cutoff multiple scopes, late proof/late launch, idempotent close and stop during launch; mutate each critical guard and catch assertion failures.

## Verified positively and honest limits

Fresh replay of submitted runner into exclusive Codex output:16 new R2 tests and53 post-consumption-compatible frozen tests pass,7/7 submitted runtime mutations caught,9 ESM syntax checks pass. Submitted audit digest626402b62333ca78a3364aec722ce29afb4619a7e99e4e102740d23216a711f8 verified. All14 submitted Stage A pins agree with fresh replay/current disk; replay verifies44 frozen V4 pins and13 consumed screen1 files. Deferred R2 CLI guards refuse preflight/measure; no R2 ledger or binary exists. Green submitted tests do not cover the counterexamples above. No old test assertions were edited by reviewer.

The new sampler progress/clock labels and frozen helper CLI-digest approach address prior design concerns. However R2 harness is deliberately a guarded callback seam: default physical path stops STAGE_B_NATIVE_RUNTIME_NOT_YET_AUTHORIZED; it is not an integrated real broker/worker/screen implementation. Full parent coordinator/resource-worker/collector/cleanup integration and reproducible physical transport remain future engineering and must be reviewed before Stage C.14-file Stage A inventory also omits transitive imports such as timing-r1-native-v3.mjs and its local dependencies; include the complete executable source closure plus runners/tests/provenance in the eventual frozen package. Do not describe14 as complete physical-runtime provenance.

## Antigravity next task

Stay in authorized Stage A engineering-only scope. Archive this reviewed R2 source baseline and submitted audit unchanged, fix the three blockers in owned new R2 source files, ADD focused synthetic/fault coverage preserving existing assertions, run fresh verification and preservation checks, and return a corrected Stage A checkpoint to Codex. Record initial failures honestly; do not overwrite prior audits. Do not request build/native approval as if this checkpoint were accepted. Do not compile, activate Stage B/C receipts, run native preflight/measurements, reset ledgers, edit frozen R1 artifacts or loosen thresholds. No new method/gate is approved by review.

Evidence: docs/audit/region-lab-calibration-2026-11-28/r2-stage-a-codex-review-20261201/verification-replay.json and counterexamples.json; reproductions ownership-deadline-probes.mjs and replay-stage-a.cjs use exclusive output paths. Review artifacts/shared notes uncommitted; no commit/push. Stage8 incomplete; historical29pass/9fail/4inconclusive remains separate; R1 attempt consumed.
