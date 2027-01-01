# Region Lab Confirmatory — Windows Integration Stage 2A R1.3.5 (Source-Only, Inactive)

**Verdict:** `PASS_STAGE2A_R1_3_5_SOURCE_ONLY_INACTIVE`
**Verified at:** `2026-12-29T11:10:02.191Z`
**Design R10 SHA-256:** `d84e6ad18a89332e9885a51a86fea09bed28895a6c51a1dbaba243c725a9e23b`
**Frozen R1.3 `verification.json` SHA-256:** `56823bf2406a01a6e157c38b96816485e7d7775999e1884b9aa628e03c4d71d0`
**Frozen R1.3.1 `verification.json` SHA-256:** `e1f543673f0803008e2af3342f31b4ddb85dce7fb2186a6e46c98846d7ec33ca`
**Frozen R1.3.2 `verification.json` SHA-256:** `6be356a5a270a8a2d41ca405420374435d33f780b6e164ed4c136351e9564dc8`
**Frozen R1.3.3 `verification.json` SHA-256:** `e73574e1df1e44f389d894065420ab791663524fb59d83fc412cc397959c359b`
**Frozen R1.3.4 `verification.json` SHA-256:** `9141e44fdb4d2087e6457f4fdac88c1a1f227306c65b1bf1bafc688f1c6d3a6d`
**Candidate namespace:** `calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/`
**Audit directory:** `docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.5/`
**Verification JSON SHA-256:** `1eb746bf46bad3924a5181aa7f19db9074bf19daa9b446e49884f1c10295b681`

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
| `physicalExecutionAuthorized` | `false` |
| `attemptsAuthorized` | `0` |
| `v6BrokerAttemptUsed` | `false` (`1` remaining, `automaticRetry: false`) |
| `pinHelperAttemptUsed` | `false` (`1` remaining, `automaticRetry: false`) |
| `automaticRetry` | `false` |

Both Stage 2B bounded Windows OS qualification attempts (`1` V6 broker + `1` Win32 pin helper, `automaticRetry: false`) remain **UNUSED**. No `csc.exe` compilation, native DLL loading, real broker/pin-helper/worker launches, Win32 Job Object creation, live V2 engine calls, predictions, physical captures, receipt activation, commits, or pushes occurred.

## Independent Audit Blockers Reproduced & Fixed

An independent read-only adversarial review of R1.3.4 (`BLOCKED_SOURCE_DEFECT`) identified 4 blockers plus `PIN_ALREADY_ACTIVE` handle-leak and minor hardening items. All 6 items reproduced pre-fix against untouched frozen R1.3.4 (`repro-r1.3.4-blockers.json`, `63cc4f3d04d2940afc71bb7facecc3c64380fae924e475c05ec5c8507bc58d77`, `allReproduced: true`):

