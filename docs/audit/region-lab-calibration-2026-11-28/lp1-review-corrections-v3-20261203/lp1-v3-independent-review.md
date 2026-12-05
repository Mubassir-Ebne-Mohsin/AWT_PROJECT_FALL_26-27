# LP1 corrections v3 narrow independent re-review

Decision: ACCEPT FOR ENGINEERING. No confirmed residual findings in the reviewed delta. This closes my residual LP1-R2 finding; it supplies no physical authorization.

## Reviewed identity

Manifest calibration/region-lab/lp1-engineering-source.v3.proposed.json SHA256 verified: 3f69fa9f5b2b81949a7c2079c5d0a83521f398ff93eb9abc3eb0899e2b4be45c.
Declared inventory: 45e042c6aa4cf7e15dfe69e9e179e233bb221710b62ce0efad29475388eec926.
Reviewed observer pin matched: fd61517a96e604b8aee8255f782ebac9919aab10fd274e85284f049b34a76145.
Reviewed test pin matched: 6bcdfe35aeee44b0316b9fddc23f202bab439fcc8b1851a3aee53c14afe71e83.

## Residual LP1-R2 resolution

Observer line12 now requires nonempty remainingPids for OWNED_TREE_REMAINS. Both original independent counterexamples (assignedCount1 or2, rootExitedtrue, empty list) now classify INVALID_OR_INCOMPLETE_DIAGNOSTIC with LP1_VERIFY_SEMANTICS; one launch, cleanup true.
Observer lines132-133 exempt only the exact frozen fallback (oktrue, exitedfalse, verifiedtrue, descendantsCheckedtrue, rootExitedfalse, assignedCount0, singleton bound rootPID) from assignedCount<listLength rejection. This preserves the native HandleVerify fallback at C# lines1866-1868. It cannot satisfy H1/H2 classification conditions and remains OTHER_NON_AFFIRMATIVE_INITIAL_VERIFY.
Fresh LP20 (test line440) passed all empty-list contradictions, exited contradiction, and legitimate fallback RPC/sample parity with the frozen baseline.
Additional independent probes rejected assignedCount0 with rootExitedtrue, foreign singleton PID, or duplicate rootPID as LP1_VERIFY_LIST_INCONSISTENT, with successful cleanup. Coherent H1/H2/H3 positive controls retained expected classifications without faults.

## Retained conclusions and bounds/gates

R1 resume-PID validation, R3 original normalized promise/error/reference preservation and post-cleanup comparison, R4 bounded failure envelope, and LP19 active running/suspended cancellation conclusions are retained. The archived-v2 observer diff changes only the semantic predicate and narrow list exception; these other implementations are untouched. All LP01-LP19 source bytes are an exact prefix of the new test file, independently checked, not merely assertion-equivalent.
Exact serialized minimum remains190 bytes and returns190 bytes; rawWire retained216 records in the clean capped probe. No bounds or physical gate regression found in this delta. Constructor still rejects nonsynthetic transport and CLI still rejects execution without a registered physical packet.

## Fresh execution and reproducibility

node lp1-v3-independent-targeted.mjs: 2/2 groups pass (extracted LP20 plus independent controls/exception probes).
node lp1-v2-independent-targeted.mjs: both original residual counterexamples now invalid; exact-minimum cap190/size190.
Scripts read live source via absolute file imports and use fake transport/virtual clocks. Only scripts and this report were written in the allowed reviewer workspace.
Read archived prior review and v3 red-regression-result.json. The latter reports an assertion failure against v2; that red run was not independently replayed here. Full20-suite,16mutations,syntax/full preservation remain main's checks and are not represented as fresh independent execution.

## Limits

No repository/shared-doc fixes or edits, .env reads, native/helper/broker execution, builds, physical tests, receipt/marker changes or consumed-evidence changes. Git log readable; git status failed because environment did not recognize the work tree. No clean-tree claim.
Manifest remains executable:false, nativeExecutionAuthorized:false, attemptsAuthorized:0, physicalMatrixRegistered:false. Physical scope remains unregistered; separate registration/review/owner authorization is still required. S8-M1 remains active and Stage8 incomplete; original physical cause unresolved. Synthetic equivalence does not certify zero physical perturbation.
