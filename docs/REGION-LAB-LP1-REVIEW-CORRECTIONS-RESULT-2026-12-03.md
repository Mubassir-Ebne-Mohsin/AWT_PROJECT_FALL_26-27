# LP1 review corrections — independently accepted engineering checkpoint

2026-12-03 (Asia/Dhaka). **ACCEPTED FOR ENGINEERING ONLY after narrow independent re-review. S8-M1 remains ACTIVE.** Owner requested correction of LP1-R1–R4,additive regressions and independent re-review. No physical experiment,build,new receipt,marker reset,commit or push occurred.

## Corrections

| Finding | Correction and regression |
|---|---|
| R1,resume PID identity | Successful resume replies require a positive safe-integer PID matching the bound launch;any PID emitted on an error reply is also checked. LP15 covers wrong,missing,string,zero andfractional values. |
| R2,contradictory verification semantics | Coherent frozen-branch shapes required before hypothesis labels. LP16 covers H3 contradictions and a positive H3 control;LP20 rejects impossible non-exited empty PID lists and preserves the exact native root fallback as OTHER rather than H1/H2. |
| R3,raw/base proof disagreement | Retain bounded references/scalars for actual frozen-super.verifyJob results while returning original promise/errors unchanged;no added parse/deep clone during cleanup. Compare discriminating normalized fields andPID list after owned cleanup. LP17 covers same-length retained-wire tamper,promise/rejection identity and coherent controls. |
| R4,serialized fallback overflow | Minimal immutable failure envelope is190bytes;smaller serialized caps explicitly reject. Every accepted cap can hold the failure envelope;200-byte configuration returns190bytes,not385. LP18 checks multiple caps and retained raw evidence. Default4MiB serialized cap unchanged. |
| Cancellation coverage | LP19 cancels while running or waiting on suspended resume,compares frozen RPC/cutoff behavior,prevents a second launch and requires verified cleanup or honest incomplete/unresolved status. |

Only the new LP1 observer and new test file changed. Versioned LP1 driver and engineering CLI stayed unchanged;all36 historical sources andfrozen native binaries preserved. Normalized proof references are safe under the inspected frozen client/sampler,which do not mutate those returned proofs. Additional reference bookkeeping still has overhead;neither this change nor synthetic timing certifies zero/reduced real perturbation.

## Review sequence and retained evidence

Original reviewed LP1 snapshot archived before fixes at docs/audit/region-lab-calibration-2026-11-28/lp1-review-corrections-v2-20261203/baseline. New LP15–LP18 failed by assertions against that observer;LP19 already matched frozen teardown. Corrections passed19groups/15mutations/4syntax and preserved original14 assertion bodies.

Independent reviewer Erdos confirmed R1/R3/R4/cancellation but found R2 still accepted OWNED_TREE_REMAINS with assignedCount1 or2 andempty remainingPids. The frozen broker appends the root PID on that non-exited empty-list branch. Its review andv2 sources were archived in docs/audit/region-lab-calibration-2026-11-28/lp1-review-corrections-v3-20261203. LP20 failed againstv2,then passed after the narrow semantic correction. The exact legitimate assignedCount0/rootExitedfalse/single-root fallback is allowed and classified OTHER;foreign/duplicate/rootExitedtrue variants fail closed. Original LP01–LP19 source/assertion bodies retained.

A trial cutoff +1000ms mutation survived because the existing min-deadline clamp neutralized the change. Its logs are retained under thev2 audit/equivalent-cutoff-trial;it was replaced with an effective earlier-cutoff mutation. Final counts below include only behavior-changing variants caught by assertions,no timeouts. No failed evidence was relabeled or discarded.

## Final exact freeze and verification

Manifest:calibration/region-lab/lp1-engineering-source.v3.proposed.json;SHA256 **3f69fa9f5b2b81949a7c2079c5d0a83521f398ff93eb9abc3eb0899e2b4be45c**.

40-source inventory:**45e042c6aa4cf7e15dfe69e9e179e233bb221710b62ce0efad29475388eec926**.

Main verification:docs/audit/region-lab-calibration-2026-11-28/lp1-review-corrections-v3-20261203/final-engineering-verification.json:

-20/20 test groups,0failures;original19 assertion bodies unchanged.
-16/16 deliberate mutations caught with AssertionError/exit1,not timeout.
-4/4 syntax checks;40pinned files and35local ESM imports,zero missing.
-36baseline source pins,2frozen binaries and17history files preserved;v1/v2 reviewed snapshots separately archived andverified.
-Private frozen scheduler/watchdog/cleanup helpers remain LF-normalized byte-identical.
-Actual engineering CLI verifies this manifest and refuses physical --run with LP1_ENGINEERING_ONLY_NO_REGISTERED_PHYSICAL_PACKET.

Independent reviewer:docs/audit/region-lab-calibration-2026-11-28/lp1-review-corrections-v3-20261203/lp1-v3-independent-review.md. Separate read-only reviewer checked corrected counterexamples,coherent controls,exact190-byte bound andLP20/fallback parity;it accepted engineering only with no confirmed residual finding in the narrow delta. Full20-suite/16mutation/preservation checks are main's checks,not falsely attributed as independent replay. Git status limitations in the reviewer environment are disclosed;main supplied repository/pin checks. Review acceptance is a separate agent assessment,not a human audit or physical certification.

The frozen manifest's independentImplementationReview pending field is historical freeze metadata;external independent-review-decision.json records the subsequent acceptance WITHOUT altering reviewed manifest bytes. Older v1/v2 manifests are history andno longer describe live corrected LP1 bytes;usev3 above.

## Remaining scope

Original physical cleanup failure cause remains unresolved. Accepted observer engineering is diagnostic tooling,not a fix or proof that the historical failure vanished. Native integration is still deliberately unavailable:sources are synthetic/engineering-locked andthere is no registered physical matrix or active LP1 receipt. Next work is a reviewed native-integration/controlled-observation plan andsource scope,then exact packet/source review andseparate owner physical authorization if justified. Never rerun consumed prior launchers.

S8-M1 remains active until its existing observed-diagnosis/correction gates are satisfied. M2–M4 remain waiting;latest full simulator accuracy29passed/9failed/4inconclusive of42 unchanged;Stage8 incomplete. No thresholds/grace intervals/termination rules changed. Files anddocumentation remain uncommitted;claim released.
