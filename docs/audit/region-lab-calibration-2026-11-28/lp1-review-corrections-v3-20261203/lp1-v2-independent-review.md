# LP1 corrections v2 independent re-review

Decision: CHANGES REQUIRED (engineering only). Separate fresh reviewer; no author implementation work performed.

Reviewed manifest SHA256: cb0a202ec8277d920924ce4fd353b0ba6a81e994023bea9c9b23426ba46dd09d
Declared 40-source inventory: 1a60f13625f4db334d101197a429c4416eeaeb870b5cca0fd49a9ead22c5ddae
Observer SHA256: 899a3b7f2c7e374b92f41435c8519feb6141b75859cb2512e406cbd586f0b1af
Tests SHA256: 3eaa70f6c1b4d12bd24ae31eb5aad2bd5e3af953ec1f44e8ebf03cca68e68de3

## Confirmed finding

[P2] LP1-R2 remains partially open: OWNED_TREE_REMAINS accepts an impossible empty PID-list branch.
Location: calibration/region-lab/lib/timing-r2-low-perturbation-observer.mjs:12 (acceptance), :132 (caller), :172 (H2 classification).
The new predicate accepts assignedCount > 0 with an empty remainingPids array. Frozen native/timing-r2-win32-job-broker-v4.cs HandleVerify, lines 1865-1868, appends job.Pid whenever a non-exited branch has an empty queried list. Such a raw reply cannot be emitted by that frozen branch.

Targeted first-verify input: {reqId:4,ok:true,jobId:'job-1',exited:false,verified:true,descendantsChecked:true,rootExited:true,reason:'OWNED_TREE_REMAINS',assignedCount:2,remainingPids:[]}.
Observed: H2_NON_ROOT_PROCESS_OBSERVED; fault:null; launches:1; cleanup:true; reasons:['OWNED_QUERY_TERMINATED'].
Control variant assignedCount:1 also accepted, as OTHER_NON_AFFIRMATIVE_INITIAL_VERIFY with fault:null.
This is injected inconsistent synthetic evidence, not an observed physical failure. It confirms incomplete semantic validation, not an ownership-cleanup failure. Require rejection of impossible non-exited empty-list shapes before causal classification, plus additive H1/H2 branch regressions. LP16 lines 415-420 currently exercise H3 contradictions only despite its title mentioning complete-exit evidence.

## Prior findings and coverage

LP1-R1 addressed: wrong/missing/string/nonpositive/fractional successful resume PID fails closed; failed acknowledgements may omit a PID but any emitted PID is validated.
LP1-R2 partially addressed: original contradictory H3 now invalidates; coherent H3 remains recognized. Residual finding above prevents acceptance.
LP1-R3 addressed for demonstrated mismatch: actual frozen normalized proof reference retained with request/job scalars; original promise and rejection identity preserved; post-cleanup equality includes discriminating fields/PID list. No added decode/deep clone in verify hook. Same-length retained-root-PID tamper now fails closed. Frozen consumers do not mutate the returned proof in the inspected code.
LP1-R4 addressed: immutable failure envelope is 190 bytes; exact 190-byte accepted minimum returns 190 bytes; 200 cap also returns 190. Raw chunks remain retrievable from broker.rawWire(); smaller-than-minimum configurations reject.
Active-query cancellation coverage addressed in LP19: active running acknowledgement and suspended pending-resume cancellation compare RPC sequences and original cutoff to frozen runner, prevent second launch and require cleanup or honest unresolved outcome. This is synthetic coverage, not physical timing certification.

## Fresh checks

Extracted and replayed only LP15-LP19 against live source: 5/5 pass. Replayed prior same-length independent probe: wrong resume -> LP1_RESUME_PID_IDENTITY; contradictory H3 -> LP1_VERIFY_SEMANTICS; retained-byte PID tamper -> LP1_RAW_BASE_PROOF_DISAGREEMENT; 200-byte output -> 190 bytes. Targeted empty-list and exact-minimum probes executed successfully.
Reproduce from this directory with node lp1-v2-independent-targeted.mjs and node lp1-v2-independent-additive.mjs. Both read live source; they do not run native transport or write repository files. Historical same-length probe was executed directly, read-only.
Read AGENTS.md, PROJECT-STATE.md, latest handoff entries, contract, prior report/decision/probe, manifest and archived-v1 diff. Git log read succeeded; git status failed due work-tree/environment access even with explicit --work-tree, so no clean-tree claim is made.

## Scope and limitations

No repository/shared-document edits, .env reads, full-suite replay, builds, native helper/broker execution, physical tests, receipt activation/reset or consumed-evidence changes. Only local reviewer scripts/report were created in the allowed workspace. Full 40-pin/36-source/binary/history preservation, original14 assertion-body equality, fresh syntax and mutation checks belong to main's parallel verification and are not claimed as independently replayed here.
Physical matrix remains unregistered (physicalMatrixRegistered:false); manifest executable:false, nativeExecutionAuthorized:false, attemptsAuthorized:0. No additional physical scope or authorization is supplied by this review. S8-M1 remains active; Stage8 incomplete; original physical failure cause unresolved.
