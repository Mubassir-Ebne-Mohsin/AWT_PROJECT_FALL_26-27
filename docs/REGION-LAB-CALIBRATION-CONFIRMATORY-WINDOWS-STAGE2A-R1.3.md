# Region Lab Confirmatory — Windows Integration Stage 2A R1.3 (Source-Only, Inactive)

**Verdict:** `PASS_STAGE2A_SOURCE_ONLY_INACTIVE`
**Verified at:** `2026-12-28T20:41:26.777Z`
**Design R10 SHA-256:** `d84e6ad18a89332e9885a51a86fea09bed28895a6c51a1dbaba243c725a9e23b`
**Candidate namespace:** `calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3/`
**Audit directory:** `docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3/`
**Verification JSON SHA-256:** `56823bf2406a01a6e157c38b96816485e7d7775999e1884b9aa628e03c4d71d0`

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

Both Stage 2B bounded Windows OS qualification attempts (`1` V6 broker + `1` Win32 pin helper, `automaticRetry: false`) remain **UNUSED**. No `csc.exe` compilation, native DLL loading, real broker/pin-helper/worker process launches, Win32 Job Object creation, live V2 engine calls, predictions, physical captures, receipt activation, commits, or pushes occurred.

## Verification Summary

All suites ran sequentially (`--test-concurrency=1`, `--max-old-space-size=256`, `--test-isolation=none`) under unchanged verifier limits (`180,000 ms` suite / baseline, `30,000 ms` syntax, `120,000 ms` targeted mutant):

| Check | Result | Timing / Limit |
|---|---|---|
| Module isolation (`r1.2`/`r1.2.1`/`r1.2.2`/`r1.2.3`) | `ok` (`18/18` files, `0` violations) | — |
| Syntax checks (`node --check`) | `19/19` pass, `0` fail | `<= 30,000 ms` |
| `confirmatory-47` (`confirmatory-r1.3.tap`) | **`47/47 PASS`** | `121,766.388 ms` parent / `121,680.3415 ms` TAP (`<= 180,000 ms`) |
| `watchdog-24` (`watchdog-r1.3.tap`) | **`24/24 PASS`** | `53,651.362 ms` parent / `53,563.2639 ms` TAP (`<= 180,000 ms`) |
| `stage2a-10` (`stage2a-r1.3.tap`) | **`10/10 PASS`** | `42,995.927 ms` parent / `42,919.6007 ms` TAP (`<= 180,000 ms`) |
| `mutations-stage2a.json` (24 targeted mutations) | **`24/24 BEHAVIORAL`** (`0` survivors, `0` syntax, `0` timeouts) | `43,637.1 ms` baseline (`<= 180,000 / 30,000 / 120,000 ms`) |
| Host readiness at verify | `freeMiB: 1714.3` / `totalMiB: 7916.1`, `12` CPUs | `2026-12-28T20:35:59.146Z` |

## Preservation Baselines (Before & After Verified)

- Design R10 (`d84e6ad18a89332e9885a51a86fea09bed28895a6c51a1dbaba243c725a9e23b`) and all Design R1..R9 pins: **PASS**
- Frozen R1.2.3 candidate (`d0af8d86...`): **PASS** (untouched)
- Qualified external V6 DLL (`dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`) & `OwnedHostTreeV6.cs` (`18a5d437...`): **PASS**
- Frozen P12 packet (`a72af3d5...`), `37/37` pins, `6/6` inactive templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent: **PASS**
- `14/14` archives (`365` files), `599/599` protected files, `21/21` V9 pins, `912` retained followup records, `empirical-analysis.json` (`267a4f27...`), slot-3 absent: **PASS**
- Confirmatory `verify-design.mjs`: **`27/27` checks passed, `45/45` invalid designs rejected**

## `GAP-1..GAP-29` Coverage Map

