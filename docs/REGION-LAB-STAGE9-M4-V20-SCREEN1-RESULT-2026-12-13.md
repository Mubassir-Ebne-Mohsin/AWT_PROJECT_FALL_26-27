# V20 screen1 runtime/load qualification — verified success

2026-12-13, Asia/Dhaka. **RUNTIME_LOAD_QUALIFIED.** Saved-evidence review COMPLETE. The owner completed exactly one authorized standalone screen; the attempt is consumed. M4 remains ACTIVE and Stage 9 INCOMPLETE.

## Decision and metrics

| Gate | Verified result | Unchanged requirement |
| --- | --- | --- |
| Controlled runtime cells | 14/14 PASS | All 14 required |
| Signed overhead pairs | 3/3 PASS | All three required |
| Minimum available RAM | 2,489.17 MiB | At least 2,048 MiB |
| Minimum RAM margin | 441.17 MiB | No threshold reduction |
| Logical CPUs | At least 12 | At least four |
| AC power observations | 194/194 Online | All valid and joined |
| Maximum power helper duration | 48.12 ms | At most 1,000 ms |
| Maximum required resource gap | 518.11 ms | At most 1,000 ms |
| Maximum required power gap | 1,013.82 ms | At most 2,000 ms |
| Worst HTTP/overhead generator p99 | 0.2131 ms | At most 5 ms |
| Worst HTTP/overhead generator maximum | 3.3387 ms | At most 50 ms |
| Native closures | 14/14 verified | Owned Job empty, streams/process joined |
| Host monitored duration | 170,101.10 ms | Existing campaign budget 450,000 ms |

Paired signed timer deltas were 0.0197 / 0.0462 / 0.0099 ms; signed response deltas -0.0382 / -0.0235 / 0.0028 ms. All satisfy the frozen paired gates. All six lifecycle controls, 30-power probe, 2,000-request HTTP probe and six paired-overhead cells passed. Deliberately failing/stalling/leaking/orphaning control fixtures passed by producing their specified lifecycle and cleanup outcomes; they are not application failures relabeled as successes.

## Evidence audit

Exact packet SHA256: `50643b7d7995e9fcf9b2d38360a94537dd61c7deb996bd3502b05d9350f651fb`.
Run: `s9-m4-workload-v20-20261213-screen1`.

The matching V20 saved-run verifier passed again, recomputing full packet/receipt/attempt/case-intent lineage, all raw capture and native profile bindings, complete HTTP timings/observations, all cell outcomes and overhead pairs, host coverage, terminal durability and monitoring-journal order/hash predicates. Additional audit checks confirmed post proofs after durable case persistence and actual terminal-write times after cell end. No recorded windows, bytes or timestamps were changed.

- 62 manifest file hashes and all 46 pre-journal durable monitoring writes verify.
- All 14 raw cases and native closures verify. Every owned Job reports zero active processes; shim process/stream joins and terminal persistence succeed. This is saved owned-tree evidence, not a current whole-machine process census.
- All 401 packet pins, 15 frozen review artifact hashes, 19 V20 baseline source hashes and 21 preserved failed-V19-review hashes remain unchanged.
- One manual invocation and one consumed attempt match the activated receipt. No retry or additional attempt occurred in this review.
- The owner console transcript is preserved unchanged as owner-console-output.txt. Audit code and full per-cell metrics are in docs/audit/s9-m4-v20-screen1-result-20261213/verify-result.mjs and result-verification.json. The original saved run is inventoried in place, not rewritten.

This establishes feasibility of the declared V20 runtime/load screen on this laptop under the recorded conditions, with the original 2 GiB available-RAM gate. It also provides valid physical coverage for the registered persistence/replay/containment paths. The observed host free-RAM margin is not a causal per-process memory-saving estimate or a guarantee of future host eligibility: V19/V20 baseline conditions differ, no comparative per-process peak trace was collected, and any owner-side Windows Search change was not recorded by this capture. No reduction of the eligibility or accuracy thresholds is inferred.

## What closes and what remains

The runtime/load prerequisite in the existing M4 runtime-load plan (R4 decision) is now satisfied for this exact V20 screen. Its registration remains consumed; do not rerun it. Prior failed screens stay failed and preserved.

The run correctly retains **acceptance:false** and **productionCalibrated:false**. It does not establish numerical agreement of the five Stage 9 extensions or complete M4. Next is source-only preparation/review of the separately predeclared controlled-extension acceptance campaign: independent physical references and prediction mappings, exact workload/arrival identities, validity/accuracy gates, samples, any disjoint fitting/held-out identities, budget and execution packet. Any new physical campaign requires its own exact authorization.

M4 also retains the real isolated-backend workflows: save/reopen/revisions, run/cancel, comparisons and exports. M5 performance/accessibility, M6 security/execution reliability/resource enforcement and M7 production rehearsal/release closure remain open as previously scoped. No new milestone is introduced.

No new experiment, preflight, native compilation/loading, receipt activation, runtime/source/test edit, threshold change, service/app/OS change, commit or push occurred in this review. No subagents used. New report/audit/shared status and owner-collected evidence remain uncommitted. Claim released; M4 ACTIVE, Stage 9 INCOMPLETE.
