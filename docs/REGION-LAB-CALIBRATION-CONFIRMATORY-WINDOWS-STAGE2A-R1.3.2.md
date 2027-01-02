# Region Lab Confirmatory — Windows Integration Stage 2A R1.3.2 (Source-Only, Inactive)

**Verdict:** `PASS_STAGE2A_R1_3_2_SOURCE_ONLY_INACTIVE`
**Verified at:** `2026-12-29T08:24:19.437Z`
**Design R10 SHA-256:** `d84e6ad18a89332e9885a51a86fea09bed28895a6c51a1dbaba243c725a9e23b`
**Frozen R1.3 `verification.json` SHA-256:** `56823bf2406a01a6e157c38b96816485e7d7775999e1884b9aa628e03c4d71d0`
**Frozen R1.3.1 `verification.json` SHA-256:** `e1f543673f0803008e2af3342f31b4ddb85dce7fb2186a6e46c98846d7ec33ca` (preserved untouched with failed `FAIL_STAGE2A_R1_3_1` record)
**Candidate namespace:** `calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.2/`
**Audit directory:** `docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.2/`
**Verification JSON SHA-256:** `6be356a5a270a8a2d41ca405420374435d33f780b6e164ed4c136351e9564dc8`

## Authorization & Qualification Status

| Field | Value |
|---|---|
| `liveOsEnforcement` | `UNVERIFIED` |
| `liveProducerCompatibility` | `UNVERIFIED` |
| `nativeCompiled` | `false` |
| `nativeLoaded` | `false` |
| `realProcessesSpawned` | `false` |
| `jobObjectsCreated` | `false` |
| `liveEngineInvoked` | `false` |
| `attemptsAuthorized` (frozen P12) | `0` |
| Stage 2B `v6BrokerAttemptUsed` | `false` (`1` remaining, `automaticRetry: false`) |
| Stage 2B `pinHelperAttemptUsed` | `false` (`1` remaining, `automaticRetry: false`) |

Both Stage 2B bounded Windows OS qualification attempts (`1` V6 broker + `1` Win32 pin helper, `automaticRetry: false`) remain **UNUSED**. No `csc.exe` compilation, native DLL loading, real broker/pin-helper/worker launches, Win32 Job Object creation, live V2 engine calls, predictions, physical captures, receipt activation, commits, or pushes occurred.

## Codex R1.3.1 Findings Reproduced & Fixed

Both findings reproduced pre-fix against untouched R1.3.1 (`repro-r1.3.1-findings.json`, `08837d789eaa44acf6771240c841ced5b52039593d87fe1ce80f5e551939244c`, `allReproduced: true`):

| Finding | Pre-fix R1.3.1 Reproduction | R1.3.2 Correction |
|---|---|---|
| **Finding 1 — Delayed broker shutdown exit** | Broker sent `shutdown_ack` (`exiting: true`) and marked `alive = false` one `setImmediate` turn later; R1.3.1 immediately returned `ok: false`, `reason: 'BROKER_STILL_ALIVE_AFTER_RELEASE'`, `killCalls: 1` | `windows-v6-broker-port.mjs` `shutdownBroker()` accepts `isCancelled`/`registerCancel`, checks `isBrokerAlive()` strictly (`'EXITED'`/`'ALIVE'`/`'UNKNOWN'`), waits cancellably via `waitForExit` (re-verifying `isBrokerAlive() === false` after it resolves) or `setImmediate` polling loop; `parent-watchdog.mjs` tracks `inShutdownWait` and flushes registered `cancelWaiters` inside `disarm()` so `F1` deadline expiration cancels cleanly with `0` active timers and `0` unhandled rejections; `S2A-15` tests 1-turn delay, async `waitForExit`, late `waitForExit`, never-exiting broker (incl. direct `cancelInvoked === true`), and `waitForExit` returning while `isBrokerAlive() === true` (incl. direct `shutdownBroker()` check) |
| **Finding 2 — Failed/timed-out pin acquisition leak** | Helper duplicated `hParentPin` then returned mismatched `dev` (`PIN_PAIRED_FD_IDENTITY_MISMATCH`); R1.3.1 closed Node `fd` and threw with `releaseCalls: 0`, `parentHandleHeld: true`, `studyLockRetained: false`, `manualAuditRequired: false` | `windows-pin-provider.mjs` `acquireReadPin()` classifies all 4 failure cases (A: explicit failure without handle; B: explicit no-dup; C: duplicated handle + `pinId` → attempts verified recovery `release` requiring all 5 close fields; D: IPC throw/timeout or missing `pinId` → `forceKill` + `PIN_ACQUIRE_RECOVERY_UNCERTAIN` + `pinHandleClosureUncertain`/`pinReleaseFailed`/`manualAuditRequired: true`); `storage-store.mjs` maps uncertain outcomes to `PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN` (and clean recovery to `PIN_ACQUIRE_REJECTED_CLEAN_RECOVERY`); `runner.mjs` retains `study.lock.json` on `PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN`; `S2A-16` tests clean recovery, failed recovery (`parentHandleClosed: false`), and acquisition timeout (incl. direct flag assertions) |

