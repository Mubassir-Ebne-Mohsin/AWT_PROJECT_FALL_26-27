# Mandatory acquisition seal: R3 source correction

2026-12-06, Asia/Dhaka. Owner-approved implementation by Codex, solo/no subagents.

**Status: IMPLEMENTED_SOURCE_ONLY_NARROW_REREVIEW_PENDING.** The additive path now requires the acquisition seal before positive combined runtime/result consistency. This is implementation evidence, not independent review acceptance, package acceptance or physical qualification. S8-M4 remains ACTIVE; Stage 8 remains INCOMPLETE; historical accuracy remains 29 passed, 9 failed and 4 inconclusive of 42.

## Problem and resulting behavior

The reviewed V4 session/V3 result path could accept saved runtime consistency without invoking the strict V4 acquisition capture validator. Contradictory stop-helper Job accounting was retained but not required to pass its acquisition join.

New session V5 assembles evidence after native-control/observer closure, invokes the actual existing bridge/lifecycle/V4 capture seal within the original cutoff, and requires successful acquisition sealing alongside the existing runtime/module/thread checks. It does not substitute a boolean for validation. Cleanup still runs before acquisition validation, so invalid evidence does not strand handles.

Result V4 requires the genuine session's private captured result, complete campaign cleanup, the same context/exposure window/original cutoff, exact runtime and acquisition hashes, the acquisition evidence format and the mandatory acquisition-consistency result. Cell V5 and campaign V6 consume this verifier; the campaign persists the sidecar even when its validation fails, stops and refuses retry.

The saved acquisition payload includes retained TDH frames, source observer frames/proof, Job accounting/histories, admission/chronology, journal, cleanup roots/jobs, host transcript/exit state, original seal inputs and the admission-bound final seal inputs. Hashes and context/cutoff bind the channels. Failed acquisition payloads retain their raw sources and `metadataConsistent: false`. Existing budgets are enforced; over-budget or unresolved evidence cannot pass.

## Additive implementation

| New file under `calibration/region-lab/lib/` | Responsibility |
| --- | --- |
| `pgcpu1-required-acquisition-seal-v1.mjs` | Builds joins from retained sources, checks fixed chronology bytes, serializes successful/failed acquisition evidence. |
| `pgcpu1-typed-campaign-session-v5.mjs` | Automatic mandatory seal; cleanup preservation, cutoff enforcement, combined capture. |
| `pgcpu1-typed-parent-entry-v4.mjs` | Existing typed workload logic bound to the new private session identity. |
| `pgcpu1-typed-campaign-result-v4.mjs` | Mandatory private, context/window/hash/cleanup-bound combined result verification. |
| `pgcpu1-typed-campaign-cell-v5.mjs` | New session/parent/result/campaign wiring. |
| `pgcpu1-observed-campaign-v6.mjs` | Requires the new verifier, retains invalid sidecars and stops without retry. |

New tests: `test/pgcpu1-required-seal-v1/required-seal.test.mjs`. New checker: `tools/check-pgcpu1-required-seal-v1.mjs`. All prior source/test/native files and default paths are preserved. No existing tests were edited.

## Verification

- **530/530 checks across 20 explicit files**, zero failures/cancellations/skips: the prior 521 plus 9 new regressions. The explicit list and TAP output are saved in the audit.
- **9/9 new regressions:** full coordinator/cell replay with mandatory seal; both R3 counterexamples; missing Job scope, source loss and unknown identity refusal; private-result/cross-cell/changed-bytes/cutoff/cleanup checks; real campaign verifier invocation, failed-sidecar persistence and no retry. Campaign negative checks use injected preparation failure and assert the specific result-verifier failure; they are not a successful nine-cell physical campaign.
- **8/8 behavioral faults detected** in parsed private JS copies: weakened count check, weakened history cap, optional seal bypass, incorrect acquisition hash, lost failed-evidence retention, skipped cleanup gate, omitted campaign verifier and omitted cell-context join. Each must fail inside a loaded test body as an AssertionError, excluding syntax/import/cancellation/unhandled-rejection failures. No native TEXT or compilation claims.
- **8/8 new ESM syntax checks**. Temporary mutation copies also pass syntax checks.
- **256 enumerated prior pins plus all 18 reviewed V3 files unchanged**; old V2 inventory manifest remains `10bf5628...`, V3 inventory remains `943a6f53...`. Historical review findings/evidence are preserved.

The actual full-cell R3 count-two and changed-cap responses now produce an invalid captured result. Their raw Job evidence remains saved, and all simulated owned handles are released. The clean replay validates through the existing V4 seal and the new result verifier.

## Initial failures retained

The initial new replay exposed that the reused fixture's first child preceded its hardcoded QPC admission snapshot. Shifting the clock before observer startup then correctly failed clock binding. The new in-memory fixture was corrected to advance after observer binding and before child launch, without editing the frozen fixture. An expanded missing-Job injection initially matched no multiline source; it was corrected and all requested injections now require an actual source change. Two initial mutations failed as Error/TypeError rather than the checker's required AssertionError; explicit positive and retention assertions were strengthened. Initial logs remain in the audit; no thresholds or prior tests changed.

## Boundaries and next step

The automatic assembler currently joins journal-held roots and the held/adopted postmaster. Additional descendants without a held identity are refused, including unknown preparation/backend processes. It never invents a nonce/lease from TDH PID/path or filters an unjoined process away. Full live descendant-identity/configuration readiness must be resolved or demonstrated in the qualification package before physical authorization. No claim is made that an arbitrary real PostgreSQL topology is qualified.

The old reviewed path remains historical and unchanged. A fresh package must pin session V5, parent entry V4, result V4, cell V5 and campaign V6; the old inactive qualification packet is not upgraded or accepted here. The eight-file inventory is an implementation inventory, not a transitive build manifest.

Next: narrow independent source re-review of the exact inventory and new R3 counterexamples, followed by the pending configuration/descendant/exposure/build-closure package review. No native compilation/loading, real Workers, PostgreSQL/SQL, ETW, preflight, receipt activation, fitting or measurements occurred. Zero physical attempts. No commit/push. Changes remain uncommitted.

Audit: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-required-seal-20261206/`.

Exact eight-file inventory SHA-256: `95ae313ab369018a005cf5019e2a6d9802d3b9d8a911a7903aa6b629cf55de3a`.