| Item | Severity | Fix in R1.3.5 | Regressions | Mutations (`64/64`) |
|---|---|---|---|---|
| `B1_broker_read_bounded_stdout_oob` | **BLOCKER** | `V6WatchdogBroker.cs`: replaced buggy `Math.Min(fs.Length, sentinelSize)` + `sentinelSize - offset` with `MemoryStream` + fixed `65536`-byte chunk loop (`Math.Min(chunk.Length, sentinelSize - total)`) | `S2A-09` | `cs-broker-read-bounded-oob` |
| `B2_broker_hashset_system_core` | **BLOCKER** | `V6WatchdogBroker.cs`: replaced `HashSet<string>` (`System.Core.dll`) with `Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase)` (`mscorlib.dll` only, compatible with `/noconfig /nostdlib+`) | `S2A-09` | `cs-broker-reintroduce-hashset` |
| `B3a_async_terminate_tree_unhandled_and_false_reason` | **BLOCKER** | `parent-watchdog.mjs`: detects thenable return from `job.terminateTree()`, attaches fulfillment/rejection handlers immediately (`pendingTermination`), and awaits `raceWithCancel(pendingTermination)` inside `enterCleanup()` | `S2A-22(a)(d)` | `pw-drop-async-terminate-catch` |
| `B3b_forced_kill_single_snapshot_race` | **BLOCKER** | `V6WatchdogBroker.cs`: `terminate_tree` stops poll timer and `EmitSnapshot` sets `stdioClosed = true` when `terminated && hasExited && !stdioClosed`; `parent-watchdog.mjs`: bounded cancellable `pollCleanupSnapshot()` converging delayed exit/cleanup (and stopping cleanly after 3 same-clock polls on static fake clocks) | `S2A-09`, `S2A-22(b)(c)` | `cs-broker-drop-terminated-stdio-close`, `pw-drop-cleanup-snapshot-poll` |
| `B4_post_unlink_pin_breach_releases_lock` | **BLOCKER** | `storage-store.mjs`: sets `manualAuditRequired = true` on all `POST_UNLINK_PIN_BREACHED_RAW_DELETED`, `UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED`, and `POST_UNLINK_COLLECTION_TAMPERED_RAW_DELETED` paths, and overrides any `DISPOSED_*` outcome on `finally` release failure (`PIN_RELEASE_FAILED`); `runner.mjs`: adds all three outcomes to `retainStudyLock = true` | `S2A-23` | `ss-drop-manual-audit-on-post-unlink-breach`, `rn-release-lock-on-uncertain-acquire` |
| `H5_pin_already_active_inside_try` | Non-blocker / Stage 2B hazard | `Win32CollectionPinHelper.cs`: checks `if (hPin != IntPtr.Zero)` *before* `try` inside `lock (gate)`, returning explicit `handleStateUncertain: true` without clobbering active handles | `S2A-09`, `S2A-24` | `cs-pin-throw-already-active-in-try` |
| Minor hardening | Non-blocker | `windows-pin-provider.mjs`: rejects non-empty `error` alongside `ok`/`intact`/`released === true` (`CONTRADICTORY_SUCCESS_WITH_ERROR`); `V6WatchdogBroker.cs` & `windows-v6-broker-port.mjs`: aligned `ContractVersion` (`RL-SV-CONFIRMATORY-V6-BROKER-R1.3.5`); `Win32CollectionPinHelper.cs`: `ReadField` converts unquoted `"null"` to C# `null` | `S2A-09`, `S2A-24` | `pp-allow-success-with-error-field` |

## Verification Results (Single Clean Run, Unchanged `180/30/120 s` / `256 MiB` / Concurrency `1`)

| Check | Result | Timing / Limit |
|---|---|---|
| Module isolation (`r1.2..r1.2.3`, `r1.3..r1.3.4`) | **`ok`** (`18/18` files, `0` violations) | Excludes `run-stage2a-verify.mjs`, `repro-r1.3.4-blockers.mjs` |
| Pre-fix reproduction (`repro-r1.3.4-blockers.json`) | **`allReproduced: true`** | `6/6` items reproduced on untouched frozen R1.3.4 |
| Syntax checks (`node --check`) | **`20/20` pass, `0` fail** | `<= 30,000 ms` |
| `confirmatory-47` (`confirmatory-r1.3.5.tap`) | **`47/47 PASS`** | `122,259.507 ms` parent / `122,167.4534 ms` TAP (`<= 180,000 ms`) |
| `watchdog-24` (`watchdog-r1.3.5.tap`) | **`24/24 PASS`** | `53,625.012 ms` parent / `53,537.0502 ms` TAP (`<= 180,000 ms`) |
| `stage2a-24` (`stage2a-r1.3.5.tap`) | **`24/24 PASS`** | `51,687.89 ms` parent / `51,594.4201 ms` TAP (`<= 180,000 ms`) |
| `mutations-64` (`mutations-stage2a.json`) | **`64/64 BEHAVIORAL`** | `51,591.76 ms` baseline; `0` survivors, `0` syntax, `0` timeouts |
| Host readiness at verify | `freeMiB: 1882.5` / `totalMiB: 7916.1`, `12` CPUs | `2026-12-29T10:56:34.025Z` |
| Before/after preservation baselines | **`PASS`** (`beforeBaseline.ok: true`, `afterBaseline.ok: true`) | Frozen R1.3..R1.3.4 (incl. R1.3.4 `14` candidate + `14` audit artifacts), Design R10 & R1..R9, R1.2.3, `OwnedHostTreeV6.cs`, V6 DLL (`dc936f93...`), frozen P12 (`a72af3d5...`, `37` pins, `6` inactive templates, `0` authorized), `14` archives (`365` files), `599` protected, `21` V9 pins, `912` records, `empirical-analysis.json`, slot-3 absent, confirmatory `verify-design.mjs` `27/27` & `45/45` |

