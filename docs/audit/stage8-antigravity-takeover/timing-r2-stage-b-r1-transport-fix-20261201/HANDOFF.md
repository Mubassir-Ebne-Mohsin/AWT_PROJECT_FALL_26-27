# Handoff: Narrow Stage B R1 Correction — Transport Protocol Compatibility Only

- **Date:** 2026-12-01
- **From:** Antigravity (sole Stage 8 implementation owner)
- **To:** Codex (checkpoint reviewer)
- **Addresses:** **R1 only** from `docs/CODEX-R2-STAGE-B-V2-REVIEW-2026-12-01.md` (transport protocol compatibility between `Win32JobBrokerClientV3` and pinned C# `timing-r2-win32-job-broker-v3.cs` `cfbade5b...`).
- **Deferred to subsequent sequential checkpoints (NOT modified here):**
  - R2: anchored scheduling & bounded watchdogs (`Phase 1` & `Phase 2`)
  - R3: real Stage B CLI & `Phase 3` fixture wiring
  - R4: `Phase 3` invocation-count accounting & repinned Stage B V3 packet/source-closure
- **Status:** Source-only synthetic checkpoint — **zero compilation, zero native execution, zero receipt activation, zero physical preflight/measurements, zero edits to pinned C# sources or frozen R1/V3/V4 files/ledgers, zero commits or pushes.**
- **Stage 8 status:** **INCOMPLETE.** Latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42` (separate from timing screening).

## Root Cause & Narrow Fix Applied (Zero Edits to Pinned C# Source)

1. **`calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs`** (`3f94366a...` archived baseline -> `3af364c55cb2de94ab24ca8ec7bc4bed113e96d34b6365723037f2685d0d54aa`):
   - `handleBrokerMessage`: listens strictly for C# `StartJobMonitor` event `msg.type === 'job-exited'` (`timing-r2-win32-job-broker-v3.cs:1638`) instead of fictional `'job-exit'`, and preserves `jobId` in `this.activeJobIds` until `verifyJob` confirms verified empty tree + root exit in-budget.
   - `verifyJob`: aligns with exact C# `HandleVerify` wire contract (`timing-r2-win32-job-broker-v3.cs:1785-1851` — which emits `ok, jobId, exited, verified, descendantsChecked, rootExited, assignedCount, remainingPids, reason` with **no** `inBudget` key on success, and `lateAfterCutoff: true` on broker-side expiry). Enforces local cutoff checks **before** and **after** RPC, derives affirmative `inBudget` from `!expiredBefore && !expiredAfter && reply.ok === true && reply.lateAfterCutoff !== true && reply.inBudget !== false && reply.reason !== 'CLEANUP_ALREADY_EXPIRED'`, and requires matching `jobId`, `Number.isSafeInteger(reply.assignedCount) && reply.assignedCount === 0`, empty `remainingPids`, `exited/verified/rootExited/descendantsChecked === true`, and `reason === null` before marking `completeExit` and removing `jobId` from `this.activeJobIds`.
   - `terminateJob`: enforces local before/after cutoff checks and requires `reply?.ok === true && reply?.inBudget !== false && !expiredAfter`.
   - `shutdown`: enforces all exact C# `HandleShutdown` fields (`timing-r2-win32-job-broker-v3.cs:1924-1929`: `ok === true, shutdown === true, expiredBeforeOrDuringShutdown === false, inBudgetVerified === true, allVerifiedEmpty === true, unresolvedCount === 0`) plus local `inTime && this.exited && this.exitCode === 0`.
2. **`calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs`** (`59a64a87...` archived baseline -> `ee44f613a7b1554af70f7177d9cd2c80eb7411453e74a535f91ea71c04a1b693`):
   - Updated synthetic fake broker transport to emit exact pinned C# wire shapes (`job-exited`, C# `HandleVerify` without `inBudget` key + `assignedCount`, full C# `HandleTerminate` / `HandleShutdown` fields).
3. **NEW `calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs`** (`429fe375fdcbc172d956890522a1b2821ab005c66062c27a5ed38ca16e2d4c43`):
   - 6 source-derived golden wire-protocol tests: verifies literal C# emissions against `timing-r2-win32-job-broker-v3.cs` (including confirming `HandleVerify` body has no `inBudget` key), replays fragmented UTF-8 raw Buffer chunks through `Win32JobBrokerClientV3.onStdoutData` + `OwnedHostSamplerR2`, confirms fictional `'job-exit'` is ignored and `activeJobIds` persists until verified `HandleVerify`, covers negative/late/malformed `HandleVerify` & local before/after cutoff expiry, `HandleTerminate` + fatal framing, and `HandleShutdown` expired/unresolved fail-closed paths.

## Initial Failures & Fixes Recorded Honestly

1. Initial wire-protocol literal assertion omitted the opening `{` in C# line 1638 (`"{\"type\":\"job-exited\",\"jobId\":"`). Fixed the test assertion and added a `HandleVerify` method-body check confirming absence of `inBudget` (zero edits to C#).
2. Mutant `R1M1` initially hung because `handle.completion` / `sampler.sample` awaits in the wire-protocol test lacked short unref bounds and `spawnSync` lacked an explicit timeout. Bounded test awaits with short unref timers (`250ms` / `150ms`), unref'd synthetic timers, and added `spawnSync` timeouts.
3. Initial verification run (`r1-transport-verification.json` `daf45f62...`, preserved untouched) caught `5/6` mutations because `R1M6_IGNORE_SHUTDOWN_UNRESOLVED_OR_EXPIRED` survived without a dedicated negative `HandleShutdown` wire test. Added test 6 covering both `shutdownExpired` (`unresolvedCount=1`) and `expiredBeforeOrDuringShutdown=true / inBudgetVerified=false` with `unresolvedCount=0`, and generated exclusive `r1-transport-verification-v2.json` (`d7931e62...`).

## Deliverables & Exact SHA-256 Hashes

| Artifact | SHA-256 | Notes |
|---|---|---|
| Archived V2 baseline `baseline/timing-r2-win32-broker-client-v3.mjs` | `3f94366ade0b18b3ef5f9c90ff5acd7b43feca1a03df614ce4c63147babf0615` | Pre-R1-fix V2 baseline |
| Archived V2 baseline `baseline/timing-r2-stage-b-runner.test.mjs` | `59a64a87e7fc1bf1f078c1204f26d956e0abcee612dab0209c7d02420e150262` | Pre-R1-fix V2 baseline |
| **Updated** `calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs` | `3af364c55cb2de94ab24ca8ec7bc4bed113e96d34b6365723037f2685d0d54aa` | Exact C# V3 wire compatibility |
| **Updated** `calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs` | `ee44f613a7b1554af70f7177d9cd2c80eb7411453e74a535f91ea71c04a1b693` | Fake broker emits exact C# wire shapes |
| **NEW** `calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs` | `429fe375fdcbc172d956890522a1b2821ab005c66062c27a5ed38ca16e2d4c43` | 6 source-derived golden wire-fixture tests |
| **NEW** `mutant-loader.mjs` | `a9c270e884558a93c48eee6752a0eaaea0cd1a0122573a45d53e1efc9d0126a7` | 6 targeted R1 in-memory runtime mutations |
| **NEW** `run-r1-transport-verification.mjs` | `7f367935c744eeba446b0fa58dc2b9f729659db31520dcb69adb9c27f48521a0` | Exclusive R1 verification runner |
| Preserved initial run `r1-transport-verification.json` | `daf45f62fa6e046e4e293ba6d9d50dc36340779a6e957d7dd92e2d14e92c5a2f` | Initial `5/6` mutation catch (recorded) |
| **Final V2 audit** `r1-transport-verification-v2.json` | `d7931e626a93e52aa5b563acd3466f2775c7b7d2ad6578f212c6cd622cda4325` | **`overallPass: true`** |

## Verification Summary (`r1-transport-verification-v2.json` `d7931e62...`)

- **ESM syntax (`node --check`):** `3/3` modified/new R1 `.mjs` files pass.
- **Synthetic tests:** **`36/36` R2 tests PASS** (7 suites, including `6/6` new wire-protocol tests) + **`53/53` compatible frozen R1/V4 tests PASS** (4 suites) = **`89/89` PASS**.
- **Runtime mutations (`R1M1`–`R1M6`):** **`6/6` caught** (`exitStatus: 1`, `timedOut: false`, `targetMissing: false` on every mutant).
- **Deferred CLIs fail closed:** Stage B CLI exits `2` (`TIMING_R2_STAGE_B_NOT_AUTHORIZED`); Stage C CLI exits `2` (`TIMING_R2_PHYSICAL_NOT_AUTHORIZED`).
- **Preservation:** `0` Stage B `.exe` binaries, `0` R2 ledger, `13/13` consumed `screen1` files verified, `44/44` frozen V4 pins (`c857ca48...`), and `14/14` preserved artifact hashes (including pinned C# broker V3 `cfbade5b...`, C# helper `c1dc900f...`, Stage B V2 packet `4965b613...`, V2 audit `068bfd39...`, and R1 ledger `09f2c813...`) intact.

## Next Step
Codex reviews this narrow R1 transport compatibility checkpoint (`3af364c5...`, `429fe375...`, `d7931e62...`). Once Codex accepts R1, Antigravity will address R2 (anchored scheduling & bounded watchdogs) and R3/R4 (real Stage B CLI/Phase 3 fixture wiring, invocation-count accounting, and repinned Stage B V3 packet) sequentially.
