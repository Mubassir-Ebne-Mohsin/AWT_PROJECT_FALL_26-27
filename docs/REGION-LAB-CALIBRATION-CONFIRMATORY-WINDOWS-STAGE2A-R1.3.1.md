# Region Lab Confirmatory — Windows Integration Stage 2A R1.3.1 (Source-Only, Inactive)

**Honest Status:** `PARTIAL_HOST_LOAD_CONFIRMATORY_TIMEOUT`
**`verification.json` `overallVerdict`:** `FAIL_STAGE2A_R1_3_1` (solely because `confirmatory-47` hit `ETIMEDOUT` at `180,033.705 ms` under `800–1,063 MiB` free host RAM; the unchanged `180,000 ms` limit was NOT raised)
**Verified at:** `2026-12-29T07:32:00.858Z`
**Design R10 SHA-256:** `d84e6ad18a89332e9885a51a86fea09bed28895a6c51a1dbaba243c725a9e23b`
**Frozen R1.3 `verification.json` SHA-256:** `56823bf2406a01a6e157c38b96816485e7d7775999e1884b9aa628e03c4d71d0`
**Candidate namespace:** `calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.1/`
**Audit directory:** `docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.1/`
**Verification JSON SHA-256:** `e1f543673f0803008e2af3342f31b4ddb85dce7fb2186a6e46c98846d7ec33ca`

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

## Codex R1.3 Findings Reproduced & Fixed

All 5 sub-cases across the 4 findings reproduced pre-fix against untouched R1.3 (`repro-r1.3-findings.json`, `830537580ec772cc60d59046948aedc35699dcffedfd2cbab7e7be95cea1268c`, `allReproduced: true`):

| Finding | Pre-fix R1.3 Reproduction | R1.3.1 Correction |
|---|---|---|
| **Finding 1a — Omitted limits resumed** | `openSuspended` omitted `limits`; R1.3 defaulted expected limits and resumed (`resumeCalls: 1`, `ok: true`) | `windows-v6-broker-port.mjs` passes `limits: ready?.limits ?? null` verbatim (no default fallback) and exports `validateV6LimitsStrict(limits)`; `S2A-11` rejects omitted/null/partial limits before `resume()` (`resumeCalls: 0`, `JOB_LIMITS_INVALID`, `studyLockRetained: true`) |
| **Finding 1b — Invalid peak memory allowed** | `snapshot` with omitted `peakJobCommitBytes`, `"bad"`, and `peakCommitOk: false` all returned `ok: true`, `eligibleForContinuation: true` | `windows-v6-broker-port.mjs` exports `validatePeakCommitSnapshot(snap)` requiring safe integer `0 <= peakJobCommitBytes <= 201326592` AND `peakCommitOk === true`; `parent-watchdog.mjs` `C3` independently re-checks both (`CLEANUP_PEAK_COMMIT_INVALID`); `S2A-11` covers both layers |
| **Finding 2 — Unverified remote binding passed** | `port.verify()` returned `true` when `verifyBindings` was absent, returned `undefined`, or returned `{ event: "verify_bindings_result", verified: false, ... }` | `V6WatchdogBroker.cs` computes actual disk SHA-256 for DLL, node, and power helper and emits all three hashes; `windows-v6-broker-port.mjs` requires explicit `{ event: "verify_bindings_result", token, verified: true, dllSha256, nodeSha256, powerHelperSha256 }` at `PRE_LAUNCH` and `POST_CLEANUP` (allowing `POST_FAILURE` only when broker is explicitly confirmed exited); `S2A-12` verifies 9 bad cases at both phases |
| **Finding 3 — Pin bridge mismatch & unverified release** | `check` accepted wrong `pinId`; `release` accepted missing or `false` `parentHandleClosed` | `Win32CollectionPinHelper.cs` validates `pinId` on `Check`/`Release`, defaults `dupClosed = false`/`pinClosed = false`, reports `helperHandleClosed`, and sets `ShouldExit = true` after verified dual-handle close; `windows-pin-provider.mjs` parses raw NDJSON strings, matches every field on `check`, and requires `pinId` + `parentHandleClosed === true` + `helperHandleClosed === true` on `release`; `S2A-13` proves lock retention & `manualAuditRequired: true` in `runConfirmatoryPhysicalBatch` |
| **Finding 4 — C# `event: "exit"` & post-release broker exit** | Valid C#-shaped `{ event: "exit", ... }` rejected as `WORKER_EXIT_UNVERIFIED` | `windows-v6-broker-port.mjs` exports `translateBrokerEventForWatchdog()` (translating C# `event` -> watchdog `kind`, rejecting conflicts, honoring `frameError`) and `shutdownBroker()`; `parent-watchdog.mjs` normalizes `event`/`kind` and calls `shutdownBroker()` inside `F1` on clean runs; `V6WatchdogBroker.cs` adds `shutdown` command + `!session.ShutdownRequested` loop exit; `S2A-14` runs the full C# NDJSON wire flow |

