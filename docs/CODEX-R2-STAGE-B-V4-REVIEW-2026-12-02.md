# Codex Stage B V4 narrow R4 correction review

2026-12-02. **ACCEPTED: the two reviewed V3 R4 defensive corrections, source/synthetic checkpoint only. Stage B native acceptance remains blocked by the missing production emergency-exit verifier.** This is not approval to activate a receipt, compile or execute native workloads. Antigravity remains sole implementation owner.

## Reviewed checkpoint

Packet SHA25639ff2bc708bfa9c4524d404afe1bca1aba0294441b32d842ea76f3d37daaf016; fixtures13adf118f83e427ae9a024dc2c353a9508e9cae600a41ba3656a4226cf153787; audit093ea010ef4da432452d432d4307715d0daef4c91ccaeb7feb2addc31aa3f0db. Inspected emergency-proof callback validation, identity/cutoff checks, tracked-handle accounting, monotonic abort state, new broker/launch/RPC/post-await fences, late-handle quarantine, runner signal forwarding and CLI callback injection. No new blocker is identified in the two scoped defensive corrections.

Check10 no longer infers positive owned-tree proof from broker exit. Unverified active IDs and tracked handles retain debt. Optional verifier proof must satisfy affirmative exit fields plus exact containerId/pid/identityToken and cutoff. Once aborted, the adapter prevents later normal work and accounts for pending/late ownership under the original cutoff. Prior accepted source/synthetic contracts remain preserved.

## Fresh verification

Exclusive submitted-runner replay:106 tests pass (53 R2+53 compatible frozen),19 assertion mutations caught (12 runtime+7 packet),18 syntax checks pass.30 source pins match,26 local ESM modules and0 missing imports;44 frozen V4 pins and13 consumed screen1 manifest files preserved. Deferred CLIs remain denied, R2 binaries/ledger absent and historical preserved artifacts intact. Existing submitted audit was not overwritten.

Independent replays of BOTH previous V3 counterexamples against V4 now pass the corrected expectations:
- Framing/EOF broker exits with two known unverified jobs yield passed:false,cleanupComplete:false,unresolvedContainers:2, both IDs preserved, EMERGENCY_CLEANUP_OWNED_TREE_PROOF_UNAVAILABLE.
- A first launch delayed through onAbort no longer creates Broker B: broker count remains1 after late completion; result passed:false; pending/late ownership remains explicit debt.

Evidence/scripts: docs/audit/region-lab-calibration-2026-11-28/r2-stage-b-v4-codex-review-20261202. These are synthetic adapter probes; no actual Windows process exit/containment is established by them.

## Remaining prerequisite: real emergency owned-tree proof

The V4 guide honestly states verifyOwnedEmergencyExit defaults to null. The actual command-line entry supplies no native implementation. Consequently the standard authorized V4 command cannot satisfy the unchanged10/10 Phase3 gate: Check10 must fail closed. The green R3-1 synthetic path injects a synthetic verifier and is not evidence of a working native verifier. Do not request a passing acceptance run or imply Stage B is ready just because the two defensive bugs are fixed. A separately scoped negative diagnostic would be a different authorization, not acceptance.

## Next Antigravity task: source-only verifier design and contract

Prepare a concrete bounded native emergency owned-tree verification design before changing implementation. Specify how authoritative ownership and full-tree identity survive broker fatal/EOF exit; how root/descendant exit is independently observed; how PID reuse, missing descendants, inaccessible handles, timeout and observer failure remain inconclusive/unresolved; how one immutable5s cutoff and complete source/binary provenance are maintained; and how the real CLI supplies the verifier. Broker exit alone, a cleared dictionary, PID-only polling and synthetic callbacks must not substitute for owned-tree proof.

Compare a durable parent-owned observer with a versioned native-broker proof change and recommend the smallest feasible method. Identify exact source/contract/packet changes and synthetic negative/positive/mutation coverage. Keep pinned C# and historical packets untouched while drafting; any material native/protocol methodology change needs a fresh proposed version and review. Return this source-only design for Codex review before implementation of a changed methodology or any build/native authorization. No compile/native/preflight/measurement/receipt activation/ledger reset/gate relaxation/commit/push.

Review/shared notes uncommitted; claim released. Stage8 remains incomplete; latest full reported accuracy29passed/9failed/4inconclusive of42 and consumed R1 attempt preserved. V4 defensive fixes accepted; real verifier, refreshed executable packet, separately authorized Stage B native validation and later calibration work remain outstanding.