| Gap(s) | R1.3 Implementation | Stage 2A Tests & Mutations |
|---|---|---|
| `GAP-1..GAP-4`, `GAP-6` | `native/V6WatchdogBroker.cs` (C# 5 / .NET 4.0 x64, pre-load SHA-256 verification of V6 DLL/node/power helper, `128 MiB` heap flag, 4-var env, `<= 32,766` argv cap, bounded `2 MiB + 1` sentinel UTF-8 stdout, `C1..C5`, `192 MiB` peak commit) & `windows-v6-broker-port.mjs` | `S2A-01`, `S2A-02`, `S2A-09`; `bp-allow-256mib-child-heap`, `bp-skip-peak-commit-cap`, `bp-allow-exit-leaking-path`, `cs-broker-weaken-flags` |
| `GAP-5` | `parent-watchdog.mjs` WeakMap `TRUSTED_WATCHDOG_PORTS` (`liveWin32Qualified: false` in Stage 2A), `windows-v6-broker-port.mjs` & `runner.mjs` `runWindowsSupervisedOfflineSlot` live gates | `S2A-02`, `S2A-10`; `pw-allow-unqualified-live-port`, `bp-allow-real-process-launch`, `rn-allow-live-win-supervised-slot` |
| `GAP-7`, `GAP-9`, `GAP-12`, `GAP-14`, `GAP-17` | `native/Win32CollectionPinHelper.cs` (`GENERIC_READ`, `FILE_SHARE_READ` only, `DUPLICATE_SAME_ACCESS`/`DUPLICATE_CLOSE_SOURCE`, `30,000 ms` self-destruct, `GetFileInformationByHandle`, `GetFinalPathNameByHandleW`), `windows-pin-provider.mjs`, `storage-store.mjs` (rehash before `IMMEDIATELY_BEFORE_UNLINK`, observable `POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED` convergence, non-swallowed `pin.release()` + force-kill + `manualAuditRequired`), `runner.mjs` (`studyLockRetained: retainStudyLock`) | `S2A-08`, `S2A-09`; `pp-allow-real-pin-helper`, `pp-skip-duplicate-handle-check`, `ss-swallow-pin-release-error`, `ss-drop-helper-unavailable-convergence`, `cs-pin-add-share-write`, `cs-pin-drop-duplicate-same-access` |
| `GAP-8` | `windows-v6-broker-port.mjs` `createStandaloneCompletionObserver` (`<= 5,000 ms`, `isSyntheticTestOnly: true`, `liveQualified: false`) | `S2A-02` |
| `GAP-10`, `GAP-11`, `GAP-13` | `parent-watchdog.mjs` `observeWindowsBrokerRole` continuous `S1..S6 -> W1..W4 -> C1..C6 -> F1` lifecycle, pre-armed `workEnd`, `C4-before-C3` rejection, `C5` release contract validation | `S2A-03`, `S2A-04`; `pw-allow-c4-before-c3` |
| `GAP-15`, `GAP-16` | `parent-watchdog.mjs` bounded `FINAL_VERIFY` timer through `await port.verify()`, explicit `resumeStatus` gate buffering early valid exits under original `workEnd` | `S2A-03` |
| `GAP-18`, `GAP-19` | `parent-watchdog.mjs` `S5` exact `QUALIFIED_V6_DLL_SHA256` & 5-limit readback check before `resume()`; `DUPLICATE_WORKER_EXIT` rejection | `S2A-04`; `pw-skip-s5-dll-hash` |
| `GAP-20`, `GAP-21`, `GAP-22` | `parent-watchdog.mjs` strict 3-valued `observeBrokerLiveness()` (`EXITED`/`ALIVE`/`UNKNOWN`), upfront non-empty immutable `sessionToken` before any port call | `S2A-05`; `pw-skip-token-validation` |
| `GAP-23`, `GAP-24`, `GAP-25` | `parent-watchdog.mjs` monotonic finite `readClock()` + immutable `slotEnd`, non-deadlocking `FINAL_VERIFY` outer `try/catch`, best-effort `requestTerminateTree()` before `killBrokerOnce()` on startup rejection | `S2A-06`; `pw-skip-clock-finiteness`, `pw-skip-clock-monotonic`, `pw-skip-s5-terminate-tree` |
| `GAP-26`, `GAP-27`, `GAP-28` | `parent-watchdog.mjs` wrapped `enterCleanup()` + cancel-handle check, single protected property lookup + `fn.call(receiver)`, `safeErrorReason(err, fallback)` with fixed fallbacks before exception inspection | `S2A-07`; `pw-unwrapped-cleanup-arm`, `pw-skip-cancel-handle-check`, `pw-raw-err-msg-f1`, `pw-lookup-is-broker-alive-outside-try` |
| `GAP-29` | `parent-watchdog.mjs` conditional `killBrokerOnce()` skipping `killBroker()` when `observeBrokerLiveness() === 'EXITED'`, requesting kill at most once for `'ALIVE'`/`'UNKNOWN'` | `S2A-07`, `S2A-10`; `pw-unconditional-kill-on-exited` |

## Candidate Source Hashes (`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3/`)

| File | SHA-256 |
|---|---|
| `confirmatory.test.mjs` | `35329f062c64f58b85aaa007992c8d2e87cd40c903822be06af8d687a441ef0a` |
| `contract.mjs` | `61be234cff77fa7f7c21d33a6dcd89ed18e10e4db04766502ea77a6770b0e56e` |
| `engine-adapter.mjs` | `5d0b79981620f52662e7055e4ed906dd9db2b74cc8cbe384ad2ebba6199c3449` |
| `evaluator.mjs` | `8d139610dfc083f3df5a03b9231394f3aa7e69ca8acce12ff23b9d666f97b32d` |
| `parent-watchdog.mjs` | `cb69123a4ac89adcd05b653456683abb1a02f500a108039c612b06902c2a1cd6` |
| `planner.mjs` | `15c6cfe0facc5ac5246cfd72b6503a54cfb248dd84a666f4607c341216d82652` |
| `pooled-fit.mjs` | `ee72f3f28c277876ef4d2903b5df9f562647482fae7efca4ee66cd32f5f0571d` |
| `runner.mjs` | `078fa310776ea21e58084c57152b3ac169fb0cff900291a15c0db9a869ac9a00` |
| `storage-store.mjs` | `2bed1c9f6c50e47d8a36ed9454432ea390ddcb979b92ceeadccb2323f85aa89c` |
| `v6-host-adapter.mjs` | `485952977ea98022cd45d9a101dd867269b2cc85ac2431d92c5c524e21e0dfda` |
| `windows-pin-provider.mjs` | `f7692bca52808f8d90ed169562a8dd814d565712f45a787c61ba9c4ff5afb1b4` |
| `windows-v6-broker-port.mjs` | `aa54439d5cb08b9538f402468e687203f77a7924324b03440d349bca64aa5876` |
| `native/V6WatchdogBroker.cs` | `ccca091f529d7c3bdff5c26f1d342596035d647ef31a09817e2529fd058d71f5` |
| `native/Win32CollectionPinHelper.cs` | `ec0e2058d95107a81e5cd228883576be1bed9f0e70a71f33b5b3ee52c6f4cc31` |

## Audit Artifact Hashes (`docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3/`)

| File | SHA-256 |
|---|---|
| `confirmatory-r1.3.tap` | `f044e62849161d12aa7e638280147d905766d8356138f00de0beb408e6ebf90f` |
| `fault-matrix.mjs` | `ea639b9567f3fd0cf4b6b8fb61bc97dda12b35f8115d9d0d3fe301cf1495b23d` |
| `fixtures.mjs` | `bcc1514959836dcb9e36f80047ee22514cb2a64cc31d1c45c0ef72ecb15968f6` |
| `mutation-check-stage2a.mjs` | `f5871e0551b6b32ed38b9b5f52f48743e56f332a086db1c7010d8889ee0c6e8a` |
| `mutations-stage2a-run1.json` | `e89a69d3c5b23d7ed17e8e4815de8fd5548362fc64e5538aea6a00e179b8f863` |
| `mutations-stage2a.json` | `d6ed4e08bf902b7507f71c42e4811d33f0555572e705604f48d88631cec7de12` |
| `run-stage2a-verify.mjs` | `9a350fbea598c0627c57db7ee43e465719a406b9525dbb684055b0a500255aec` |
| `stage2a-r1.3.tap` | `7db9c8ce4d10f685b9dd9f4f15ccaf4fd1c24d990ae4e70d09d3e3a677bd5281` |
| `stage2a-windows-integration.test.mjs` | `30af02b47b108820720e01cef31ed128067d64be64d7665dfcaa8900b92b5da9` |
| `verifier-gate.mjs` | `e06244c49b71d021626431344f4eb982c2664e731eed60b7293a5077106591a5` |
| `watchdog-r1.3.tap` | `feb12ad57b2980251e44762820ca3ed25e63a461f16d60c6cac3d6a49b81e9d5` |
| `watchdog.test.mjs` | `d87e7c3acd7cbccf57f4caa4ba7ea65c9270394d700c586c4c80c27477a0eefe` |
| `verification.json` | `56823bf2406a01a6e157c38b96816485e7d7775999e1884b9aa628e03c4d71d0` |

## Initial Failures & Fixes (Retained Honestly)

1. **`task-7286` (`stage2a-windows-integration.test.mjs`, `7/10` pass):**
   - `S2A-08`: `makeFakePinTransport` threw `EBUSY` directly inside `unlinkSync` when `tamperDuringUnlink` was set, aborting raw unlink before the helper-dead post-unlink path; fixed mock to catch `EBUSY` while letting raw unlink proceed.
   - `S2A-09`: unescaped quote match for `"closedNativeHandles":false,"deletedTempDir":false` failed against C# escaped string literal; updated match to `\\"closedNativeHandles\\":false,\\"deletedTempDir\\":false`.
   - `S2A-10`: `bt.getResumeCalls()` returned `0` only because of the test assertion flow check.
2. **`task-7329` (`S2A-08..S2A-10`, `0/3` pass):**
   - `S2A-08`: dead helper in `makeFakePinTransport` still handled `release` and dropped `parentHandleHeld`; added `if (!helperAlive) throw new Error('HELPER_DEAD');` before `release` handling.
   - `S2A-09`: `V6WatchdogBroker.cs` header comment mentioning `no out var` tripped the raw regex; stripped `//` comments before C# 5 dialect checks.
   - `S2A-10`: `bt.getKillCalls()` returned `0` (expected `1`) because default `makeBrokerTransport()` marks broker exited on `release()`, so Design R10 (`GAP-29`) correctly skips `killBroker()`. Updated assertion to `0`.
3. **`task-7366` (`stage2a-windows-integration.test.mjs`, `9/10` pass — `S2A-09` & `S2A-10` passed):**
   - `S2A-08` Phase 3 returned `REJECTED_PREFLIGHT` (`PHYSICAL_UNIT_PLAN_ROOTS_UNDETERMINED:fit/C/1`) because the test unit lacked `streamSeed`, `rateRps`, `warmupMs`, and `measurementMs`; also added `studyLockRetained: retainStudyLock` to `runConfirmatoryPhysicalBatch`'s return object in `runner.mjs`. Fixed unit fields -> `S2A-01..S2A-09` passed `9/9` in `632 ms`.
4. **`task-7380` (`run-stage2a-verify.mjs`):**
   - `confirmatory-47` (`47/47`, `118.8 s`) and `stage2a-10` (`10/10`, `41.6 s`) passed.
   - `watchdog-24` (`23/24`, `54.2 s`): `W23` failed `ENOENT` on stale `run-r1.2.3-verify.mjs` reference; retargeted to `run-stage2a-verify.mjs` (`W23` passed in `7.6 ms`).
   - `mutation-check-stage2a.mjs`: `copyDirs` missed `service-variability-followup-r1`, `service-variability-followup-exec-r1`, and `service-variability-diagnostics-r1`; added all three. Also implemented fail-fast two-stage execution (`S2A-0[1-9]`, then full suite only if exiting `0`, strictly within `120,000 ms`) so mutants do not repeat the 42 s `S2A-10` fixture needlessly.
5. **`task-7401` (`run-stage2a-verify.mjs`):**
   - `confirmatory-47` (`47/47`, `116.6 s`), `watchdog-24` (`24/24`, `49.9 s`), and `stage2a-10` (`10/10`, `41.4 s`) all passed.
   - `mutation-check-stage2a.mjs` baseline failed `MODULE_NOT_FOUND: 'zod'` from `eng-contract.mjs` inside the temp copy; added `NODE_PATH` pointing to `nest-boilerplate/nest-boilerplate/node_modules` (read-only, no `node_modules` copy).
6. **`task-7411` (`mutation-check-stage2a.mjs`, `22/24 BEHAVIORAL`, `1` survivor, `1` timeout — retained as `mutations-stage2a-run1.json`, `e89a69d3...`):**
   - `pw-skip-clock-finiteness` survived because `S2A-06` only tested `NaN` at initial `S1` startup rather than mid-session inside `readClock()`; added a mid-session `NaN` test.
   - `pw-skip-s5-dll-hash` timed out (`120 s`) because `S2A-04`'s `badDll` test hung when the DLL check was removed; added `settled` + exit-drive check so it fails fast as `BEHAVIORAL`.
7. **`task-7424` (final `run-stage2a-verify.mjs`, exit `0`, `5m29s`):** **`PASS_STAGE2A_SOURCE_ONLY_INACTIVE`**, `47/47`, `24/24`, `10/10`, `24/24 BEHAVIORAL`, before/after baselines `ok`.

## Remaining Gaps Before Any Live Execution

- **`liveOsEnforcement: UNVERIFIED`**: C# files have not been compiled with pinned .NET 4.0 `csc.exe` (`eca02e6b...`), loaded, or exercised against real Windows Job Objects, `CreateFileW(FILE_SHARE_READ)`, or `DuplicateHandle`.
- **`liveProducerCompatibility: UNVERIFIED`**: Real V2 engine output remains unverified against P13/R1.3 schemas.
- **Stage 2B (separate authorization required)**: Compile and run bounded Windows OS qualification (`W-Q1..W-Q25` V6 broker + `P-Q1..P-Q10` Win32 pin helper, `1` attempt each, `automaticRetry: false`, disposable dirs only).
- **Stage 3 (separate authorization required)**: Live V2 producer smoke check (`E-Q1..E-Q3`).
- **Stage 4 (separate authorization required)**: Freeze a fresh inactive confirmatory packet replacing blocked P12.