Exactly **6** files differ from frozen R1.3 (`confirmatory.test.mjs` import retarget only, plus the **5** source files above). The other **8** runtime modules (`contract.mjs`, `engine-adapter.mjs`, `evaluator.mjs`, `planner.mjs`, `pooled-fit.mjs`, `runner.mjs`, `storage-store.mjs`, `v6-host-adapter.mjs`) are byte-for-byte identical to R1.3.

## Verification Results (Unchanged `180/30/120 s` / `256 MiB` / Concurrency `1`)

| Check | Result | Detail / Timing |
|---|---|---|
| Module isolation (`r1.2..r1.2.3`, `r1.3/`) | **`ok`** (`18/18`, `0` violations) | Excludes `run-stage2a-verify.mjs` and `repro-r1.3-findings.mjs` |
| Pre-fix reproduction (`repro-r1.3-findings.json`) | **`allReproduced: true`** | 5/5 finding keys reproduced on untouched R1.3 |
| Syntax checks (`node --check`) | **`20/20` pass, `0` fail** | `<= 30,000 ms` |
| `watchdog-24` (`watchdog-r1.3.1.tap`) | **`24/24 PASS`** | `93,351.839 ms` (`53,684 ms` in `task-7525`, `78,621 ms` in `task-7544`; `<= 180,000 ms`) |
| `stage2a-14` (`stage2a-r1.3.1.tap`) | **`14/14 PASS`** | `75,556.871 ms` (`46,665 ms` in `task-7525`, `59,014 ms` in `task-7544`; `<= 180,000 ms`) |
| `mutations-34` (`mutations-stage2a.json`) | **`34/34 BEHAVIORAL`** | `61,938.35 ms` baseline; `0` survivors, `0` syntax, `0` timeouts |
| `confirmatory-47` (`confirmatory-r1.3.1.tap`) | **`PARTIAL / HOST-LOAD ETIMEDOUT`** | Passed **`47/47` in `159,553.6 ms <= 180,000 ms`** in `task-7525` on identical source; timed out at `180,034.1 ms` (`task-7544`, `829.6 MiB` free), `180,033.7 ms` (`task-7551`, `1,063.3 MiB` free), and standalone `180,058.5 ms` (`task-7566`, `813.6 MiB` free) |
| Before/after preservation baselines | **`PASS`** | Frozen R1.3 (all 14 files + `verification.json` `56823bf2...` + report `80ec1034...`), Design R10 & R1..R9, R1.2.3, `OwnedHostTreeV6.cs`, V6 DLL (`dc936f93...`), frozen P12 (`a72af3d5...`, `37` pins, `6` inactive templates, `0` authorized), `14` archives (`365` files), `599` protected, `21` V9 pins, `912` records, `empirical-analysis.json`, slot-3 absent, confirmatory `verify-design.mjs` `27/27` & `45/45` |

> [!NOTE]
> `watchdog-24` duration climbed monotonically across consecutive runs on this 8 GB host (`53.7 s` → `78.6 s` → `93.4 s`), and `stage2a-14` climbed (`46.7 s` → `59.0 s` → `75.6 s`), reflecting transient host memory/CPU contention (`790–1,132 MiB` free RAM). The `180,000 ms` ceiling was strictly preserved. Re-run once free RAM clears (~1.5+ GiB):
> ```powershell
> node --max-old-space-size=256 docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.1/run-stage2a-verify.mjs
> ```