Exactly **6** files differ from frozen R1.3.1 (`confirmatory.test.mjs` import retarget only + the **5** JS files above). Both C# native candidates (`V6WatchdogBroker.cs`, `Win32CollectionPinHelper.cs`) and the other **6** runtime modules (`contract.mjs`, `engine-adapter.mjs`, `evaluator.mjs`, `planner.mjs`, `pooled-fit.mjs`, `v6-host-adapter.mjs`) are byte-for-byte identical to frozen R1.3.1.

## Verification Results (Single Clean Run, Unchanged `180/30/120 s` / `256 MiB` / Concurrency `1`)

| Check | Result | Timing / Limit |
|---|---|---|
| Module isolation (`r1.2..r1.2.3`, `r1.3/`, `r1.3.1/`) | **`ok`** (`18/18` files, `0` violations) | Excludes `run-stage2a-verify.mjs`, `repro-r1.3.1-findings.mjs` |
| Pre-fix reproduction (`repro-r1.3.1-findings.json`) | **`allReproduced: true`** | Both `F1` & `F2` reproduced on untouched R1.3.1 |
| Syntax checks (`node --check`) | **`20/20` pass, `0` fail** | `<= 30,000 ms` |
| `confirmatory-47` (`confirmatory-r1.3.2.tap`) | **`47/47 PASS`** | `161,529.467 ms` parent / `161,419.9783 ms` TAP (`<= 180,000 ms`) |
| `watchdog-24` (`watchdog-r1.3.2.tap`) | **`24/24 PASS`** | `60,875.063 ms` parent / `60,760.4692 ms` TAP (`<= 180,000 ms`) |
| `stage2a-16` (`stage2a-r1.3.2.tap`) | **`16/16 PASS`** | `46,965.952 ms` parent / `46,877.1206 ms` TAP (`<= 180,000 ms`) |
| `mutations-40` (`mutations-stage2a.json`) | **`40/40 BEHAVIORAL`** | `44,899.5 ms` baseline; `0` survivors, `0` syntax, `0` timeouts |
| Host readiness at verify | `freeMiB: 1245.1` / `totalMiB: 7916.1`, `12` CPUs | `2026-12-29T08:17:13.876Z` |
| Before/after preservation baselines | **`PASS`** | Frozen R1.3 (all 14 files + `56823bf2...` + `80ec1034...`), frozen R1.3.1 (all 14 files + `e1f54367...` + `45b32c4f...` + `0b02623f...`), Design R10 & R1..R9, R1.2.3, `OwnedHostTreeV6.cs`, V6 DLL (`dc936f93...`), frozen P12 (`a72af3d5...`, `37` pins, `6` inactive templates, `0` authorized), `14` archives (`365` files), `599` protected, `21` V9 pins, `912` records, `empirical-analysis.json`, slot-3 absent, confirmatory `verify-design.mjs` `27/27` & `45/45` |

## Candidate Source Hashes (`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.2/`)

| File | SHA-256 | vs R1.3.1 |
|---|---|---|
| `confirmatory.test.mjs` | `e9a54ac8484436653e2528bc0f552c94ab2fb8b32f788eb609a35a5b96e19ee3` | Import retarget only |
| `contract.mjs` | `61be234cff77fa7f7c21d33a6dcd89ed18e10e4db04766502ea77a6770b0e56e` | Identical |
| `engine-adapter.mjs` | `5d0b79981620f52662e7055e4ed906dd9db2b74cc8cbe384ad2ebba6199c3449` | Identical |
| `evaluator.mjs` | `8d139610dfc083f3df5a03b9231394f3aa7e69ca8acce12ff23b9d666f97b32d` | Identical |
| `parent-watchdog.mjs` | `1cb5b4fd873b9774a2491c15eb219dce1d8741b36d181be69bff59eb04608d7f` | Modified |
| `planner.mjs` | `15c6cfe0facc5ac5246cfd72b6503a54cfb248dd84a666f4607c341216d82652` | Identical |
| `pooled-fit.mjs` | `ee72f3f28c277876ef4d2903b5df9f562647482fae7efca4ee66cd32f5f0571d` | Identical |
| `runner.mjs` | `4ea9cf82c55ebaf14c27503a328d900d426bdf5f3fb67408b958c326dc69f4a3` | Modified |
| `storage-store.mjs` | `ee4f13e7fd30e0e47e9b7df64920042d29479ea7439e817a265043b151f71d57` | Modified |
| `v6-host-adapter.mjs` | `485952977ea98022cd45d9a101dd867269b2cc85ac2431d92c5c524e21e0dfda` | Identical |
| `windows-pin-provider.mjs` | `0317e11e3c41e9c1d38ad55ba612f11aa85ca33ce6d840e68915165186c32ef0` | Modified |
| `windows-v6-broker-port.mjs` | `60fa88a662b99f695833e71d8a6d4f5672e90aa60dc783b8a900bccd1b44540e` | Modified |
| `native/V6WatchdogBroker.cs` | `73b26b52cf545762d2794d5f8eeacbb8fa056ec43f3b0faf26329874b6d105aa` | Identical |
| `native/Win32CollectionPinHelper.cs` | `5d622589b433272c128b5c6a28ce162454ea457833e96ed2bed68ba55d57bc8e` | Identical |

