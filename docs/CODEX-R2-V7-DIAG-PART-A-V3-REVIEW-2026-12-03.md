# Codex Part A v3 source review — S8-M1

2026-12-03 (Asia/Dhaka). **ACCEPTED for the separately authorized diagnostic execution checkpoint. No remaining blocking findings in this narrow source review.** This accepts the v3 diagnostic stop-gate correction and package, not the physical diagnosis, native validation, simulator accuracy or Stage 8 completion. Antigravity remains implementation owner. No native execution, rebuild, receipt activation, implementation fix, 50 ms Part B drain, commit or push was performed by Codex.

## Reviewed identity

- Packet: calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v3.proposed.json; SHA256 0b9815a8bf457a52f51034ef95d0e0323668b49c801501be7e5f3e334c6ca11a.
- Complete 36-file closure: 7032d91ea5a02c4142cac2e66a981aede0fda4776ad6e617cfb95850c8df5234; 33 preserved V7 files and 3 additive diagnostic files.
- Observer adcce786c208f11d0a18d8b0d2375eaf04e8fa2578649f34b6c5295695a08ed3; CLI 36cfbe0e675d559aadc7b734dcc7394c22f431b988e480116c8e8df932e70611; tests 416555782567e75f93e4ba19c28926dfa2271807aeaa3ebda5b921b294919e5d.
- Submitted guide 9993ec862a6ac741c7c2d101cb510491fb0e6fef63c4dead4fe55f6eff23f693; submitted audit a7a345ad769ae4135ff3d9b7d5394118d3063c81f79cc5c617c74fdb674aca4e. All exact hashes rechecked before saving review.

## Findings resolved and fresh verification

The prior v2 power finding is resolved: observer latches Offline/Unknown on job-exited, preserves false/null power values, and blocks subsequent launches. The diagnostic driver supplies cancellation and a write-once 5000 ms shared cleanup cutoff to the unmodified V7 phase runner. Stop notification waits for required owned cleanup; verify/terminate/shutdown remain available. The classifier independently requires acPower === true for a clean 30-sample non-recurrence result.

The prior capture-budget finding is resolved: overflow latches a stop, retains fault metadata and partial evidence, and invalidates the diagnostic. The observer hard launch fence also blocks a further launch RPC without an external abort signal. The production cap remains 1 MiB; 900 B is an isolated synthetic-test value. Owner-approved DA-5 correction preserves cleanup/ownership/invalid-classification assertions; DA-8 and DA-9 exercise actual CLI integration.

Fresh redirected replay of the submitted source-only runner: 3/3 syntax checks, 9/9 tests, 11/11 runtime assertion mutations and 5/5 packet mutations passed/caught. Mutants exited with assertion failures rather than timeouts. Live CLI refused with exit 2 and TIMING_R2_DIAG_PART_A_RECEIPT_MISSING. The submitted audit was not overwritten; only the replay destination was changed in memory.

Independent probes reused the test's deterministic fake transport/clock through in-memory helper export, with test registration suppressed; the real observer/driver/phase modules stayed unmodified:

| Case | Completed records | Launch RPCs | Result |
|---|---:|---:|---|
| Online control | 30 | 30 | INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES |
| Unknown from first sample | 1 | 1 | Host/power stop; null preserved |
| Offline from first sample | 1 | 1 | Host/power stop |
| Online to Unknown at sample index 7 | 8 | 8 | Host/power stop; no sample-8 launch |
| Otherwise-clean 900 B capture limit | 1 | 1 | INVALID_OR_INCOMPLETE_DIAGNOSTIC |
| Direct observer, 900 B, no external abort | 2 | 1 | Invalid; second record is rejected-launch attempt, not another physical launch |

All six probes independently assert zero unresolved containers, cleanupComplete true and broker exit 0. The direct-fence case records one rejected post-stop launch, as designed. These are synthetic correctness checks, not timing or physical-host acceptance measurements.

Fresh preservation audit verifies 33/33 V7 pins, 36/36 diagnostic closure pins, frozen binaries, historical evidence/receipts, screen1 and frozen V4 inventory. Diagnostic receipt/run and R2 ledger remain absent. Existing reported 58/60 live-tree R2 state remains disclosed; this review does not claim a green complete R2 suite or modify the two receipt-state assertions.

## Next checkpoint — same fixed milestone

S8-M1 remains ACTIVE. Mark finalized diagnostic source/package review complete; the next action is separate explicit owner authorization bound to this exact v3 packet and inventory, then Antigravity activates only the distinct diagnostic receipt and executes at most one bounded Phase-1-only session with the frozen V7 binaries. No authorization is granted by this review. No rebuild, full Stage B run, Phase 2/3, Stage C measurement, 50 ms drain, automatic retry or consumed-authorization reset is included.

Keep unchanged host/power/watchdog/cleanup gates, exclusive one-shot output and marker, raw-wire provenance and all historical failed evidence. Review the retained physical evidence before selecting a corrective implementation. A root-only snapshot does not prove spontaneous drain; 30 clean samples remain inconclusive. M1 closes only after its physical diagnosis and justified correction/source checkpoint are accepted. S8-M2–M4 remain WAITING. Latest full simulator accuracy remains 29 passed, 9 failed, 4 inconclusive of 42; Stage 8 INCOMPLETE.

Evidence and replay/probe scripts: docs/audit/region-lab-calibration-2026-11-28/r2-v7-diag-part-a-v3-codex-review-20261203. No source/test/protocol/receipt changes by reviewer. Review and shared status documentation remain uncommitted; claim released.
