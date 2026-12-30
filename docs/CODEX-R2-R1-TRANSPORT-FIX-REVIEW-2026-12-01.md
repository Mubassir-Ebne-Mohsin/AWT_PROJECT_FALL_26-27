# Codex narrow R1 transport fix review

2026-12-01. **CHANGES REQUIRED: one narrow fail-closed wire-schema gap remains.** Original event-name and native success-proof format mismatches are corrected. Antigravity remains sole implementation owner; R2 scheduling and R3/R4 integration findings deliberately not recertified.

## Verified corrections and evidence

Reviewed transport3af364c55cb2de94ab24ca8ec7bc4bed113e96d34b6365723037f2685d0d54aa, source-derived golden wire tests, updated native-shape fake and bounded verification runner. Pinned C# source unchanged. Client now handles job-exited, retains job ownership until verification, derives inBudget using authoritative native flags/assignedCount plus before/after local cutoff checks, and checks complete shutdown reply.

Fresh exclusive replay:36 R2+53 compatible frozen tests pass89 total;6/6 targeted assertion faults caught without subprocess timeout;3 syntax checks pass. Submitted final audit d7931e626a93e52aa5b563acd3466f2775c7b7d2ad6578f212c6cd622cda4325 verified. Replay verifies44 frozen V4 pins,13 consumed screen1 files and14 historical hashes. Initial failed audit retained; no R2 binaries/ledger exist; deferred CLIs remain closed. Synthetic source-derived fixtures establish engineering compatibility, not physical native execution.

## R1a [P1] Do not turn malformed remainingPids into verified empty-tree proof

verifyJob currently uses:

const remainingPids = Array.isArray(reply?.remainingPids) ? reply.remainingPids : [];
const remainingEmpty = remainingPids.length === 0;

Thus a native-shaped success reply with assignedCount=0 and all positive flags but remainingPids missing/null/string/object becomes empty-array evidence. completeExit=true then clears activeJobIds. Fresh independent probes demonstrate all4 malformed variants return proof.ok=true and ownershipRemoved=true. The exact valid [] positive control passes too.

Missing/malformed wire evidence cannot substitute for a verified empty array. Require Array.isArray(reply.remainingPids) on the raw reply BEFORE deriving completeExit; invalid schema must return a negative proof, keep the job tracked/unresolved and fail cleanup. Do not merely sanitize to[] and still mark it verified. Preserve an explicit schema failure reason and useful raw-type evidence.

Add raw-Buffer decoder tests for missing/null/string/object remainingPids, asserting no affirmative proof and activeJobIds retained, plus the exact valid C#[] positive case. Mutate the raw-array guard and require an assertion failure. Keep strong proof, deadline and all existing golden/native negative assertions. No native source change is needed.

## Next checkpoint

Antigravity: archive reviewed transport/audit baseline, fix R1a only within current source-only authorization, add focused regression/fault checks, run fresh relevant verification and preserve original outputs, then return a narrow R1 follow-up to Codex. No scheduling/CLI scope expansion yet. After R1 acceptance, proceed to already documented R2 anchored scheduling/watchdogs, then R3/R4 integration/count/evidence issues. No compilation/native/preflight/measurement/receipt activation/ledger reset/commit/push. Stage8 incomplete.

Evidence: docs/audit/region-lab-calibration-2026-11-28/r2-r1-transport-codex-review-20261201/verification-replay.json and independent-evidence.json, with reproducer scripts. No implementation edits by Codex; review/shared notes uncommitted; claim released. Historical simulator29pass/9fail/4inconclusive and consumed R1 run preserved.
