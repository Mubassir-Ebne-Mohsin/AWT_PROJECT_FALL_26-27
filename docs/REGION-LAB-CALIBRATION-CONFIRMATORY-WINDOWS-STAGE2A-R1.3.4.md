# Region Lab Confirmatory — Windows Integration Stage 2A R1.3.4 (Source-Only, Inactive)

**Verdict:** `PASS_STAGE2A_R1_3_4_SOURCE_ONLY_INACTIVE`
**Verified at:** `2026-12-29T09:49:10.403Z`
**Design R10 SHA-256:** `d84e6ad18a89332e9885a51a86fea09bed28895a6c51a1dbaba243c725a9e23b`
**Frozen R1.3 `verification.json` SHA-256:** `56823bf2406a01a6e157c38b96816485e7d7775999e1884b9aa628e03c4d71d0`
**Frozen R1.3.1 `verification.json` SHA-256:** `e1f543673f0803008e2af3342f31b4ddb85dce7fb2186a6e46c98846d7ec33ca`
**Frozen R1.3.2 `verification.json` SHA-256:** `6be356a5a270a8a2d41ca405420374435d33f780b6e164ed4c136351e9564dc8`
**Frozen R1.3.3 `verification.json` SHA-256:** `e73574e1df1e44f389d894065420ab791663524fb59d83fc412cc397959c359b`
**Candidate namespace:** `calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.4/`
**Audit directory:** `docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.4/`
**Verification JSON SHA-256:** `9141e44fdb4d2087e6457f4fdac88c1a1f227306c65b1bf1bafc688f1c6d3a6d`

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

## Root Cause & Four Original Reproductions

**Root cause in frozen R1.3.3:** `windows-pin-provider.mjs` performed four separate ad-hoc inline checks. Explicit `handleStateUncertain: true` and contradictory duplication flags (`duplicatedIntoParent: false` with `duplicatesHandleIntoParent: true`) were examined only inside `acquireReadPin()`'s failure `catch`, never on successful-looking acquisition, `assertPinIntact()`, normal `release()`, or acquisition-recovery `release()`. Clean Case 1 also omitted `parentHandleClosed === true` and `hParentPin === 0` positive checks, allowing `parentHandleClosed: false` to pass as `NEVER_DUPLICATED_VERIFIED_CLEAN`.

All seven sub-cases across all four findings reproduced pre-fix against untouched frozen R1.3.3 (`repro-r1.3.3-findings.json`, SHA-256 `81a962d3501b72ccff9ecadaf82d7e616830fb9076f8aa24c95ffa688e9d84ef`, `allReproduced: true`):

| Sub-case | Fault injected on untouched R1.3.3 | Observed pre-fix outcome |
|---|---|---|
| `F1a_acquire_success_handleStateUncertain` | Valid acquire + `handleStateUncertain: true` | `VERIFIED_COMPLETED`, raw deleted, lock released, `forceKilled: false` |
| `F1b_acquire_success_conflictingDupFlags` | Valid acquire + `duplicatedIntoParent: false, duplicatesHandleIntoParent: true` | `VERIFIED_COMPLETED`, raw deleted, lock released, `forceKilled: false` |
| `F2a_check_handleStateUncertain` | Check #2 (`IMMEDIATELY_BEFORE_UNLINK`) + `handleStateUncertain: true` | `VERIFIED_COMPLETED`, raw deleted, lock released |
| `F2b_check_conflictingDupFlags` | Check #2 (`IMMEDIATELY_BEFORE_UNLINK`) + `duplicatedIntoParent: false, duplicatesHandleIntoParent: true` | `VERIFIED_COMPLETED`, raw deleted, lock released |
| `F3_contradictory_never_duplicated_rejection` | Exact `{ ok: false, duplicatedIntoParent: false, hParentPin: 0, parentHandleClosed: false, helperHandleClosed: true }` | `PIN_ACQUIRE_REJECTED_CLEAN_RECOVERY`, `manualAuditRequired: false`, `forceKilled: false`, lock released |
| `F4a_normal_release_handleStateUncertain` | Normal release + `handleStateUncertain: true` (both close flags `true`) | `VERIFIED_COMPLETED`, `manualAuditRequired: false`, `pinReleaseFailed: false`, lock released |
| `F4b_recovery_release_handleStateUncertain` | `dev` mismatch after dup + recovery release + `handleStateUncertain: true` | `PIN_ACQUIRE_REJECTED_CLEAN_RECOVERY`, `manualAuditRequired: false`, `forceKilled: false`, lock released |

