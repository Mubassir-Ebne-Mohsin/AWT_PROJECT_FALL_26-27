# Codex narrow R1/F2 and R2/F4 re-review

2026-12-06, Asia/Dhaka. Independent solo source-only review; no subagents.

**Verdict: CHANGES_REQUIRED.** Both targeted low-level lifecycle defects are corrected. One additional P1 integration finding remains in the requested acquisition-sealing path: the session/cell/campaign can report saved consistency without requiring the new acquisition seal validator. This is not package acceptance or physical qualification. M4 remains ACTIVE; Stage 8 remains INCOMPLETE; historical accuracy remains 29 passed, 9 failed and 4 inconclusive of 42.

## Exact inputs and preservation

- Reviewed manifest: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-typed-host-r1-r2-20261206/source-inventory-v3.json`.
- Exact SHA-256: `943a6f53c44b0b5d67c0565331008604dfa923ebef33b84ca769292952d7d05c`.
- All **18** listed files match their bytes/hashes; all **256** enumerated prior pins match their expected bytes/hashes.
- The enumeration contains the 237 earlier paths and 19 V2 source files, including REVIEW3. It does **not** enumerate `source-inventory-v2.json` itself, despite the report wording. That manifest was separately checked against `10bf5628f5f26801acf990ce8d36fa900a22aacdcda02d1a1eca07a6a291918d`; there is no actual hash drift. This is a nonblocking enumeration note, not a source defect.
- No implementation or existing test file was changed by this review. Review scripts, evidence, report and shared-status updates are the only review changes.

## Targeted correction dispositions

| Finding | Disposition | Independent evidence |
| --- | --- | --- |
| R1/F2: unobserved, prematurely disposed native stop helper | CLOSED_SOURCE_ONLY for the original launch/handle defect | The normal-stop contract declares and pins `pgctl-stop`; JS performs arm/create/held identity/register/bind/resume/exit; native V6 retains it in the ordinary lease/registry. A targeted offline replay confirms open handles before finalization, raw Job evidence before bootstrap evidence, release afterward, and runtime trace consistency. The separate seal-to-result integration still has R3 below. |
| R2/F4: expected close rejected as failed | CLOSED_SOURCE_ONLY | Actual frozen V1 transport is wrapped, raw `failed: true` remains visible, expected sync/async/during-terminate close joins at the original cutoff, and effective genuine failure remains false for clean closure. Early closure, messageerror, malformed reply, unresolved RPC and join timeout probes are refused. Abnormal exits and missing records remain rejected by the integrated session/workload. |
| F1: private source-closure identity | PRESERVED_SOURCE_ONLY | Descriptor returns the original branded object and the workload/session enforce the genuine binding. |
| F3: ownership marker verification | PRESERVED_SOURCE_ONLY | Actual canonical byte/hash and FileId checks remain in native preparation/adoption/stop and JS proof checks. The retained and new suites cover marker tampering and identity changes. Native filesystem/ABI qualification is still pending. |
| F5: emergency success without evidence | PRESERVED_SOURCE_ONLY | Missing evidence remains unverified and cleanup fails; complete supplied proof still uses the frozen validator, exact frames and supplied accounting. No physical emergency proof was collected. |

## R3 — P1: acquisition seal is optional in the integrated result path

Relevant locations:

- `calibration/region-lab/lib/pgcpu1-typed-campaign-session-v4.mjs:356` exposes `sealBridgeEvidence` only as a manual after-close operation.
- `pgcpu1-typed-campaign-session-v4.mjs:370` finalizes the bridge and later computes positive consistency from transport closure and runtime-module/thread validation, without requiring the acquisition seal.
- `pgcpu1-coverage-provider-lifecycle-v7.mjs:112` returns transport closure; its raw proof join and `capture.seal` run only in the separately invoked `sealEvidence` method.
- `pgcpu1-typed-campaign-cell-v4.mjs` captures only `captureTypedCampaignRuntimeV3(session)`. It does not call the acquisition seal.
- `pgcpu1-typed-campaign-result-v3.mjs` and `pgcpu1-observed-campaign-v5.mjs` verify runtime consistency/window/hash bindings but do not require a sealed acquisition result.

The newly added capture validator is useful and strict when invoked, but the actual session-to-cell-to-campaign path does not invoke or require it. The standalone capture test exercises it separately. Retaining raw Job evidence until after handle release does not establish that its counters, limit histories, admission/chronology and TDH lifetimes agree.

### Reproduced offline counterexamples

The review imports an in-memory copy of the existing fixture with a **single simulated native-response change**. No implementation/test file or actual native host is modified or executed.

1. Change only the reported `pgctl-stop` child Job `accounting.totalProcesses` from **1** to **2**, leaving the declared one-process helper and raw TDH trace unchanged. After normal preparation, exposure checkpoints, cleanup and session close:

   - `cleanupComplete: true`
   - `metadataConsistent: true`
   - `bridge.lifecycle.sealed: false`
   - retained stop Job `totalProcesses: 2`
   - the actual `verifyTypedCampaignRuntimeV3` returns `savedEvidenceConsistent: true`.

   This is a cross-source contradiction that the V4 seal's cleanup-Job predicate (`totalProcesses === 1`) would reject if that validator were mandatory.

2. Change the simulated raw Job limit history's `after.activeProcessLimit` from **1024** to **2048**. The same path again returns positive cleanup, runtime metadata and saved consistency while acquisition is unsealed. The native emitter itself checks limits before emitting; this negative test deliberately supplies contradictory source data to demonstrate the missing consumer join. It does **not** claim that the pinned native emitter was observed emitting an invalid limit.

The counterexamples obtain **no physical qualification or Stage 8 acceptance**: those flags remain false. The defect is that required acquisition evidence is not part of the integrated saved-consistency gate, and the advertised end-to-end source path can proceed with an unsealed, contradictory acquisition channel.

### Required correction

Make acquisition closure/validation mandatory before the integrated cell/result can be considered source-consistent. Either compose the existing V4 seal into finalization/capture or add a separately required private acquisition result to the cell/campaign verifier. Join the exact retained TDH frames, normal-stop frames/identity, graph, raw child/bootstrap Job counters and histories, admission/chronology and their hashes; persist the evidence and bind its successful private result to the same cell, context and original cutoff.

Missing, contradictory or failed sealing must remain pending/invalid and fail the combined cell gate. Do not merely set `sealed: true`, clear faults, alter native counters, drop extra events, or accept runtime-module consistency as a substitute for acquisition consistency. Retain raw evidence and attempt all cleanup even when validation fails.

Add end-to-end regressions in which valid native-response-shaped Job evidence passes and each of the two counterexamples fails in the **actual result/campaign verifier**, plus missing/failed-seal cases. Keep all now-correct R1/R2 and F1/F3/F5 checks and all frozen thresholds/pins intact. Return a fresh exact inventory for narrow re-review before package acceptance.

## Independent verification

- **521/521** scoped offline checks pass across all **19** explicit files. **9/9** new regressions pass independently. No failures or cancellations were suppressed.
- **16/16** reviewed ESM files pass `node --check`.
- **18/18** source-fault definitions were independently rerun against unchanged targets/tests: **16** JS behavioral variants explicitly parsed by the original checker, and **2** native TEXT-only variants. A copied review adapter changes output location and failure observability only, retains all per-fault logs, requires all nine test bodies to load, and excludes import/timeout/unhandled-rejection infrastructure failures. No C# syntax, compilation, ABI or runtime qualification is claimed.
- All **18** reviewed file hashes and **256** enumerated prior hashes match. The V2 manifest and REVIEW3 hashes were separately checked. Both target defects' positive/negative probes use actual adapter classes and in-memory ports.
- The raw limit/counter contradiction probes still produce positive integrated saved consistency despite the green suite and fault results. The new seal implementation is tested; its mandatory integrated consumption is missing.
- Initial review scripts assumed an array-shaped manifest and `bytes` fields. Correcting them to `manifest.files` and enumerated `expectedBytes`/`expectedSha256` resolved the harness errors. No genuine pin mismatch occurred. This is recorded in `verification-notes.txt`.

Evidence: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-r1-r2-codex-review-20261206/` (`pin-check.json`, `combined-tests521.txt`, `regression-tests9.txt`, `probes.json`, rerunnable probe script, `faults/` and final summary).

## Status and next step

Antigravity remains implementation owner. Connect the mandatory acquisition seal/result gate, add the targeted regressions and return for narrow review. This stays within M4; it is not a new milestone. No qualification package is accepted by this report.

No native compilation/loading/execution, real Worker, PostgreSQL/SQL, ETW, preflight, receipt activation, fitting, measurements, commit or push occurred. Zero physical attempts were consumed. Review changes remain uncommitted. Stage 8 remains INCOMPLETE and historical accuracy remains 29/9/4 of 42.