## Candidate Source Hashes (`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.1/`)

| File | SHA-256 | vs R1.3 |
|---|---|---|
| `confirmatory.test.mjs` | `b26f9943e88c9a3b5109a058a60994218f0eba35e5b63842d68b19f6e20a6332` | Import retarget only |
| `contract.mjs` | `61be234cff77fa7f7c21d33a6dcd89ed18e10e4db04766502ea77a6770b0e56e` | Identical |
| `engine-adapter.mjs` | `5d0b79981620f52662e7055e4ed906dd9db2b74cc8cbe384ad2ebba6199c3449` | Identical |
| `evaluator.mjs` | `8d139610dfc083f3df5a03b9231394f3aa7e69ca8acce12ff23b9d666f97b32d` | Identical |
| `parent-watchdog.mjs` | `dc513732ad2dcf6633ddb69e144f7b2fa1c58ff8c4c64945802855efbae2b02d` | Modified |
| `planner.mjs` | `15c6cfe0facc5ac5246cfd72b6503a54cfb248dd84a666f4607c341216d82652` | Identical |
| `pooled-fit.mjs` | `ee72f3f28c277876ef4d2903b5df9f562647482fae7efca4ee66cd32f5f0571d` | Identical |
| `runner.mjs` | `078fa310776ea21e58084c57152b3ac169fb0cff900291a15c0db9a869ac9a00` | Identical |
| `storage-store.mjs` | `2bed1c9f6c50e47d8a36ed9454432ea390ddcb979b92ceeadccb2323f85aa89c` | Identical |
| `v6-host-adapter.mjs` | `485952977ea98022cd45d9a101dd867269b2cc85ac2431d92c5c524e21e0dfda` | Identical |
| `windows-pin-provider.mjs` | `429bb1625efdedc1ed781a8d36c9c7af9414806cd81e589d2ddb088796c54125` | Modified |
| `windows-v6-broker-port.mjs` | `b456af7e715335a0c2577d1b53b6ccec4adfd4722c216a63d1ce77ae9047676d` | Modified |
| `native/V6WatchdogBroker.cs` | `73b26b52cf545762d2794d5f8eeacbb8fa056ec43f3b0faf26329874b6d105aa` | Modified |
| `native/Win32CollectionPinHelper.cs` | `5d622589b433272c128b5c6a28ce162454ea457833e96ed2bed68ba55d57bc8e` | Modified |

## Audit Artifact Hashes (`docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.1/`)

