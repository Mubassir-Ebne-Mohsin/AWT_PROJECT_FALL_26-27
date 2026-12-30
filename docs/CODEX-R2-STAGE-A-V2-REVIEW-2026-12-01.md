# Codex corrected R2 Stage A V2 review

2026-12-01. **CHANGES REQUIRED: one remaining identity blocker and one source-inventory gap.** Antigravity remains sole implementation owner. No implementation/native changes by reviewer.

## Verified progress

Inspected full revised sampler,19-file inventory, ownership/deadline tests and runner. Fresh exclusive runner replay passes21 R2 tests plus53 compatible frozen tests and14/14 submitted faults;10 ESM syntax checks pass. Submitted audit665af779808825b212e16793c8acf3072b4eb15f9bd79f3203f9706807cd5ab3 verified;19 candidate pins match replay/disk,44 old V4 pins and13 saved run files preserved. Binaries/R2 ledger remain absent.

Prior strong-proof acceptance bug is fixed: affirmative fields and in-time proof are now checked. preExecutionBound/survivesWorkerTermination false are refused/quarantined. Hung launch is now bounded from the original sample deadline, cutoff options propagate, and submitted fake-clock stop/late-launch/idempotent-close scenarios pass. These improvements are accepted as progress; no physical guarantees inferred.

## R1 [P1] Missing identity fields are still accepted

In calibration/region-lab/lib/timing-r2-host-sampler.mjs inspectHandle, role and generation are checked only if !==undefined, and containerId/identityToken are validated only if supplied. They are therefore optional, despite the handoff saying coherent identity is affirmatively required.

Fresh independent synthetic launch returns scopeId,pid and all3 affirmative containment flags plus complete positive exit proof, but omits role,generation,containerId,identityToken. Sampler accepts it: sample.valid=true, sample.cleanupComplete=true, close.cleanupComplete=true, quarantinedScopes.size=0. No identity links the accepted handle to this sampler generation.

Require all4 fields, correct types/nonempty identifiers, exact role/generation and stable binding to the returned job/PID. Reject missing as well as mismatched fields, quarantine/verify rollback without deleting another scope's ownership. Add isolated missing-field/empty/mismatched cases and assertion mutations; keep a correctly bound positive fixture. Preserve current proof/deadline checks.

## R2 [P2]19-file inventory is not the complete local import closure

Independent static traversal starting from the listed .mjs files finds3 executable relative imports missing from TIMING_SOURCE_ALLOWLIST_STAGE_A_R2:

- calibration/region-lab/lib/collector.mjs (imported by protocol.mjs)
- calibration/region-lab/lib/v3-method.mjs
- calibration/region-lab/lib/empirical-fit.mjs

The last two are reached through collector.mjs. These are loaded local modules even when their exported collection functions are not called. The claimed complete transitive closure is not correct. Add them to the explicit allowlist without changing old source, and add an independently computed local-import closure check that fails when a required module is omitted. Refresh the inventory/audit in a new exclusive output. Keep Stage A provenance distinct from future Stage B/C binary/runtime provenance.

## Next task for Antigravity

Stay within existing authorized Stage A engineering-only scope. Archive the current reviewed V2 baseline and audit, resolve R1/R2 with new focused regressions/mutations, run fresh full relevant synthetic verification/preservation checks, then resubmit Stage A. Do not proceed to compilation/native validation or treat this review as Stage B acceptance. No need to alter the approved measurement method or gates to fix these implementation omissions. Preserve prior audits, old tests, frozen sources/binaries and consumed R1 evidence; no ledger reset/receipt activation/new preflight/measurement/commit/push.

Remaining integration limits from the prior review still apply: physical R2 coordinator/worker/collector runtime is not yet implemented by the guarded callback seam; it must be reviewed before Stage C.

Evidence: docs/audit/region-lab-calibration-2026-11-28/r2-stage-a-v2-codex-review-20261201/verification-replay.json and independent-evidence.json. No native workloads. Review/shared notes uncommitted; claim released. Stage8 incomplete; original R1 attempt consumed; simulator29pass/9fail/4inconclusive unchanged.