## Candidate Source Hashes (`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/`)

| File | SHA-256 | vs R1.3.4 |
|---|---|---|
| `confirmatory.test.mjs` | `ac865e99b540808aa9badfbc5539b08bf468a2b56c29beb4c5b9afd1a1df8441` | Import retarget only |
| `contract.mjs` | `61be234cff77fa7f7c21d33a6dcd89ed18e10e4db04766502ea77a6770b0e56e` | Identical |
| `engine-adapter.mjs` | `5d0b79981620f52662e7055e4ed906dd9db2b74cc8cbe384ad2ebba6199c3449` | Identical |
| `evaluator.mjs` | `8d139610dfc083f3df5a03b9231394f3aa7e69ca8acce12ff23b9d666f97b32d` | Identical |
| `parent-watchdog.mjs` | `88b246d76784d00676f99cadd193fd17df14089e370b245950d0ed7e4fd6973b` | Modified |
| `planner.mjs` | `15c6cfe0facc5ac5246cfd72b6503a54cfb248dd84a666f4607c341216d82652` | Identical |
| `pooled-fit.mjs` | `ee72f3f28c277876ef4d2903b5df9f562647482fae7efca4ee66cd32f5f0571d` | Identical |
| `runner.mjs` | `4049b7e8d1ddef2d2c309f16b25b0defc6e01ddc6ec1e43a38407000c6197a8a` | Modified |
| `storage-store.mjs` | `653260765f28e9ca9a63681529c486d56eb49d2792a84fce80e98a3c6d0bb619` | Modified |
| `v6-host-adapter.mjs` | `485952977ea98022cd45d9a101dd867269b2cc85ac2431d92c5c524e21e0dfda` | Identical |
| `windows-pin-provider.mjs` | `f3043b96fecca88d56feb813dfb7f2b0844d8c5789f1b6ac35ffe831f389dfa8` | Modified |
| `windows-v6-broker-port.mjs` | `75feaa1a548ae6e4ab7973d30abc16d65864cf24eee53806f6a22ac3f6451a7c` | Modified |
| `native/V6WatchdogBroker.cs` | `001486782d4660baac4caa4f6a4ab8eaad1eccb029d9c1d9cdb971c0474b6b88` | Modified |
| `native/Win32CollectionPinHelper.cs` | `a499385ac140919b626cf8ca2a3ea791548aadf8e491b5d919097df808734f8a` | Modified |

## Audit Artifact Hashes (`docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.5/`)