## Finding-to-Code, Regression & Behavioral Mutation Mapping

One centralized fail-closed policy in `windows-pin-provider.mjs` (`inspectReplyConsistency` invoked first by `validateAcquireSuccessReply`, `validateCheckReply`, `classifyAcquireFailureReply`, and `validateReleaseReply`, plus latched `releaseUncertain` and `safeErrorMessage`), aligned with `native/Win32CollectionPinHelper.cs`, `storage-store.mjs`, and `runner.mjs`:

| Finding | Corrected code | Regression tests | Key behavioral mutations (`56/56`) |
|---|---|---|---|
| **Finding 1** (Contradictory successful acquisition) | `inspectReplyConsistency` + `validateAcquireSuccessReply` run before returning any pin; `safeErrorMessage` guards hostile errors | `S2A-18` (valid control, `f1a-unc`, `f1b-conflict`, typed proof fields, `badDevType` clean recovery) | `pp-accept-uncertain-acquire-success`, `pp-accept-conflicting-dup-acquire-success` |
| **Finding 2** (Contradictory integrity check) | `inspectReplyConsistency` + `validateCheckReply` enforce protection/identity at all stages; `storage-store.mjs` throws `COLLECTION_PIN_INTACT_CHECK_UNCERTAIN`, sets `PRE_UNLINK_PIN_UNCERTAIN_RAW_PRESERVED`, preserves raw stdout/hash & reservation, retains lock, force-kills helper | `S2A-19` (`AFTER_OPEN` & `IMMEDIATELY_BEFORE_UNLINK` × 4 faults + `AFTER_UNLINK` preserving `rawDeleted: true`) | `pp-ignore-uncertain-assert-pin-intact`, `pp-ignore-conflicting-dup-pre-unlink-check`, `ss-permit-unlink-after-uncertain-precheck` |
| **Finding 3** (Contradictory clean rejection) | `inspectReplyConsistency` rejects `ok === false && duplicatedIntoParent === false && parentHandleClosed === false`; Clean Case 1 requires `hParentPin === 0`, `parentHandleClosed === true`, `helperHandleClosed === true`; C# emits `duplicatedIntoParent`/`handleStateUncertain` | `S2A-18` (`f3-exact`, missing/null/malformed proof fields, clean never-dup & rollback), `S2A-17(b)` (`rollbackParentMissing`), `S2A-09`, `S2A-21` | `pp-accept-parent-closed-false-never-dup`, `pp-allow-missing-closure-proof-never-dup`, `pp-ignore-helper-rollback-parent-false`, `pp-accept-generic-ok-false-no-proof` |
| **Finding 4** (Contradictory normal & recovery release) | Shared `validateReleaseReply` runs `inspectReplyConsistency`, requires exact `pinId`, `ok`, `released`, dual close flags, no active handle, no `intact: true`; `release()` latches `releaseUncertain` and closes local `fd` before setting `released = true` | `S2A-20` (`f4a-norm-rel`, `f4b-rec-rel`, IPC faults, combined hostile-error failure, repeated release), `S2A-21` (C# `CLOSE_HANDLE_FAILED` & outer catch) | `pp-ignore-uncertain-normal-release`, `pp-ignore-uncertain-recovery-release`, `ss-drop-manual-audit-on-pin-uncertain`, `rn-release-lock-on-uncertain-acquire`, `rn-allow-continuation-on-uncertain-closure` |

## Verification Results (Single Clean Run, Unchanged `180/30/120 s` / `256 MiB` / Concurrency `1`)

| Check | Result | Timing / Limit |
|---|---|---|
| Module isolation (`r1.2..r1.2.3`, `r1.3/`, `r1.3.1/`, `r1.3.2/`, `r1.3.3/`) | **`ok`** (`18/18` files, `0` violations) | Excludes `run-stage2a-verify.mjs`, `repro-r1.3.3-findings.mjs` |
| Pre-fix reproduction (`repro-r1.3.3-findings.json`) | **`allReproduced: true`** | `7/7` sub-cases across Findings 1–4 reproduced on untouched R1.3.3 |
| Syntax checks (`node --check`) | **`20/20` pass, `0` fail** | `<= 30,000 ms` |
| `confirmatory-47` (`confirmatory-r1.3.4.tap`) | **`47/47 PASS`** | `122,000.974 ms` parent / `121,911.4538 ms` TAP (`<= 180,000 ms`) |
| `watchdog-24` (`watchdog-r1.3.4.tap`) | **`24/24 PASS`** | `56,720.196 ms` parent / `56,617.0651 ms` TAP (`<= 180,000 ms`) |
| `stage2a-21` (`stage2a-r1.3.4.tap`) | **`21/21 PASS`** | `51,468.156 ms` parent / `51,395.0259 ms` TAP (`<= 180,000 ms`) |
| `mutations-56` (`mutations-stage2a.json`) | **`56/56 BEHAVIORAL`** | `50,170.23 ms` baseline; `0` survivors, `0` syntax, `0` timeouts |
| Host readiness at verify | `freeMiB: 1006.1` / `totalMiB: 7916.1`, `12` CPUs | `2026-12-29T09:35:50.416Z` |
| Before/after preservation baselines | **`PASS`** (`beforeBaseline.ok: true`, `afterBaseline.ok: true`) | Frozen R1.3, R1.3.1, R1.3.2, R1.3.3 (`14` candidate + `14` audit artifacts), Design R10 & R1..R9, R1.2.3, `OwnedHostTreeV6.cs`, V6 DLL (`dc936f93...`), frozen P12 (`a72af3d5...`, `37` pins, `6` inactive templates, `0` authorized), `14` archives (`365` files), `599` protected, `21` V9 pins, `912` records, `empirical-analysis.json`, slot-3 absent, confirmatory `verify-design.mjs` `27/27` & `45/45` |

## Candidate Source Hashes (`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.4/`)

| File | SHA-256 | vs R1.3.3 |
|---|---|---|
| `confirmatory.test.mjs` | `d288b3c2f75bcf806ca0a4361bc3945857c71149d20428c0b506e027350c5822` | Import retarget only |
| `contract.mjs` | `61be234cff77fa7f7c21d33a6dcd89ed18e10e4db04766502ea77a6770b0e56e` | Identical |
| `engine-adapter.mjs` | `5d0b79981620f52662e7055e4ed906dd9db2b74cc8cbe384ad2ebba6199c3449` | Identical |
| `evaluator.mjs` | `8d139610dfc083f3df5a03b9231394f3aa7e69ca8acce12ff23b9d666f97b32d` | Identical |
| `parent-watchdog.mjs` | `1cb5b4fd873b9774a2491c15eb219dce1d8741b36d181be69bff59eb04608d7f` | Identical |
| `planner.mjs` | `15c6cfe0facc5ac5246cfd72b6503a54cfb248dd84a666f4607c341216d82652` | Identical |
| `pooled-fit.mjs` | `ee72f3f28c277876ef4d2903b5df9f562647482fae7efca4ee66cd32f5f0571d` | Identical |
| `runner.mjs` | `8f34bbdd3b9806dc33ed0cad0a06c28483aeaf50d9a773dd02ef74d8f512e86d` | Modified |
| `storage-store.mjs` | `7d21dbf11bdf30b576633c6a7f049949ca721edc6e56b30dc6bf32f8d3c8c1a1` | Modified |
| `v6-host-adapter.mjs` | `485952977ea98022cd45d9a101dd867269b2cc85ac2431d92c5c524e21e0dfda` | Identical |
| `windows-pin-provider.mjs` | `e34db5ec99786881ad96ed4d4ec1cb721aa4c5edf265c87489318b8b764920d8` | Modified |
| `windows-v6-broker-port.mjs` | `60fa88a662b99f695833e71d8a6d4f5672e90aa60dc783b8a900bccd1b44540e` | Identical |
| `native/V6WatchdogBroker.cs` | `73b26b52cf545762d2794d5f8eeacbb8fa056ec43f3b0faf26329874b6d105aa` | Identical |
| `native/Win32CollectionPinHelper.cs` | `2c11890af33b137c9c7954a5cff26caf7c35253e6366696a2603317a45303e14` | Modified |

## Audit Artifact Hashes (`docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.4/`)

| File | SHA-256 |
|---|---|
| `confirmatory-r1.3.4.tap` | `fbbf25ecfbb72dcab9bdc8fd268a665aa10f73288eacd8992a72f487ed0ceddb` |
| `fault-matrix.mjs` | `be82bcea37eebc7d6149d0d22144497ebf5a291fc8260cb84fcd6d8a8c1a2d93` |
| `fixtures.mjs` | `87e9b89a0f922d015576aa63dfc58de7ecee36916591abad70f4448185ff28de` |
| `mutation-check-stage2a.mjs` | `db054a6a2ea5010bdd43f824b39097b27d3633db04259c87d4e70669663116e4` |
| `mutations-stage2a-run1.json` | `692055262ec711122435419ce0195fc532998177e8e9c8b24142f98b0b310ed3` |
| `mutations-stage2a.json` | `5dd44f63bba8d2a1b462beace87409666507f2659b5f73019f7cf479b16d67d3` |
| `repro-r1.3.3-findings.json` | `81a962d3501b72ccff9ecadaf82d7e616830fb9076f8aa24c95ffa688e9d84ef` |
| `repro-r1.3.3-findings.mjs` | `e654405b2d185f83e67615d137480cd6d4987b0feb245dfc8290b9fad8bb3021` |
| `run-stage2a-verify.mjs` | `5328892740075cc8532e15f0da8ca39e8be8f6797f98a3e4b0e0a9923e2e533b` |
| `stage2a-r1.3.4.tap` | `a72501c9a89257dbae00a7f14aa5ff7285714e3481a3207feb626b90b9d1cbdb` |
| `stage2a-windows-integration.test.mjs` | `f575a0123cfa994927ec65914763f30b7c0c727bd42a5256fd965c06fe713018` |
| `verifier-gate.mjs` | `e06244c49b71d021626431344f4eb982c2664e731eed60b7293a5077106591a5` |
| `watchdog-r1.3.4.tap` | `46bb996b060a9269ee254106e76085f10bf7586fef4cb060067c15df12b62c56` |
| `watchdog.test.mjs` | `539f9bfd17cd868bc66d42b1fb0f28dc631968fdda9f1a94aaed8ed4803b1c65` |
| `verification.json` | `9141e44fdb4d2087e6457f4fdac88c1a1f227306c65b1bf1bafc688f1c6d3a6d` |

## Initial / Superseded Verification History (Retained Honestly)

1. Initial fast `S2A-01..09,11..21` run passed `19/20`; `S2A-18` `badDevType` triggered valid Recovery Case 3 (`PIN_PAIRED_FD_IDENTITY_MISMATCH` -> verified clean `release` -> `PIN_ACQUIRE_REJECTED_CLEAN_RECOVERY`) instead of uncertainty. Updated `S2A-18` to explicitly verify that clean recovery contract (preserving zero production weakening); `S2A-18` passed.
2. Initial 56-mutation run (`task-7854`, `9m13s`, `50,132.43 ms` baseline) scored `54/56 BEHAVIORAL` (`0` syntax, `0` timeouts; retained as `mutations-stage2a-run1.json`, `692055262ec711122435419ce0195fc532998177e8e9c8b24142f98b0b310ed3`). Both survivors were defense-in-depth behind `inspectReplyConsistency`:
   - `pp-ignore-helper-rollback-parent-false`: added `rollbackParentMissing` (missing `parentHandleClosed`, distinct from explicit `false`) to `S2A-17(b)`.
   - `pp-accept-conflicting-dup-acquire-success`: tightened `S2A-18(3)` to assert `/PIN_ACQUIRE_CONTRADICTORY:CONTRADICTORY_DUPLICATION_FLAGS/` (proving `validateAcquireSuccessReply` rejects before recovery).
3. Final master verifier run (`task-7875`, `13m21s`, exit `0`, `freeMiB: 1006.1`): **`PASS_STAGE2A_R1_3_4_SOURCE_ONLY_INACTIVE`**, `47/47` (`122.0 s`), `24/24` (`56.7 s`), `21/21` (`51.5 s`), `56/56 BEHAVIORAL`, before/after baselines `PASS`.

## Adversarial Self-Review (`acquire -> check -> unlink -> release -> recovery -> lock-retention`)

- **Coercion / missing proof:** `inspectReplyConsistency` enforces strict `boolean` typing on all 10 optional boolean fields and `handleStateUncertain`, non-negative safe integer on `hParentPin`, positive safe integer on acquisition, and `/^\d+$/` (or non-negative safe integer/bigint) on `dev`/`ino`/`size`.
- **Acquire -> check -> unlink ordering:** `acquireReadPin` validates consistency before returning any pin; `assertPinIntact` runs consistency + protection + identity checks at `AFTER_OPEN` and `IMMEDIATELY_BEFORE_UNLINK` before `unlinkSync`, preserving raw stdout + SHA-256 + reservation when uncertain pre-unlink.
- **Post-unlink classification:** `AFTER_UNLINK` uncertainty accurately reports `rawDeleted: true` and `POST_UNLINK_PIN_BREACHED_RAW_DELETED` (or `POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED` for helper unavailability) while propagating `pinHandleClosureUncertain`, `pinReleaseFailed`, `manualAuditRequired`, and retaining `study.lock.json`.
- **Release & repeated release:** Both normal `release()` and recovery `release` share `validateReleaseReply`; `release()` closes the local `fd` before setting `released = true` and latches `releaseUncertain` so repeated calls never flip an uncertain release to success.
- **Hostile errors & force-kill:** `safeErrorMessage` / `safeErrText` guard hostile `.message` getters across bridge and storage paths; `forceKillHelper()` runs best-effort even if `release()` succeeds after a pre-unlink uncertain check, without clearing `pinHandleClosureUncertain`/`pinReleaseFailed`/`manualAuditRequired`.
- **Remaining noted assumption / unresolved gaps:**
  - `Win32CollectionPinHelper.cs` enforces a single-pin session lifecycle (`PIN_ALREADY_ACTIVE` if a helper were ever reused for a second `acquire`). This matches the intended one-pin-per-helper-process Stage 2B lifecycle and is unchanged from R1.3.3.
  - **`liveOsEnforcement: UNVERIFIED`**: C# sources have not been compiled with pinned .NET 4.0 `csc.exe`, loaded, or tested against real Windows Job Objects, `CreateFileW(FILE_SHARE_READ)`, or `DuplicateHandle`.
  - **`liveProducerCompatibility: UNVERIFIED`**: Real V2 engine output remains unverified against P13/R1.3.4 schemas.
  - **Stage 2B / 3 / 4 (separate explicit authorization required)**: C# compilation & bounded OS qualification (`1` attempt per helper, `automaticRetry: false`), live V2 producer smoke check, and a fresh inactive confirmatory packet replacing blocked P12.
