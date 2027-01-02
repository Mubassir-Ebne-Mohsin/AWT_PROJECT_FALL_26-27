# Region Lab Confirmatory — Windows Integration Stage 2A R1.3.3 (Source-Only, Inactive)

**Verdict:** `PASS_STAGE2A_R1_3_3_SOURCE_ONLY_INACTIVE`
**Verified at:** `2026-12-29T08:56:48.567Z`
**Design R10 SHA-256:** `d84e6ad18a89332e9885a51a86fea09bed28895a6c51a1dbaba243c725a9e23b`
**Frozen R1.3 `verification.json` SHA-256:** `56823bf2406a01a6e157c38b96816485e7d7775999e1884b9aa628e03c4d71d0`
**Frozen R1.3.1 `verification.json` SHA-256:** `e1f543673f0803008e2af3342f31b4ddb85dce7fb2186a6e46c98846d7ec33ca`
**Frozen R1.3.2 `verification.json` SHA-256:** `6be356a5a270a8a2d41ca405420374435d33f780b6e164ed4c136351e9564dc8`
**Candidate namespace:** `calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.3/`
**Audit directory:** `docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.3/`
**Verification JSON SHA-256:** `e73574e1df1e44f389d894065420ab791663524fb59d83fc412cc397959c359b`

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

## Codex R1.3.2 Finding Reproduced & Fixed

Reproduced pre-fix against untouched R1.3.2 (`repro-r1.3.2-finding.json`, `c61e97220b4c167a2ad5a38459927fc9f36573a403248fd25139c555f2262424`, `allReproduced: true`):

- **Pre-fix R1.3.2 behavior:** Helper duplicated `hParentPin` (`parentHandleHeld: true`) then threw `WATCHDOG_INIT_FAILED` returning generic `{"ok":false,"error":"InvalidOperationException:WATCHDOG_INIT_FAILED"}`. R1.3.2 closed the local Node `fd`, skipped recovery (`releaseCalls: 0`, `forceKilled: false`), set `manualAuditRequired: false`, and released `study.lock.json` (`studyLockRetained: false`, `lockExists: false`).
- **R1.3.3 narrow correction (3 source files + `confirmatory.test.mjs` import retarget; 10 files byte-for-byte identical to R1.3.2):**
  1. `native/Win32CollectionPinHelper.cs`: Outer `HandleCommand()` catch now emits `"handleStateUncertain":true`. `Acquire()` wraps its entire body inside `lock (gate)` in `try/catch`, tracks `duplicatedIntoParent`, rolls back both `duplicated` (`DUPLICATE_CLOSE_SOURCE`) and `opened` (`CloseHandle`), resets session fields, and always returns explicit `{"ok":false,"error":...,"duplicatedIntoParent":<bool>,"hParentPin":0,"parentHandleClosed":<bool>,"helperHandleClosed":<bool>}`.
  2. `windows-pin-provider.mjs`: Replaces permissive `Case A/B` with strict **positive-evidence-only** classification inside `acquireReadPin()`'s `catch`:
     - Clean **Case 1 (`NEVER_DUPLICATED_VERIFIED_CLEAN`)**: only when `ok === false`, `duplicatedIntoParent === false`, `duplicatesHandleIntoParent !== true`, zero/absent `hParentPin`, AND `helperHandleClosed === true`.
     - Clean **Case 2 (`HELPER_ROLLBACK_VERIFIED_CLEAN`)**: only when `ok === false`, `duplicatedIntoParent === true`, `parentHandleClosed === true`, `helperHandleClosed === true`, AND zero/absent `hParentPin`.
     - Recovery **Case 3 (`RELEASED_VERIFIED_CLEAN`)**: only when `ok === true`, non-empty `pinId`, and duplication indicated → sends `release` and requires all 5 close fields (`ok`, `released`, `pinId`, `parentHandleClosed`, `helperHandleClosed`).
     - Default **Case 4 (`HANDLE_CLOSURE_UNCERTAIN`)**: every generic, ambiguous, missing-proof, `handleStateUncertain: true`, contradictory (`duplicatedIntoParent: false` + non-zero `hParentPin`, or conflicting duplication flags), partial-rollback, or IPC-throw/timeout reply force-kills the helper and throws `PIN_ACQUIRE_RECOVERY_UNCERTAIN` with `pinHandleClosureUncertain`, `pinReleaseFailed`, and `manualAuditRequired: true`.
  3. `storage-store.mjs`: Maps all three clean recovery tags to `PIN_ACQUIRE_REJECTED_CLEAN_RECOVERY` while keeping `PIN_ACQUIRE_HANDLE_CLOSURE_UNCERTAIN` + `pinReleaseFailed: true` + `manualAuditRequired: true` for every uncertain case (causing existing `runner.mjs` logic to retain `study.lock.json`).

