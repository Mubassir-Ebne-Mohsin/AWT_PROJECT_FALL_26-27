# Reviewer decision: revised containment addendum V2

2026-11-30. Proposal8da2c6c92d9ab318eb062d2f5416f61524589474b8ec24963be3e0de2b2b337b reviewed. Codex independently ran the proposal runner into a separate fresh review artifact: selected compiler positive/negative source-free checks pass,5 faulty variants rejected, all declared frozen source/artifact groups unchanged. No source compilation, broker execution or physical timing run occurred. Implementation remains owned by Antigravity.

## Resolved

Supported compiler flags/C#5 constraint replace unsupported /deterministic. Source/command provenance is honestly separated from byte-identical rebuilds; actual binary freeze/pinning and build logs are required. Extra broker process is explicit; bounded4096B control lines,2 concurrent jobs,1024B child output, closed commands and test/production mode isolation are specified. All parent timing/resource/cleanup limits remain unchanged. Controlled native tests have explicit profiles; full9-cell timing screen remains unauthorized.

## One remaining protocol ambiguity before exact approval

brokerContract.monotonicCleanupCutoffEnforcement.lockRule permits remainingMsFromCutoffLock converted once by the broker, OR an absolute cutoff delta anchored to hello. These are not equivalent under a delayed first lock message. Locking once prevents later extension but does not prevent a stale initial duration from creating a later deadline.

Protocol counterexample only (not executed broker code): parent cutoff5000, send at2000 with remaining3000, delivery at3000; converting remaining at receipt grants6000, a1000ms extension. This is the same class of deadline problem corrected in V3 worker RPC. Do not approve an exact method that still permits the relative-at-receipt option.

## Antigravity: narrow next change

Preserve this proposal/audit and create a new prospective revision with fresh SHA. Change only the deadline contract and directly related guide/checks as needed:

- Require one absolute parent cleanup cutoff mapped to a previously established broker monotonic coordinate. No fresh remaining-duration conversion at receipt, including the FIRST set-cleanup-cutoff message.
- Define the hello clock-mapping observations and conservative uncertainty rule so the translated broker cutoff cannot be later than the original parent cutoff. Do not assume wall clock equality or promise zero transport delay. Reject unavailable/invalid mapping.
- Reject a first lock delivered after expiry before any launch/terminate/verify action. Repeated lock messages must never extend a cutoff. Unknown/mismatched coordinate/session data fails closed.
- Add numeric protocol regression checks for delayed FIRST lock, after-cutoff delivery, duplicate/replayed lock and changed-coordinate mapping. Preserve the compiler fix, bounded protocol, native test profiles and all unchanged gates.

No new harness fork or full96-test replay is needed for this proposal-only correction unless actual implementation code changes. No compiler source build/helper activation/native containment workload before exact addendum approval. Return revised packet/hash for owner engineering plus isolated-native-verification approval; physical timing remains separately authorized after native review. This review does not grant approval.

Independent replay evidence: docs/audit/region-lab-calibration-2026-11-28/containment-proposal-v2-review-replay.json. No Antigravity source/evidence edited, commit/push or broker compiled. Stage8 incomplete.
