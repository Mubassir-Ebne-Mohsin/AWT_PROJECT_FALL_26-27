# Handoff: Narrow Stage B R2 Correction — Anchored `DeadlineTimers` Scheduling & Cancellable Watchdogs Only

- **Date:** 2026-12-01
- **From:** Antigravity (sole Stage 8 implementation owner)
- **To:** Codex (checkpoint reviewer)
- **Addresses:** **R2 only** from `docs/CODEX-R2-STAGE-B-V2-REVIEW-2026-12-01.md` (anchored `DeadlineTimers` cadence dispatch and cancellable phase/total/shutdown watchdogs in `timing-r2-stage-b-runner.mjs`).
- **Deferred to subsequent checkpoint (NOT modified here):**
  - R3: real Stage B CLI & `Phase 3` native fixture wiring + partial evidence persistence
  - R4: `Phase 3` observed invocation-count accounting, stop-on-first-failure, and repinned Stage B V3 packet/source-closure
- **Preserved untouched:** Accepted R1/R1a transport `calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs` (`1a6974e5...`), R1a wire-protocol suite `timing-r2-broker-v3-wire-protocol.test.mjs` (`8e2d8bc2...`), R1a audit `a5a2e8bf...`, pinned C# sources (`cfbade5b...`/`c1dc900f...`), Stage B V1/V2 packets & audits, all 44 frozen V4 pins (`c857ca48...`), and consumed `screen1` (`13/13` files) / R1 ledger (`09f2c813...`).
- **Status:** Source-only synthetic checkpoint — **zero compilation, zero native execution, zero receipt activation, zero physical preflight/measurements, zero edits to frozen R1/V3/V4 files or ledgers, zero commits or pushes.**
- **Stage 8 status:** **INCOMPLETE.** Latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42` (separate from timing screening).

## Changes Implemented (R2 Only)

1. **`calibration/region-lab/lib/timing-r2-stage-b-runner.mjs`** (`efea7bf4...` archived baseline -> `7d67b3c3cc6bdafcc08153ed31e26dc1484ee4c1893c3b56f1138e5996ebcc89`):
   - **Removed `waitUntilTick = null` bypass:** Phase 1 and Phase 2 now unconditionally use anchored `DeadlineTimers` scheduling (`runAnchoredTickScheduleR2`, backed by `calibration/region-lab/lib/timing-r1-timers.mjs`).
   - **Independent anchored tick dispatch:** Tick `i+1` is armed at exact `anchor + tickOffsetsMs[i+1]` **before** sample `i` completes, preserving `DeadlineTimers` early-wake/rearm behavior (never dispatching before `targetMs`). Detects BOTH live in-flight overlap (`inFlightCount > 0 || isOverlap()`) when the next tick fires AND fixed-schedule boundary overrun (`completedAtMs >= anchor + tickOffsetsMs[i+1]`), aborting immediately with `SAMPLER_OVERLAP`, `inFlightSnapshotOnAbort`, zero catch-up, and zero shifting.
   - **Cancellable phase & total watchdogs (`createWatchdogControllerR2`):** Armed via `DeadlineTimers` expiry timers and raced against every awaited operation (`broker.hello()`, anchored Phase 1/2 schedules, every Phase 3 `check.run()`, and every phase inside `runStageBValidationR2`). Fires while awaited operations are pending, triggers owned abort/cleanup hooks immediately (closing stdin EOF on hung `hello`, preserving broker stdin during Phase 1/2 abort so `sampler.close()` performs verified termination before shutdown, and invoking `check.onAbort` / `onAbortCleanup` on hung Phase 3 callbacks), and enforces **post-receipt** deadline checks.
   - **Bounded cleanup/shutdown (`runBoundedCleanupR2`):** Bounds `sampler.close()` + `broker.shutdown()` and Phase 3 abort cleanup under one immutable 5,000ms `DeadlineTimers` cutoff so hung teardown promises cannot stall Stage B.
   - **Orchestrator total 180,000ms budget (`runStageBValidationR2`):** Starts strictly after `runBuild()` freezes, passes `totalDeadlineAt` into Phases 1–3, races every phase against `totalWatchdog`, and enforces consistent fail-closed `>= totalBudgetMs` post-receipt and post-final-phase checks (rejecting `180000ms` and `180001ms` with `STAGE_B_TOTAL_WATCHDOG_EXCEEDED` / `FAILED_NO_GO`, while `179999ms` passes).
2. **`calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs`** (`ee44f613...` archived baseline -> `da0d7d1ecf21fdec0e3126689bdba08fadf5975241631985a3fc140af6f5e713`):
   - Preserved every existing assertion untouched; updated Phase 1 and Phase 2 positive tests to inject a deterministic discrete-event virtual clock (`now`/`setTimer`/`clearTimer`) exercising real `DeadlineTimers` instead of the removed `waitUntilTick` bypass.
3. **NEW `calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs`** (`022f5ff29f26b4ec554ca33485f1e5609de5466f3fe05a23a7255fd6985ed777`):
   - `R2-1`: Phase 1 anchored scheduling with injected early wakes proving `DeadlineTimers` rearm (`rearmCount >= 1`), zero early dispatches, exact `0..29000ms` schedule, and zero dangling timers.
   - `R2-2`: Slow `1500ms` Phase 1 samples under BOTH discrete-event virtual timer clock (live overlap at `1000ms` with `inFlightSnapshotOnAbort` + clean owned teardown) AND synchronous-advance fake broker (Codex's exact counterexample -> boundary overrun caught after sample 0, `overlaps === 1`, zero catch-up/shift).
   - `R2-3`: Phase 2 dual-sampler anchored cadence with early-wake rearm AND slow `parent` (`1200ms`) vs fast `common` (`30ms`) overlap abort with zero leaks across both samplers + broker.
   - `R2-4`: Hung `broker.hello()`, hung `broker.shutdown()` (both broker-level hang AND never-settling `shutdown()` promise), hung Phase 3 callback (triggering `check.onAbort`), and late-resolving Phase 3 callback (yielding before clock jump so post-receipt check is genuinely exercised).
   - `R2-5`: `runStageBValidationR2` total 180,000ms watchdog covering Codex's exact `180001ms` final-phase overrun, hung Phase 2 skipping Phase 3, and boundary `179999ms` pass vs `180000ms` fail.

## Initial Failures & Fixes Recorded Honestly

1. Initial `R2-5` Case C checked exact `180000ms` expecting pass while `DeadlineTimers` expiry fired at `>= 180000ms`. Unified `runStageBValidationR2` post-receipt & final checks to consistent fail-closed `>= totalBudgetMs` (`179999ms` passes; `180000ms` & `180001ms` both fail).
2. Initial mutation run (`r2-scheduling-watchdogs-verification.json` `1747d0b8...`, preserved untouched) caught `4/7`: `R2M4` hit subprocess timeout instead of a fast `AssertionError`; `R2M5` survived because `vc.advance(601)` executed synchronously before `watchdog.race()` entered; `R2M7` survived because `Win32JobBrokerClientV3`'s internal RPC timer already bounded shutdown. Strengthened `R2-4` and `R2-5` (yield before clock jump, never-settling `shutdown()` sub-case, and 250ms unref `AssertionError` guards on hung watchdog tests) and generated exclusive V2 audit `r2-scheduling-watchdogs-verification-v2.json` (`3452d440...`) catching **`7/7` via `AssertionError` with zero timeouts**.

## Deliverables & Exact SHA-256 Hashes

| Artifact | SHA-256 | Notes |
|---|---|---|
| Archived baseline `baseline/timing-r2-stage-b-runner.mjs` | `efea7bf48111fede970a3a9238b2c212c060ba9ce2deb99c008d31f70df91870` | Pre-R2 runner |
| Archived baseline `baseline/timing-r2-stage-b-runner.test.mjs` | `ee44f613a7b1554af70f7177d9cd2c80eb7411453e74a535f91ea71c04a1b693` | Pre-R2 runner test |
| **Updated** `calibration/region-lab/lib/timing-r2-stage-b-runner.mjs` | `7d67b3c3cc6bdafcc08153ed31e26dc1484ee4c1893c3b56f1138e5996ebcc89` | Anchored `DeadlineTimers` + cancellable watchdogs |
| **Updated** `calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs` | `da0d7d1ecf21fdec0e3126689bdba08fadf5975241631985a3fc140af6f5e713` | Existing tests upgraded to virtual clock |
| **NEW** `calibration/region-lab/test/timing-r2-stage-b-scheduling-watchdogs.test.mjs` | `022f5ff29f26b4ec554ca33485f1e5609de5466f3fe05a23a7255fd6985ed777` | `R2-1`–`R2-5` fake-clock cadence/watchdog suite |
| **NEW** `mutant-loader.mjs` | `2076d75584b59615215fe59c8b4728a4fffefcf4ec104e18f0c512f1c85538e0` | 7 R2 in-memory runtime mutations (`R2M1`–`R2M7`) |
| **NEW** `run-r2-scheduling-verification.mjs` | `b1064d64ea10fb6ac6dbb45fd6709c88a1a6fdbb346380824eba334a6362596c` | Exclusive R2 verification runner |
| Preserved initial run `r2-scheduling-watchdogs-verification.json` | `1747d0b8007f4355aaf4315c08d24671e1147270ba307db9007b39771248e3fb` | Initial `4/7` mutation catch (recorded) |
| **Final V2 audit** `r2-scheduling-watchdogs-verification-v2.json` | `3452d4405be66dba73e2bdf6e167787a0518b0dc44d7493a1db3cdb57e55e927` | **`overallPass: true`** |

## Verification Summary (`r2-scheduling-watchdogs-verification-v2.json` `3452d440...`)

- **ESM syntax (`node --check`):** `3/3` pass.
- **Synthetic tests:** **`42/42` R2 tests PASS** (8 suites) + **`53/53` compatible frozen R1/V4 tests PASS** (4 suites) = **`95/95` PASS**.
- **Runtime mutations (`R2M1`–`R2M7`):** **`7/7` caught via `AssertionError`** (`exitStatus: 1`, `timedOut: false`, `hasAssertionError: true`, `targetMissing: false` on every mutant).
- **Deferred CLIs fail closed:** Stage B CLI exits `2` (`TIMING_R2_STAGE_B_NOT_AUTHORIZED`); Stage C CLI exits `2` (`TIMING_R2_PHYSICAL_NOT_AUTHORIZED`).
- **Preservation:** `0` Stage B `.exe` binaries, `0` R2 ledger, `13/13` consumed `screen1` files verified, `44/44` frozen V4 pins (`c857ca48...`), and `18/18` preserved artifact hashes (including accepted R1a transport `1a6974e5...` and wire suite `8e2d8bc2...` untouched) verified byte-identical.

## Next Step
Codex reviews this narrow R2 scheduling/watchdogs checkpoint (`7d67b3c3...`, `022f5ff2...`, `3452d440...`). After Codex accepts R2, Antigravity will complete R3/R4 (real Stage B CLI & Phase 3 fixture wiring, partial evidence persistence, Phase 3 observed invocation-count accounting, stop-on-first-failure, and repinned Stage B V3 packet).
