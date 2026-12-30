# V18 screen2 result — complete cells, failed host coverage

2026-12-13, Asia/Dhaka. Verdict: FAILED_OR_INCOMPLETE / runtimeQualified:false. M4 ACTIVE; Stage9 INCOMPLETE. Attempt consumed; no retry.

## What passed and what did not

All14cells completed with their declared expected outcomes, native/terminal cleanup and individual checks passing. All3paired-overhead comparisons pass. The matching frozen V18 saved-run verifier reaches host validation only after replaying/verifying all14case raw transcripts, authority/profile/intent/terminal lineages and evaluations, then correctly rejects HOST_RESOURCE_GAP. This is not a qualified screen, despite all individual cell metrics passing.

Independent exhaustive per-case coverage review also found a power gap masked by the validator's first-failure return. Both failures affect overhead-5-A:

| Coverage | Observed | Existing maximum |
| --- | --- | --- |
| Resource observations | 1331.6825ms | 1000ms |
| Power proof observations | 2205.8056ms | 2000ms |

The saved analysis exposes only HOST_RESOURCE_GAP because validation stops at that first error. The additional HOST_POWER_GAP is retained in the new diagnosis, not removed or treated as pass.

## Resource and timing findings

- Minimum observed available RAM:2910.83203125MiB,862.83203125MiB above the2048MiB gate. All CPU-count/resource values passed and host.failure:null means the live minimum-resource/AC gate did not latch a failure. Missing temporal coverage still invalidates the screen.
- Host interval:169502.7586ms;2456resource observations and190power proofs.
- Seven HTTP cells, each2000verified successful roots; individual source checks and resource closure pass. Highest HTTP dispatch p99 across cells0.6219ms; highest maximum2.9714ms, below5ms/50ms limits.
- Paired B-minus-A p99-lag deltas:0.0728,0.4676,0.0287ms (limit2ms). Response-p50 deltas:0.0065,0.0011,0.0057ms (limit1ms).
-61manifest file hashes and346packet pins verified. Exact originally activated receipt bytes/owner/run lineage verified; no engineering receipt serialization bug occurred.

RAM was not the failing gate in this run. No lower floor or further app/service shutdown is indicated by this result. The14-cell native workload/control/timing successes are retained evidence, but they cannot replace the missing host observations or be spliced into another acceptance run.

## Gap location and source interpretation

Last resource sample before the gap:147515.1101ms; next:148846.7926ms. The affected case window is127058.0004–147592.4313ms. The gap spans77.3212ms before the recorded case end and1254.3613ms afterward. Native release reply was observed147581.0024ms; result reports empty/released scope, terminalPersisted:true and closureVerified:true.

Current source records endParentMs before terminal persistence. The same event loop then synchronously serializes/writes/fsyncs terminal evidence, replays/analyses raw data and persists the full case result before post-cell resource/power sampling. The affected terminal artifact is4211434bytes and full case artifact4212040bytes. These operations lie on a source path capable of delaying the monitoring timers. Their individual start/end durations, event-loop stall metrics and OS scheduling effects were not recorded, so exact stall attribution is unproven. The evidence does not justify declaring a particular fsync,CPU or background process solely responsible.

Coverage rules bracket the case with actual before/after observations; the gap therefore cannot be dismissed merely because most of it lies after the recorded end. Do not backdate/add inferred samples,trim the observed window,raise thresholds or relabel this run qualified.

## Immediate next source task

Design and implement an additive correction that protects truthful resource and AC coverage at the actual lifecycle/persistence boundaries, including large terminal serialization/raw replay. Preserve the existing1000ms resource and2000ms power coverage maxima,2048MiB gate,workload/timing/native/cleanup rules and all failed evidence. The design must explicitly preserve case-window and pre/post semantics, record actual observation times, and leave genuine in-case/required-window stalls invalid.

Add injected regressions for slow terminal persistence,slow case replay/save,late boundary observations and real resource/power gaps. Require no missing/duplicate pre/post proofs, no timestamps invented at scheduled time, and correct failure/cleanup under pressure or I/O errors. Validate the complete14-cell orchestration,not just an isolated healthy sampler. An out-of-loop observer or asynchronous/chunked evidence work may be considered only with exact scope/overhead/authority impacts reviewed; this result is not authorization for native rebuilds or physical experiments.

After the source correction passes and its exact package is reviewed, a fresh physical registration requires separate owner authorization. No automatic retry,reusing spent launchers,resume or best-cell selection. M4 controlled numerical acceptance and real-stack workflows,M5–M7 remain open. A passing cell suite alone cannot close M4.

## Evidence/handoff

Read-only audit:docs/audit/s9-m4-v18-screen2-result-20261213/review-result.mjs,diagnosis.json,review.log,artifact-inventory.json. Original run:docs/audit/s9-m4-workload-v18-screen2-20261213/s9-m4-workload-v18-20261213-screen2.

One invocation and one consumed attempt verified. No fresh physical execution,source/test modification,receipt activation,native build,gate/OS/service change,commit or push in this review. No tests rerun; measured saved-data verification is reported separately from prior offline tests. New audit/shared docs remain uncommitted. Claim released.