| File | SHA-256 |
|---|---|
| `confirmatory-r1.3.1.tap` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` (empty — SIGTERM on `ETIMEDOUT`) |
| `fault-matrix.mjs` | `fa909b6039996abcdb90d05999fdf41b21c1fd3d808ffe8e07506b65afc80fbf` |
| `fixtures.mjs` | `bfe0983209a58c3ea9aa8d6169db8ecf180e3ddf72441ec7f572d4f112dd6ac3` |
| `mutation-check-stage2a.mjs` | `3b5403ecbd9a7cb00c578b8fd06f5938e656d05b6fc35fc18b585a5e017f179e` |
| `mutations-stage2a.json` | `dd51f032eebde66f6eebf3cd6fa4adfe6e666098e748e0bbfdad3ff58e31149c` |
| `repro-r1.3-findings.json` | `830537580ec772cc60d59046948aedc35699dcffedfd2cbab7e7be95cea1268c` |
| `repro-r1.3-findings.mjs` | `79b290856bd8e3dd91aba091929cb4981adb56fd4b2dee44c3ce732a593ae991` |
| `run-stage2a-verify.mjs` | `0dcf414c036302db31cf75ebf2031b447ca8d962f6f3662c0ebda453e202c18f` |
| `stage2a-r1.3.1.tap` | `0b135cb2d963031f202fe214f62208cdfd1301d3599a20eb3aa25fe4bc5d35e8` |
| `stage2a-windows-integration.test.mjs` | `bfb0a47c7a5f50dfe6d8e453aa6831d0c79a2e4c4caed9ef8118d93442db15cc` |
| `verification-run1.json` | `45b32c4f3fac325bc519452d230250315935e917cbb40e4fc9b0e5387cbf41ad` |
| `verifier-gate.mjs` | `e06244c49b71d021626431344f4eb982c2664e731eed60b7293a5077106591a5` |
| `watchdog-r1.3.1.tap` | `b7de7045ce2061c9faabbe53ffee46a3d38e74b20d4f97156bc2fa078574a715` |
| `watchdog.test.mjs` | `c2d8df94c1d8766829130e63d8e344d36b86fe6566505561cdda5ee929f1a384` |
| `verification.json` | `e1f543673f0803008e2af3342f31b4ddb85dce7fb2186a6e46c98846d7ec33ca` |

*(Note: the initial standalone `repro-r1.3-findings.mjs` execution printed SHA-256 `1a405d26...` before `run-stage2a-verify.mjs` re-executed it with an updated `executedAt` timestamp producing `83053758...`; identical `allReproduced: true` and all 5 findings.)*

## Initial Test & Mutation History (Retained Honestly)

1. Initial fast check `S2A-01..09,11..14`: `11/13` pass (`S2A-11..14` all passed first try; fixed `S2A-08` `failDuplicateHandle` mock missing `pinId` and `S2A-07` `btExited` mock needing `markExitedOnRelease: true`; updated `S2A-10` timeout test to expect `getKillCalls() === 1` and `getShutdownCalls() === 0`). Rerun passed `13/13` in `882 ms`.
2. `task-7525` (`run-stage2a-verify.mjs`): `repro` PASS, syntax `20/20`, `confirmatory-47` **`47/47 PASS` (`159,553.6 ms`)**, `watchdog-24` **`24/24 PASS` (`53,684.2 ms`)**, `stage2a-14` **`14/14 PASS` (`46,665.1 ms`)**; `mutations-34` hit `600 s` outer timeout.
3. `task-7535` (8 s mutant diagnostic): isolated 5 slow/surviving mutants (`pw-skip-c3-peak-commit-check`, `bp-default-omitted-limits`, `bp-allow-absent-remote-verify`, `bp-ignore-verify-bindings-false`, `cs-pin-default-dup-closed-true`). Added `settled` + exit-drive guards in `S2A-11`/`S2A-12`, raw-port defense-in-depth test in `S2A-11`, and `bool dupClosed = false;` / `bool pinClosed = false;` assertions in `S2A-09`. Rerun of `S2A-01..09,11..14` passed `13/13` in `1.17 s`.
4. `task-7544` (`verification-run1.json`, `45b32c4f...`, `freeMiB: 829.6`): `repro`, isolation, syntax, `watchdog-24` (`78.6 s`), `stage2a-14` (`59.0 s`), **`mutations-34` (`34/34 BEHAVIORAL`, baseline `60.3 s`)**, and before/after baselines passed; `confirmatory-47` timed out at `180,034.1 ms`.
5. `task-7551` (`verification.json`, `e1f54367...`, `freeMiB: 1,063.3`): same pass profile (`watchdog-24` `93.4 s`, `stage2a-14` `75.6 s`, **`mutations-34` `34/34 BEHAVIORAL`**, baseline `61.9 s`); `confirmatory-47` timed out at `180,033.7 ms` (SIGTERM, empty TAP).
6. `task-7566` (standalone `confirmatory-47` check, `freeMiB: 813.6`): timed out at `180,058.5 ms`.

## Remaining Gaps

- **Single clean `run-stage2a-verify.mjs` green pass** with `confirmatory-47 <= 180,000 ms` once host RAM pressure clears.
- **`liveOsEnforcement: UNVERIFIED`** (Stage 2B C# compilation with .NET 4.0 `csc.exe` + bounded OS qualification `W-Q1..W-Q25` / `P-Q1..P-Q10`, separate authorization required).
- **`liveProducerCompatibility: UNVERIFIED`** (Stage 3 live V2 producer smoke `E-Q1..E-Q3`, separate authorization required).
- **Fresh inactive confirmatory packet** (Stage 4, replacing blocked P12).