## Audit Artifact Hashes (`docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.2/`)

| File | SHA-256 |
|---|---|
| `confirmatory-r1.3.2.tap` | `4ba184a93024b36f714e864005a266fc1347c92b500bc76693a253bb8751411b` |
| `fault-matrix.mjs` | `af1f709ecde816c3c53464fe34dace79a4b9decaca3ada59fc369a9e8e61e255` |
| `fixtures.mjs` | `d4e92073d222bda9f067004230cc901acc2bcb4ecc33d2f3b0aba34eb657af1d` |
| `mutation-check-stage2a.mjs` | `73b30ed0ac8bb4aed7b3c5e430647adbcf2a3e2078a0338192b821ae77b03dd7` |
| `mutations-stage2a-run1.json` | `ada31ffdd77ce2f74cc02b83d80db70714d8981795d86b9fd28c0993847772a1` |
| `mutations-stage2a.json` | `0cec85a6b0f11fc3b2948d4084a3b058bc22331d1d1fa69297d6537ae32ad823` |
| `repro-r1.3.1-findings.json` | `08837d789eaa44acf6771240c841ced5b52039593d87fe1ce80f5e551939244c` |
| `repro-r1.3.1-findings.mjs` | `cec94d2e73369f7388715ddfeb267e7c5f8cfe99334bfeea0cbdd57200b6b502` |
| `run-stage2a-verify.mjs` | `3e2bd86bfbe07de1529471b22685077695154f414aef8b741d7ebc5d5669808b` |
| `stage2a-r1.3.2.tap` | `83565f0a65b4e1f712e143fa012d2fc47e8691ea4d5e1cfca6b3e0674abce1e5` |
| `stage2a-windows-integration.test.mjs` | `827c14d45a991c953d6f5180534e0b03fe00faeb0d2b80cf3c159b083ae25c3b` |
| `verifier-gate.mjs` | `e06244c49b71d021626431344f4eb982c2664e731eed60b7293a5077106591a5` |
| `watchdog-r1.3.2.tap` | `9345d77453cdb058c3f806193a3340b177217defe6d86f0445aeee74c4f78b4c` |
| `watchdog.test.mjs` | `a7cb75a208b0d11d5a04fbe8d477628a15bf2282a542aa3c1db7a419766ed3b4` |
| `verification.json` | `6be356a5a270a8a2d41ca405420374435d33f780b6e164ed4c136351e9564dc8` |

## Initial Test & Mutation History (Retained Honestly)

1. Initial `repro-r1.3.1-findings.mjs` used a placeholder `makeRow` shape; replaced with the real schema from `fixtures.mjs` → `allReproduced: true` (`709fc4da...`, later `08837d78...` when re-executed inside `run-stage2a-verify.mjs`).
2. Initial fast check `S2A-01..09,11..16`: `14/15` pass (`S2A-15(c)` expected `killCalls: 1` when `waitForExit` had already marked `alive = false` after `finalVerifyEnd`; updated to `0` per Design R10 `GAP-29` conditional kill). Rerun passed `15/15` in `1.28 s`.
3. `task-7651` (`run-stage2a-verify.mjs`): all three suites passed (`47/47` in `161.9 s`, `24/24` in `59.5 s`, `16/16` in `47.5 s`), and `mutations-40` detected `37/40` (`0` syntax, `0` timeouts; retained as `mutations-stage2a-run1.json`, `ada31ffd...`). All three survivors were defense-in-depth checks: `pw-skip-shutdown-cancel-waiters`, `bp-trust-wait-for-exit-while-alive`, and `pp-drop-uncertain-flag-on-acquire-throw`. Added direct assertions in `S2A-15` and `S2A-16` (`S2A-01..09,11..16` passed `15/15` in `1.47 s`).
4. `task-7664` (final `run-stage2a-verify.mjs`, `7m7s`, exit `0`): **`PASS_STAGE2A_R1_3_2_SOURCE_ONLY_INACTIVE`**, `47/47`, `24/24`, `16/16`, `40/40 BEHAVIORAL`, before/after baselines `PASS`.

## Remaining Gaps Before Any Live Execution

- **`liveOsEnforcement: UNVERIFIED`**: C# files have not been compiled with pinned .NET 4.0 `csc.exe`, loaded, or exercised against real Windows Job Objects, `CreateFileW(FILE_SHARE_READ)`, or `DuplicateHandle`.
- **`liveProducerCompatibility: UNVERIFIED`**: Real V2 engine output remains unverified against P13/R1.3.2 schemas.
- **Stage 2B (separate authorization required)**: Compile and run bounded Windows OS qualification (`W-Q1..W-Q25` V6 broker + `P-Q1..P-Q10` Win32 pin helper, `1` attempt each, `automaticRetry: false`).
- **Stage 3 (separate authorization required)**: Live V2 producer smoke check (`E-Q1..E-Q3`).
- **Stage 4 (separate authorization required)**: Freeze a fresh inactive confirmatory packet replacing blocked P12.