## Verification Results (Single Clean Run, Unchanged `180/30/120 s` / `256 MiB` / Concurrency `1`)

| Check | Result | Timing / Limit |
|---|---|---|
| Module isolation (`r1.2..r1.2.3`, `r1.3/`, `r1.3.1/`, `r1.3.2/`) | **`ok`** (`18/18` files, `0` violations) | Excludes `run-stage2a-verify.mjs`, `repro-r1.3.2-finding.mjs` |
| Pre-fix reproduction (`repro-r1.3.2-finding.json`) | **`allReproduced: true`** | `F1_generic_error_after_dup_releases_lock` reproduced on untouched R1.3.2 |
| Syntax checks (`node --check`) | **`20/20` pass, `0` fail** | `<= 30,000 ms` |
| `confirmatory-47` (`confirmatory-r1.3.3.tap`) | **`47/47 PASS`** | `119,830.773 ms` parent / `119,764.9403 ms` TAP (`<= 180,000 ms`) |
| `watchdog-24` (`watchdog-r1.3.3.tap`) | **`24/24 PASS`** | `96,171.15 ms` parent / `96,074.5842 ms` TAP (`<= 180,000 ms`) |
| `stage2a-17` (`stage2a-r1.3.3.tap`) | **`17/17 PASS`** | `71,721.477 ms` parent / `71,605.4477 ms` TAP (`<= 180,000 ms`) |
| `mutations-44` (`mutations-stage2a.json`) | **`44/44 BEHAVIORAL`** | `73,725.94 ms` baseline; `0` survivors, `0` syntax, `0` timeouts |
| Host readiness at verify | `freeMiB: 1664.9` / `totalMiB: 7916.1`, `12` CPUs | `2026-12-29T08:46:22.815Z` |
| Before/after preservation baselines | **`PASS`** | Frozen R1.3, R1.3.1, R1.3.2, Design R10 & R1..R9, R1.2.3, `OwnedHostTreeV6.cs`, V6 DLL (`dc936f93...`), frozen P12 (`a72af3d5...`, `37` pins, `6` inactive templates, `0` authorized), `14` archives (`365` files), `599` protected, `21` V9 pins, `912` records, `empirical-analysis.json`, slot-3 absent, confirmatory `verify-design.mjs` `27/27` & `45/45` |

## Candidate Source Hashes (`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.3/`)

| File | SHA-256 | vs R1.3.2 |
|---|---|---|
| `confirmatory.test.mjs` | `c593ac7c9a06873248439c73e1be3adafa8bd807c65665e8a978825bfab0bfd4` | Import retarget only |
| `contract.mjs` | `61be234cff77fa7f7c21d33a6dcd89ed18e10e4db04766502ea77a6770b0e56e` | Identical |
| `engine-adapter.mjs` | `5d0b79981620f52662e7055e4ed906dd9db2b74cc8cbe384ad2ebba6199c3449` | Identical |
| `evaluator.mjs` | `8d139610dfc083f3df5a03b9231394f3aa7e69ca8acce12ff23b9d666f97b32d` | Identical |
| `parent-watchdog.mjs` | `1cb5b4fd873b9774a2491c15eb219dce1d8741b36d181be69bff59eb04608d7f` | Identical |
| `planner.mjs` | `15c6cfe0facc5ac5246cfd72b6503a54cfb248dd84a666f4607c341216d82652` | Identical |
| `pooled-fit.mjs` | `ee72f3f28c277876ef4d2903b5df9f562647482fae7efca4ee66cd32f5f0571d` | Identical |
| `runner.mjs` | `4ea9cf82c55ebaf14c27503a328d900d426bdf5f3fb67408b958c326dc69f4a3` | Identical |
| `storage-store.mjs` | `17caddb84848c29e2f8257d2af7377e6abf5268db7e79f439cc06ab48eb2deb5` | Modified |
| `v6-host-adapter.mjs` | `485952977ea98022cd45d9a101dd867269b2cc85ac2431d92c5c524e21e0dfda` | Identical |
| `windows-pin-provider.mjs` | `5a8becee4a3bb8b22ac89c513eec0c1e8ce77f543423a85b3fe37aff3d4484d2` | Modified |
| `windows-v6-broker-port.mjs` | `60fa88a662b99f695833e71d8a6d4f5672e90aa60dc783b8a900bccd1b44540e` | Identical |
| `native/V6WatchdogBroker.cs` | `73b26b52cf545762d2794d5f8eeacbb8fa056ec43f3b0faf26329874b6d105aa` | Identical |
| `native/Win32CollectionPinHelper.cs` | `b8c56795e950b92a7394ac2e381cf54dd51d0a2a807dcc241ab665643929c90f` | Modified |