| File | SHA-256 |
|---|---|
| `confirmatory-r1.3.5.tap` | `29e91d6b88e8ec67905d1cd0d535f23dd46887f6a636ff0b00005bcc73bf9c3d` |
| `fault-matrix.mjs` | `13de2d28f652cf093edaf8d19d11901d60fdeb20b5c67b2730ae3ea9e256dfed` |
| `fixtures.mjs` | `d9e4e45efdfc97709dc98bc2f36a3c15e27fdadaac1193f9c645e6a8be139806` |
| `mutation-check-stage2a.mjs` | `16eda245b86a0661bc74de9481147ec9c366977e07180af56b62480f2b22351a` |
| `mutations-stage2a-run1.json` | `03524eae016f26a03b917a6c925b661fdc46996391df72363b0b9e24c9506ba8` |
| `mutations-stage2a.json` | `79d86a3432c31bf55556032105759316f5a80abf3d5698052c345fc19946c787` |
| `repro-r1.3.4-blockers.json` | `63cc4f3d04d2940afc71bb7facecc3c64380fae924e475c05ec5c8507bc58d77` |
| `repro-r1.3.4-blockers.mjs` | `c805c6059954740dd20dbaa535ec1f9c6df572c7d1e33f468873752d6b6e2f39` |
| `run-stage2a-verify.mjs` | `2c9a372696f9964b763740788d0f0c2cdd97c0a63638731efca8e270422b28dd` |
| `stage2a-r1.3.5.tap` | `9bd9f808b8db4cedb4c0a673ddd0ee0d05329f51b8aa84d224e38c0b584c8c09` |
| `stage2a-windows-integration.test.mjs` | `a51314a6cb3ceca9ccbc5e8f7d9ecca413c5b1ad01004ceafa4b1fdaa953848c` |
| `verifier-gate.mjs` | `e06244c49b71d021626431344f4eb982c2664e731eed60b7293a5077106591a5` |
| `watchdog-r1.3.5.tap` | `c677dbc2036711977f548a8c5cfc285ec368f4e984a73ddfb3710916bc3c4c98` |
| `watchdog.test.mjs` | `8935bdf2775de98d0ec82bcd5771c6d52f5a1bf6b9f38fa30a76b5e3d13e3891` |
| `verification.json` | `1eb746bf46bad3924a5181aa7f19db9074bf19daa9b446e49884f1c10295b681` |

## Initial / Superseded Verification History (Retained Honestly)

1. Fast Stage 2A suite `S2A-01..09,11..24` passed `23/23` in `7.75 s` on the first run.
2. Initial master verifier run (`task-7983`, `14m24s`, `freeMiB: 1,984.4`) cleared isolation, repro, syntax, `confirmatory-47`, `watchdog-24`, and `stage2a-24`, and scored `63/64 BEHAVIORAL` (`0` syntax, `0` timeouts; retained as `mutations-stage2a-run1.json`, `03524eae016f26a03b917a6c925b661fdc46996391df72363b0b9e24c9506ba8`). The lone survivor (`ss-drop-manual-audit-on-post-unlink-breach`) was defense-in-depth because `wrapped.manualAuditRequired = true;` also propagated the flag into the outer `catch`. Updated only that mutant replacement in `mutation-check-stage2a.mjs` to omit both assignments (zero runtime code changed).
3. Final master verifier run (`task-8001`, `13m29s`, exit `0`, `freeMiB: 1,882.5`): **`PASS_STAGE2A_R1_3_5_SOURCE_ONLY_INACTIVE`**, `47/47` (`122.3 s`), `24/24` (`53.6 s`), `24/24` (`51.7 s`), `64/64 BEHAVIORAL`, before/after baselines `PASS`.

## Remaining Gaps Before Live Execution

- **`liveOsEnforcement: UNVERIFIED`**: C# sources have not been compiled with pinned .NET 4.0 `csc.exe`, loaded, or executed against real Windows Job Objects, `CreateFileW(FILE_SHARE_READ)`, or `DuplicateHandle`.
- **`liveProducerCompatibility: UNVERIFIED`**: Real V2 engine output remains unverified against P13/R1.3.5 schemas.
- **Stage 2B (separate explicit authorization required)**: Compile and run bounded OS qualification (`W-Q1..W-Q25` V6 broker + `P-Q1..P-Q10` Win32 pin helper; `1` attempt each, `automaticRetry: false`).
- **Stage 3 / 4 (separate explicit authorization required)**: Live V2 producer smoke check (`E-Q1..E-Q3`) and fresh inactive confirmatory packet replacing blocked P12.
