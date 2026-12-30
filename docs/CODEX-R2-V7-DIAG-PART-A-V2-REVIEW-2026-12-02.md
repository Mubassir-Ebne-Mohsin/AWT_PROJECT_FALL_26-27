# Codex Part A v2 implementation review — S8-M1

2026-12-02. **CHANGES REQUIRED: diagnostic stop-gate enforcement. S8-M1 stays ACTIVE; milestone IDs unchanged.** Additive instrumentation exists, but v2 is not accepted for native authorization. Antigravity remains implementation owner. No native run/rebuild/receipt activation/PartB drain performed by Codex.

## Checkpoint and fresh evidence

Packet3b48bf0ea8b73165599346354637a11dd2d44d1e2083254fc626a0f38b3b9563;36-file inventoryc43cde27cddb962188f9370a9234bb891543535d0bcbabd1deda69c5e592fd4b; observer4b2fd0c0f9db7aa5460e788b8b27dc7b5723b1c9f8343698a46bb982a1bab008; submitted audit0cf6f077598683b5f1c98ed303883b8c02cb90b02940f4a47ab2cb11831db25f. Inspected CLI authorization/pinning/one-shot path, passive raw Buffer tap, raw/derived proof capture, cleanup-call wrapping, derived-field provenance and classifier.

Fresh exclusive runner replay passed7/7 PartA tests,13 assertion mutations (8 runtime+5 packet),3 syntax checks and the missing-receipt CLI refusal.33 V7 and36 full-closure pins match; existing frozen binaries, historical evidence and activated V7 receipt preserved; diagnostic receipt/run and R2 ledger absent. Existing reported58/60 live-receipt R2 suite state is not replaced by these7 passing new tests. Existing submitted audit not overwritten.

## [P2] Unknown AC power bypasses the diagnostic's explicit Online requirement

Dedicated CLI delegates to unchanged runStageBPhase1SequentialR2 without an additional strict diagnostic AC gate. That historical native-validation path permits all-Unknown power observations. classifyPartADiagnosticSessionR2's clean30-sample branch checks sample.valid/cleanupComplete but does not require acPower===true.

Independent synthetic probe uses the real observer and unmodified phase runner with every frozen-helper response Unknown+LF. All30 samples execute, all acPower values are null, and diagnostic classification is INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES. The diagnostic packet requires AC Online; this is a host/power prerequisite violation, not a clean non-recurrence session. No physical run was used for this counterexample.

Enforce the distinct diagnostic Online requirement, stop new samples on false/null power with required bounded owned cleanup, and classify host/power-invalid or incomplete evidence appropriately. Do not rewrite V7 base acceptance semantics or manufacture true from null. Add Online positive, Offline and Unknown-from-first/Online-to-Unknown regressions through the actual diagnostic execution path; assert no subsequent sample launch after the diagnostic power gate fails and no clean-non-recurrence result.

## [P2] Capture-budget breach invalidates only the final report while sampling continues

Observer _diagAccountBytes latches a fault and drops new capture but does not notify the diagnostic driver to stop. The CLI supplies no diagnostic abort/stop signal to the phase runner. Existing DA-5 also triggers a separate H1 sample4 failure, masking whether the capture fault itself stops sampling.

Independent otherwise-clean probe with supported test cap900B faults at sample0's job-exited event (captured800B; attempted968B), yet executes all30 samples. The final classification is correctly INVALID_OR_INCOMPLETE_DIAGNOSTIC; this is NOT a false successful report or a native1MiB overflow claim. It shows continued workload after required telemetry is lost. Enforce a diagnostic-level stop before the next sample after budget failure, preserving current owned cleanup and partial evidence; do not cancel verification/shutdown RPCs needed to close ownership. Keep the real1MiB cap unchanged and use reduced caps only in isolated synthetic tests.

Add an otherwise-clean budget-only regression (no independent H1/timeout failure) asserting bounded stop and no new launches after the fault, plus a mutation removing that stop. Preserve cleanup/ownership assertions. If DA-5's current continued-sample expectation becomes obsolete, follow AGENTS.md's owner-approval rule before correcting it; do not weaken cleanup assertions or alter reviewed V7 tests.

## Next Antigravity action — same milestone, narrow correction

Archive reviewed v2 baseline/packet/audit. Correct only the strict diagnostic power and capture-fault stopping paths in additive PartA modules; preserve all33 V7 pins/binaries/receipts/markers/failure evidence. Use explicit diagnostic-level cancellation integrated with the existing immutable cutoff and keep return/proof semantics and native verification behavior unchanged. Add regressions and targeted assertion mutations, rerun source-only checks/preservation, and return an exclusive new proposed packet revision with updated full closure/guide for Codex re-review. No new top-level milestone is created.

No diagnostic execution is authorized yet. Do not activate distinct receipt, reuse V7 native authorization, rebuild, add50ms drain, reset ledger or commit/push. Source review must pass before separate exact owner diagnostic authorization.

Evidence/scripts: docs/audit/region-lab-calibration-2026-11-28/r2-v7-diag-part-a-v2-codex-review-20261202. Independent probes reuse synthetic helper functions via in-memory export with test registrations suppressed; all real observer/phase modules are unmodified, no native process or receipt writes. No implementation edits by reviewer. Review/shared notes uncommitted; claim released. S8-M1 ACTIVE, M2-M4 WAITING; physical V7 cause inconclusive; Stage8 incomplete.
