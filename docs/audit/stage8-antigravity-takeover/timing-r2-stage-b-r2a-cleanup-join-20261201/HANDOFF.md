# Handoff: Narrow Stage B R2a Correction — Total-Watchdog Abort, Immutable Shared-Cutoff Cleanup Join & Finalization Only

- **Date:** 2026-12-01
- **From:** Antigravity (sole Stage 8 implementation owner)
- **To:** Codex (checkpoint reviewer)
- **Addresses:** **R2 cleanup-coordination finding only** from `docs/CODEX-R2-SCHEDULING-WATCHDOGS-REVIEW-2026-12-01.md` (total watchdog premature finalization before nested phase cleanup settles).
- **Deferred to subsequent checkpoint (NOT modified here):**
  - R3: real Stage B CLI & `Phase 3` native fixture wiring + partial evidence persistence
  - R4: `Phase 3` observed invocation-count accounting, stop-on-first-failure, and repinned Stage B V3 packet/source-closure
- **Preserved untouched:** Accepted R1/R1a transport `calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs` (`1a6974e5...`), R1a wire-protocol suite (`8e2d8bc2...`), pinned C# sources (`cfbade5b...`/`c1dc900f...`), Stage B V1/V2 packets & audits, prior R2/R1a/R1 audits, all 44 frozen V4 pins (`c857ca48...`), and consumed `screen1` (`13/13` files) / R1 ledger (`09f2c813...`).
- **Status:** Source-only synthetic checkpoint — **zero compilation, zero native execution, zero receipt activation, zero physical preflight/measurements, zero edits to frozen R1/V3/V4 files or ledgers, zero commits or pushes.**
- **Stage 8 status:** **INCOMPLETE.** Latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42` (separate from timing screening).

## Root Cause Fixed (R2a Only)

1. **`calibration/region-lab/lib/timing-r2-stage-b-runner.mjs`** (`7d67b3c3...` archived baseline -> `1a747ba88cd518a1c445f530afd8777e6ce9128cf88be6469d6042fb5bcd3ffb`):
   - **Separated expiry/abort from finalization (`runStageBValidationR2`):** Replaced immediate `Promise.race -> return null` with a two-stage coordinator:
     - **Stage 1:** awaits either normal phase settlement OR `totalWatchdog` expiry (180,000ms fail-closed boundary unchanged).
     - **Stage 2 (on total expiry while a phase is active):** locks ONE immutable write-once `sharedCleanupDeadlineAt = Math.min(triggeredAt + 5000, totalDeadlineAt + 5000)` (`185,000ms`), signals `abortSignal` (in addition to forwarding `totalDeadlineAt`), and **joins** the active phase teardown via a `DeadlineTimers` join watchdog armed at that exact `sharedCleanupDeadlineAt` **before** writing or returning the final summary.
   - **No cleanup budget renewal between layers (`runBoundedCleanupR2` + Phases 1/2/3):** `runBoundedCleanupR2` clamps `cleanupDeadlineAt = Math.min(startMs + budgetMs, sharedCleanupDeadlineAt)`. Phases 1, 2, and 3 accept optional `abortSignal` and `sharedCleanupDeadlineAt` AND fall back to `totalDeadlineAt + 5000` when `STAGE_B_TOTAL_WATCHDOG_EXCEEDED` fires (so even callers forwarding only `{ totalDeadlineAt }` share the exact `185,000ms` cutoff without restarting the 5,000ms timer).
   - **Preserved partial results & explicit cleanup proof / debt (never silent `null`):**
     - Phases 1, 2, and 3 attach structured `cleanupProof` (`{ cleanupComplete, timedOut, cleanupDeadlineAt, cleanupCompletedAt, unresolvedContainers, reason }`).
     - When a nested phase completes cleanup before `185,000ms`, the orchestrator preserves its partial result and affirmative `cleanupProof` (`cleanupCoordination.cleanupComplete === true`, `unresolvedContainers === 0`) while keeping `decision: FAILED_NO_GO / STAGE_B_TOTAL_WATCHDOG_EXCEEDED`.
     - When nested cleanup hits `185,000ms` OR an injected phase hangs forever (`new Promise(() => {})`), the orchestrator preserves the partial/detached phase with explicit unresolved debt (`unresolvedContainers >= 1`, `cleanupProof.cleanupComplete === false`, `phaseJoinTimedOut: true` / `detachedPhaseStillPending: true` for forever-pending phases, `UNRESOLVED_CLEANUP_DEBT:1` in `decision.reasons`) — never silent `null` — and closes all timers (`activeTimerCount === 0`) before writing/returning the summary.
2. **`calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs`** (`022f5ff2...` archived baseline -> `048c888f9cc3265e600347e3d70b27455e203a82284009d8e20ed4420ba0ef78`):
   - Preserved all `R2-1`–`R2-5` assertions untouched and added deterministic manual-stepped fake-clock integration tests:
     - **`R2-6`:** Nested actual `runStageBPhase3ControlledSuiteR2` inside actual `runStageBValidationR2` (mirroring Codex's probe forwarding only `totalDeadlineAt`):
       - Subcase A (delayed cleanup completes at `182,000ms`): proves `summaryReturned === false` and `summarySaved === false` at `180,000ms` while cleanup is pending; after release at `182,000ms`, proves `cleanupFinished === true`, `summaryReturned === true`, `summarySaved === true`, `activeTimerCount === 0`, non-null `phase3`, affirmative `cleanupProof` (`cleanupDeadlineAt === 185000`, `cleanupCompletedAt === 182000`), and `FAILED_NO_GO / STAGE_B_TOTAL_WATCHDOG_EXCEEDED`.
       - Subcase B (never-settling Phase 3 cleanup): proves orchestrator waits at `180,000ms` and `184,999ms`, finalizes cleanly at exact `185,000ms` with `activeTimerCount === 0`, non-null `phase3`, `unresolvedContainers === 1`, `cleanupProof.timedOut === true`, and `UNRESOLVED_CLEANUP_DEBT:1`.
     - **`R2-7`:** Nested actual `runStageBPhase1SequentialR2` inside actual `runStageBValidationR2` with delayed broker shutdown finishing at `181,500ms` (proving no premature summary, Phase 2 never starts, `phase1` preserved with affirmative cleanup proof, `activeTimerCount === 0`) AND forever-pending injected Phase 2 (`new Promise(() => {})` -> waits to `185,000ms`, Phase 3 never starts, non-null `phase2` with `phaseJoinTimedOut: true`, `detachedPhaseStillPending: true`, `unresolvedContainers: 1`, `activeTimerCount === 0`).

## Initial Failure & Fix Recorded Honestly

- Initial R2a run (`r2a-cleanup-join-verification.json` `dbd9cad9...`, preserved untouched) passed `8/8` mutations and `43/44` R2 tests, failing `R2-6` Subcase A on `summary.cleanupCoordination.cleanupComplete` (`false !== true`) because `allExecutedCleanupComplete` applied `!totalWatchdogExceeded` to already-completed prior mock phases (`phase1`, `phase2`) that lacked a `cleanupProof` field even though the timed-out `phase3` returned affirmative `cleanupProof.cleanupComplete === true`. Fixed by tracking `timedOutPhaseNumber` so affirmative `cleanupProof` is strictly required on the timed-out phase and any phase carrying `cleanupProof`, while prior normally-completed mock phases without `cleanupProof` require `unresolvedContainers === 0`. Re-verified cleanly in exclusive V2 audit `r2a-cleanup-join-verification-v2.json` (`83a35ca5...`).

## Deliverables & Exact SHA-256 Hashes

| Artifact | SHA-256 | Notes |
|---|---|---|
| Archived baseline `baseline/timing-r2-stage-b-runner.mjs` | `7d67b3c3cc6bdafcc08153ed31e26dc1484ee4c1893c3b56f1138e5996ebcc89` | Pre-R2a runner |
| Archived baseline `baseline/timing-r2-stage-b-scheduling-watchdogs.test.mjs` | `022f5ff29f26b4ec554ca33485f1e5609de5466f3fe05a23a7255fd6985ed777` | Pre-R2a scheduling tests |
| Archived baseline `baseline/r2-scheduling-watchdogs-verification-v2.json` | `3452d4405be66dba73e2bdf6e167787a0518b0dc44d7493a1db3cdb57e55e927` | Pre-R2a audit |
| **Updated** `calibration/region-lab/lib/timing-r2-stage-b-runner.mjs` | `1a747ba88cd518a1c445f530afd8777e6ce9128cf88be6469d6042fb5bcd3ffb` | Separated abort -> shared-cutoff join -> finalization |
| **Updated** `calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs` | `048c888f9cc3265e600347e3d70b27455e203a82284009d8e20ed4420ba0ef78` | `R2-1`–`R2-7` incl. nested cleanup-join tests |
| Unchanged `calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs` | `da0d7d1ecf21fdec0e3126689bdba08fadf5975241631985a3fc140af6f5e713` | Verified untouched |
| **NEW** `mutant-loader.mjs` | `e69a9dafa3f0c90b57493c2376198bb22656b66d2882d106e30ddcacbf19ff6d` | 8 R2+R2a runtime mutations (`R2M1`–`R2M7` + `R2AM8`) |
| **NEW** `run-r2a-cleanup-join-verification.mjs` | `81c4aed2d2f57700f2b5738aab18404ae5174766651f21bc68a0f8d155dcad3a` | Exclusive R2a verification runner |
| Preserved initial run `r2a-cleanup-join-verification.json` | `dbd9cad9f15e381282755ad83db5c3458f8e90526dd37dbb2d1ce372528d41bf` | Initial `43/44` run (recorded) |
| **Final V2 audit** `r2a-cleanup-join-verification-v2.json` | `83a35ca5356caacb7340cb7ebc221bafd9c32c4c774b94ca3279c9ea64f3dcf8` | **`overallPass: true`** |

## Verification Summary (`r2a-cleanup-join-verification-v2.json` `83a35ca5...`)

- **ESM syntax (`node --check`):** `3/3` pass.
- **Synthetic tests:** **`44/44` R2 tests PASS** (8 suites) + **`53/53` compatible frozen R1/V4 tests PASS** (4 suites) = **`97/97` PASS**.
- **Runtime mutations (`R2M1`–`R2M7` + `R2AM8`):** **`8/8` caught via `AssertionError`** (`exitStatus: 1`, `timedOut: false`, `hasAssertionError: true` on every mutant; `R2AM8_PREMATURE_FINALIZATION_WITHOUT_CLEANUP_JOIN` fails 2 nested cleanup-join tests with `AssertionError`).
- **Deferred CLIs fail closed:** Stage B CLI exits `2` (`TIMING_R2_STAGE_B_NOT_AUTHORIZED`); Stage C CLI exits `2` (`TIMING_R2_PHYSICAL_NOT_AUTHORIZED`).
- **Preservation:** `0` Stage B `.exe` binaries, `0` R2 ledger, `13/13` consumed `screen1` files verified, `44/44` frozen V4 pins (`c857ca48...`), and `21/21` preserved artifact hashes (including accepted R1a transport `1a6974e5...` and wire suite `8e2d8bc2...` untouched) verified byte-identical.

## Remaining Limitations & Next Step
- Synthetic fake-clock integration coverage verifies orchestration, scheduling, watchdog, and cleanup-join semantics only; no native compilation or execution has occurred.
- R3 (real Stage B CLI & Phase 3 native fixture wiring + partial evidence persistence) and R4 (Phase 3 observed invocation-count accounting, stop-on-first-failure, and repinned Stage B V3 packet) remain deferred until Codex accepts this narrow R2a checkpoint.