## Audit Artifact Hashes (`docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.3/`)

| File | SHA-256 |
|---|---|
| `confirmatory-r1.3.3.tap` | `a11003d79d6d57cda2d8f1d81ecf9dce8035d69445ae3e57706be31fb08ee957` |
| `fault-matrix.mjs` | `15c8b994bddc0b980de7f99d1d0ed1a6849d370e4b809d0764c0f6d473566863` |
| `fixtures.mjs` | `2a3fcd62a9d8e3ca9a80193ddecc30a9766d4c0acecd5e0c66ce2db8242ae08c` |
| `mutation-check-stage2a.mjs` | `b0cd97b781079da518548e4d3a95252b999e57aca5eb71309d95fb887ba940b0` |
| `mutations-stage2a-run1.json` | `1b0149d06827bfa6a38516820e64cea04fb57ba0b26c063391990e17bc693acb` |
| `mutations-stage2a.json` | `e891d8ab1d55342a6c01edb5d1dbdef0ad509a598bbd7674bf2caa5edb1f43f4` |
| `repro-r1.3.2-finding.json` | `c61e97220b4c167a2ad5a38459927fc9f36573a403248fd25139c555f2262424` |
| `repro-r1.3.2-finding.mjs` | `6b3b2dd96e3abd62f7b87177f36038beb92f24eb47d9803beae2d3d653dabe54` |
| `run-stage2a-verify.mjs` | `5c6a135f1372399bc9f6e4febcb4a6084e6793556eef224358ac7ee11187d68a` |
| `stage2a-r1.3.3.tap` | `4e2f4722ecd08021d406dd1f6acb425128509caa57dacd9642a065129eea2dcf` |
| `stage2a-windows-integration.test.mjs` | `4006d8382e9d006b55f30bddc796e8c3ad953dd4d3288ac97bd05b404b7077cd` |
| `verifier-gate.mjs` | `e06244c49b71d021626431344f4eb982c2664e731eed60b7293a5077106591a5` |
| `watchdog-r1.3.3.tap` | `2c5589dd360c57d4de2d75da3110db4cdc75ae8c6d9f162933da1efc5a8ee871` |
| `watchdog.test.mjs` | `c8dfaf962a40a49bea5c9133f9a2f2b2439b407b94e9592cf13b057aee1bfba0` |
| `verification.json` | `e73574e1df1e44f389d894065420ab791663524fb59d83fc412cc397959c359b` |

## Initial Verification History (Retained Honestly)

1. `S2A-01..09,11..17` passed `16/16` in `3.24 s` on the first run; all `44/44` mutation needles matched verbatim.
2. `task-7724` (`freeMiB: 762.3`): `watchdog-24` (`91.1 s`) and `stage2a-17` (`69.5 s`) passed; `confirmatory-47` timed out at `180 s` under low host RAM; `mutations-44` detected `43/44` (`0` syntax, `0` timeouts; retained as `mutations-stage2a-run1.json`, `1b0149d0...`). The lone survivor (`pp-ignore-contradictory-hparentpin`) was defense-in-depth (still rejected by Clean Case 1's zero-handle check). Added explicit `/CONTRADICTORY_HANDLE_FOR_NON_DUPLICATED/` assertion in `S2A-17(b)` (`S2A-17` passed in `1.28 s`).
3. `task-7741` (final `run-stage2a-verify.mjs`, `freeMiB: 1,664.9`, `10m27s`, exit `0`): **`PASS_STAGE2A_R1_3_3_SOURCE_ONLY_INACTIVE`**, `47/47` (`119.8 s`), `24/24` (`96.2 s`), `17/17` (`71.7 s`), `44/44 BEHAVIORAL`, before/after baselines `PASS`.

## Remaining Gaps Before Any Live Execution

- **`liveOsEnforcement: UNVERIFIED`**: C# files have not been compiled with pinned .NET 4.0 `csc.exe`, loaded, or exercised against real Windows Job Objects, `CreateFileW(FILE_SHARE_READ)`, or `DuplicateHandle`.
- **`liveProducerCompatibility: UNVERIFIED`**: Real V2 engine output remains unverified against P13/R1.3.3 schemas.
- **Stage 2B (separate authorization required)**: Compile and run bounded Windows OS qualification (`W-Q1..W-Q25` V6 broker + `P-Q1..P-Q10` Win32 pin helper, `1` attempt each, `automaticRetry: false`).
- **Stage 3 (separate authorization required)**: Live V2 producer smoke check (`E-Q1..E-Q3`).
- **Stage 4 (separate authorization required)**: Freeze a fresh inactive confirmatory packet replacing blocked P12.
