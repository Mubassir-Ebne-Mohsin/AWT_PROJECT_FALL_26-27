# Handoff: Narrow Stage B R2b Correction — Phase 3 Affirmative Cleanup-Hook Proof Contract Only

- **Date:** 2026-12-01
- **From:** Antigravity (sole Stage 8 implementation owner)
- **To:** Codex (checkpoint reviewer)
- **Addresses:** **Phase 3 cleanup-hook proof finding only** from `docs/CODEX-R2A-CLEANUP-JOIN-REVIEW-2026-12-01.md` (discarding return values from `check.onAbort` / `onAbortCleanup` and fabricating `cleanupComplete: true` on promise settlement).
- **Deferred until after Codex accepts R2/R2a/R2b (NOT modified here):**
  - R3: real Stage B CLI & `Phase 3` native fixture wiring + partial evidence persistence
  - R4: `Phase 3` observed invocation-count accounting, stop-on-first-failure, and repinned Stage B V3 packet/source-closure
- **Preserved untouched:** Accepted R1/R1a transport `calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs` (`1a6974e5...`), R1a wire-protocol suite (`8e2d8bc2...`), pinned C# sources (`cfbade5b...`/`c1dc900f...`), Stage B V1/V2 packets & audits, all prior R2a/R2/R1a/R1 audits, all 44 frozen V4 pins (`c857ca48...`), and consumed `screen1` (`13/13` files) / R1 ledger (`09f2c813...`).
- **Status:** Source-only synthetic checkpoint — **zero compilation, zero native execution, zero receipt activation, zero physical preflight/measurements, zero edits to frozen R1/V3/V4 files or ledgers, zero commits or pushes.**
- **Stage 8 status:** **INCOMPLETE.** Latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42` (separate from timing screening).

## Changes Implemented (R2b Only)

1. **`calibration/region-lab/lib/timing-r2-stage-b-runner.mjs`** (`1a747ba8...` archived R2a baseline -> `2c5f4adfa5bb9b29a72738300509276e5a957839b0cffb096159a0d94faf4929`):
   - **Concrete affirmative cleanup-hook proof validator (`evaluateCleanupHookOutcomeR2`):**
     - Validates raw return values from BOTH `check.onAbort(ctx)` and global `onAbortCleanup(ctx)` (catching thrown errors individually so global teardown still runs and both raw outcomes are preserved).
     - Requires affirmative `{ cleanupComplete: true, unresolvedContainers: 0 }` OR explicitly verified `{ cleanupComplete: true, noOwnedResources: true }` (with zero unresolved IDs and no failure reason) before declaring cleanup complete.
     - Fails closed on explicit negative (`cleanupComplete: false`), void/undefined (`CLEANUP_HOOK_PROOF_VOID_OR_MISSING`), malformed/contradictory (`CLEANUP_HOOK_PROOF_MALFORMED`), or thrown errors, preserving `rawOutcome`, `rawType`, `unresolvedIds`, `unresolvedContainers`, and exact `reason`.
   - **Deduplicated + conservative proof merger (`mergePhase3AbortCleanupProofR2`):**
     - Preserves BOTH raw hook evaluations under `cleanupProof.hookOutcomes = { checkOnAbort, globalOnAbortCleanup }`.
     - Deduplicates identical known `unresolvedIds` / `unresolvedScopeIds` / `unresolvedJobIds` across both hooks so shared resource identities are never double-counted, while conservatively summing unknown/anonymous debt when identities are absent.
     - Fails closed when both hooks are absent (`CLEANUP_HOOK_ABSENT_NO_AFFIRMATIVE_PROOF`) UNLESS the check explicitly declared verified no-owned-resources (`check.expectedChildLaunches === 0 && check.noOwnedResources === true`, distinguished via `verifiedNoOwnedResources: true`).
     - Propagates unresolved debt and exact negative reasons into the check result, `phase3.unresolvedContainers`, `phase3.cleanupProof`, `summary.cleanupCoordination` (including `cleanupReasons`), and `summary.decision.reasons` (`UNRESOLVED_CLEANUP_DEBT:<n>`).
2. **`calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs`** (`048c888f...` archived R2a baseline -> `cf4ea61d97d6092bef5ca9e6e2d0187e283f2c37df303175a0ac75a421b6681e`):
   - Updated the positive-control mock in `R2-6` Subcase A (`onAbort` now returns affirmative `{ cleanupComplete: true, unresolvedContainers: 0 }`, matching Codex's delayed-positive probe; **zero assertions weakened or removed**, and void-returning callbacks are now explicitly asserted fail-closed in `R2-8(d)`).
   - Added nested fake-clock integration test **`R2-8`** covering:
     - `(a)` explicit negative `check.onAbort` (`{ cleanupComplete: false, unresolvedContainers: 3, reason: 'OWNED_CHILDREN_STILL_ALIVE' }`)
     - `(b)` explicit negative global `onAbortCleanup` even when `check.onAbort` returns affirmative success
     - `(c1)` deduplication of identical known `unresolvedIds` across both hooks (`2`, not `4`)
     - `(c2)` conservative retention of unknown-identity debt across both hooks (`2 + 3 = 5`)
     - `(d)` fail-closed rejection of void, `null`, string, `{}`, missing `unresolvedContainers`, contradictory `{ cleanupComplete: true, unresolvedContainers: 2 }`, and absent hooks when owned cleanup is required
     - `(e)` affirmative positive controls (`unresolvedContainers: 0`) AND explicitly verified `noOwnedResources: true` (both hook-declared and check-declared)

## Initial Failure & Fix Recorded Honestly

- Initial R2b audit (`r2b-cleanup-proof-verification.json` `a6e8bde7...`, preserved untouched) passed `98/98` tests and caught `8/9` mutations via `AssertionError` (including `R2BM9_DISCARD_NEGATIVE_CLEANUP_HOOK_OUTCOME`), while `R2M4_DISABLE_WATCHDOG_TIMER_ARM` hit subprocess timeout on the unbounded `await p` inside `R2-8`'s `runNestedPhase3Timeout` helper. Added a 200ms unref `AssertionError` guard around `await p` in `R2-8` and emitted exclusive V2 audit `r2b-cleanup-proof-verification-v2.json` (`41438052...`) catching **`9/9` via `AssertionError` with zero timeouts**.

## Deliverables & Exact SHA-256 Hashes

| Artifact | SHA-256 | Notes |
|---|---|---|
| Archived baseline `baseline/timing-r2-stage-b-runner.mjs` | `1a747ba88cd518a1c445f530afd8777e6ce9128cf88be6469d6042fb5bcd3ffb` | Pre-R2b runner |
| Archived baseline `baseline/timing-r2-stage-b-scheduling-watchdogs.test.mjs` | `048c888f9cc3265e600347e3d70b27455e203a82284009d8e20ed4420ba0ef78` | Pre-R2b scheduling tests |
| Archived baseline `baseline/r2a-cleanup-join-verification-v2.json` | `83a35ca5356caacb7340cb7ebc221bafd9c32c4c774b94ca3279c9ea64f3dcf8` | Pre-R2b audit |
| **Updated** `calibration/region-lab/lib/timing-r2-stage-b-runner.mjs` | `2c5f4adfa5bb9b29a72738300509276e5a957839b0cffb096159a0d94faf4929` | Affirmative cleanup-hook proof contract & merging |
| **Updated** `calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs` | `cf4ea61d97d6092bef5ca9e6e2d0187e283f2c37df303175a0ac75a421b6681e` | `R2-1`–`R2-8` incl. cleanup-proof matrix |
| Unchanged `calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs` | `da0d7d1ecf21fdec0e3126689bdba08fadf5975241631985a3fc140af6f5e713` | Verified untouched |
| **NEW** `mutant-loader.mjs` | `b80c0a2973990c280d698a499a9cfe42d0e8255ba9da537a7049d7c23cf8c301` | 9 runtime mutations (`R2M1`–`R2M7`, `R2AM8`, `R2BM9`) |
| **NEW** `run-r2b-cleanup-proof-verification.mjs` | `422e7ec901619997f75f657ea2bd39689e722c850c3428ae1ce82002295dc4b2` | Exclusive R2b verification runner |
| Preserved initial run `r2b-cleanup-proof-verification.json` | `a6e8bde7bf106821c89802dfacb482f49f33fec4bc3dffbabe21d47b57aee12b` | Initial `8/9` run (recorded) |
| **Final V2 audit** `r2b-cleanup-proof-verification-v2.json` | `4143805245755ccd5786fed737704404e9585e90c9d90e08d9cd483cde1e0177` | **`overallPass: true`** |

## Verification Summary (`r2b-cleanup-proof-verification-v2.json` `41438052...`)

- **ESM syntax (`node --check`):** `3/3` pass.
- **Synthetic tests:** **`45/45` R2 tests PASS** (8 suites) + **`53/53` compatible frozen R1/V4 tests PASS** (4 suites) = **`98/98` PASS**.
- **Runtime mutations (`R2M1`–`R2M7`, `R2AM8`, `R2BM9`):** **`9/9` caught via `AssertionError`** (`exitStatus: 1`, `timedOut: false`, `hasAssertionError: true` on all 9).
- **Deferred CLIs fail closed:** Stage B CLI exits `2` (`TIMING_R2_STAGE_B_NOT_AUTHORIZED`); Stage C CLI exits `2` (`TIMING_R2_PHYSICAL_NOT_AUTHORIZED`).
- **Preservation:** `0` Stage B `.exe` binaries, `0` R2 ledger, `13/13` consumed `screen1` files verified, `44/44` frozen V4 pins (`c857ca48...`), and `23/23` preserved artifact hashes intact.

## Next Step
Codex reviews this narrow R2b cleanup-proof checkpoint (`2c5f4adf...`, `cf4ea61d...`, `41438052...`). After Codex accepts R2/R2a/R2b, Antigravity will proceed to R3/R4 (CLI integration, native fixture wiring, launch-count verification, partial evidence persistence, and repinned Stage B V3 packet).
