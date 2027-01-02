# Region Lab Confirmatory — `confirmatory-r3` Physical Phase Completion (`26/26`) & Stage 5C Offline-Slot Runner R1 (Source-Only, Inactive)

**Date:** 2026-12-30  
**Verdict:** `PASS_STAGE5C_OFFLINE_R1_OFFLINE_VERIFIED` (`runnerActive: false`, `liveExecutionAuthorized: false`, `qualificationGapsOpen: true`)  
**Calibration Verdict:** **PENDING** (`numericalAccepted: false`, `productionCalibrated: false`, `releaseAccepted: false`, `0/252` offline predictions executed)

## 1. Verified `confirmatory-r3` Physical-Phase Evidence Chain (`26/26`)

Read-only verification against [confirmatory-r3](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1.2-live/runs/confirmatory-r3/) and [exec-r3-p14](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r3-p14/):

- **Design SHA-256:** `a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac`
- **Packet P14 SHA-256:** `8e755d51f9c9f36f131c894cb2350ba30cfd77c84722d30549406dec7ee42db0`
- **Receipts (`approval.confirmatory.json`):** `b1cfef52fc1de1ed84fe4928ed68d7356adf1f2aeed60ac45ebd58d50a31f4ff` (`authorizedBatches: ["fit-1","fit-2","heldout-1","heldout-2","heldout-3"]`, `attemptsAuthorized: 5`, `authorizedPhysicalCaptures: 26`, `authorizedOfflinePredictions: 0`)
- **Capture / monitor pairs:** `26/26` matched (`tmp-stdout: []`, `stage5a-scratch: []`, `records: []`, `admitted: []`, `study.lock.json` absent)
- **Study integrity:** `store.verifyStudyIntegrity()` PASS (`totalBytes: 24,952,969 B` = `23.80 MiB`, `uncertainRawReservedBytes: 0`; `heldout-3` summary `chargedStudyBytes: 24,943,567 B`)
- **Storage admission (for 2 offline slots / 252 records):** `admitted: true`, `projectedPeakBytes: 29,344,905 B` (`27.99 MiB`) vs `67,108,864 B` (`64.00 MiB`) cap (**`37,763,959 B` = `36.01 MiB` headroom**), `peakStep: offline-slot-meta-2`, `admissionHash: 807a21ed14a9f0a5e5c4595d9d433c3591b9f5433c98c8813173faa08f696ca0`
- **Locked `planIdentityHash`:** `4842ee883919a92289bea735b7459f488763ecd512d667489b66dbc6cfbd074e` (`aggregatePlanHash: aaec84b15926b247b837f9b0a2c02ded8589f9e7ae67b5b2154076c69c9a59b7`, `offlinePlan.planHash: 0ee18105527c34726e8eab1ced6f348d3bf39c129cb61ab651a430047afeca41`)
- **Final continuation proposal (`heldout-3 -> offline-1`):** `79a9eb022f7eb0c46242ddb50864dcda5e67859fa9669c88322712e032bf5d6d` (`authorized: false`, `ownerApproved: false`, `templateOnly: true`)
- **Inactive offline receipts:** `continuation.heldout-3-to-offline.json` (`c8db23487209e7293d803996234314dc63cea17c868296a2b824b24783f698b4`), `continuation.offline-1-to-offline-2.json` (`f3919618a68a177d08307ca46312d0079924fdfcbf82a099a2035d88a2ef1459`) — both `authorized: false`, `ownerApproved: false`, `templateOnly: true`.

| Batch | Status | Units | Attempt SHA-256 (prefix) | Grant SHA-256 (prefix) | Summary SHA-256 (prefix) | Observed Post-Ack (ms) | `planIdentityHash` |
|---|---|---:|---|---|---|---:|---|
| `fit-1` | `VERIFIED_COMPLETED` | 4/4 | `88abc3621f3e` | `1a0eb6c6a0a6` | `9a06eb0f6b1d` | 15.00 | `null` |
| `fit-2` | `VERIFIED_COMPLETED` | 4/4 | `eb0df34abda7` | `fb49d583f01b` | `92180e819235` | 16.38 | `null` |
| `heldout-1` | `VERIFIED_COMPLETED` | 6/6 | `04ea9a415fb7` | `42b19bc20ad4` | `94677b1b094b` | 19.23 | `4842ee88...` |
| `heldout-2` | `VERIFIED_COMPLETED` | 6/6 | `7a67dafa67a3` | `241a1c140f23` | `3a24f5456a5c` | 18.94 | `4842ee88...` |
| `heldout-3` | `VERIFIED_COMPLETED` | 6/6 | `9f32e4a43bd0` | `fdb7465774b6` | `21f71be40330` | 20.38 | `4842ee88...` |

### Reconstructed 6-Fit Identities (`fitEvidenceHash: 597cd272638e458f5fad9f93fe2b38ffb1ec48e5af9930dd3e08b45ae6bc8461`)

| Key | SHA-256 | Notes |
|---|---|---|
| `fit-1x-seg1\|C` | `3c599f0c5abb1c5a4ccb0a891ecf3a3d94bfd82f4afd7ddae40a8c239547bc2b` | Ablation tier |
| `fit-2x-seg1-2\|C` | `faf920bc3d5da4645d6cf86812b08bc46bb35d5e224524c4a5306e93dafd39a9` | Ablation tier |
| `fit-4x-pooled\|C` | `dbfaf3fdbc3c87b1ad39e860549e9659f05f54831b90b72835ad07ccf3691b47` | Primary locked (`mean: 20.014 ms`, `totalMean: 25.024 ms`, `CV: 0.0026`) |
| `fit-1x-seg1\|V` | `6f192e58b3ae134e73eef5b4ea722756a90094be62220917472fe41e0d86f8ef` | Ablation tier |
| `fit-2x-seg1-2\|V` | `eff0821cf1371c7b8a3d0f43b7ffe31c3f892bbdc4d78eaa689078d45b845285` | Ablation tier |
| `fit-4x-pooled\|V` | `4eaa8114ba232592ce11633d68e24c7785cfc870df0e376758b694566769bf24` | Primary locked (`mean: 19.811 ms`, `totalMean: 24.819 ms`, `CV: 0.7610`) |

## 2. Guard Trace & Qualification Coverage

| Site | Guard | Behavior | Qualification Coverage |
|---|---|---|---|
| `r1.4/parent-watchdog.mjs:214-216` | `LIVE_WIN32_BROKER_UNQUALIFIED` | Checks `isWatchdogPortLiveQualified(port)` when `allowSyntheticForTestOnly !== true`. | **Covered (single-role only)** by Stage 2B Attempt #3 (`2213ed99...`, `v6-broker-qual-result.json` `1f623a32...`, `W-Q1..W-Q25` 25/25) + Stage 3 (`9f2e3005...`, `stage3-smoke-result.json` `1dd22c67...`, `E-Q1..E-Q3`) + Stage 4 `createLiveQualifiedWindowsV6BrokerPort`. |
| `r1.4/runner.mjs:2114-2118` | `LIVE_WIN32_BROKER_UNQUALIFIED` | `runWindowsSupervisedOfflineSlot` unconditionally throws when `isDryRunForTestOnly !== true` and hardcodes `allowSyntheticForTestOnly: true` on line `2129`. | Frozen R1.4 left **unmodified**; Stage 5C calls `observeWindowsBrokerRole({ allowSyntheticForTestOnly: false })` directly on live path without impersonating dry-run mode. |
| `r1.4/runner.mjs:1717` | `R12_LIVE_OFFLINE_DISABLED` | `offlineSteps` unconditionally enforces `check(isDryRunForTestOnly === true, 'R12_LIVE_OFFLINE_DISABLED')`. | Frozen R1.4 left **unmodified**; Stage 5C implements an isolated orchestrator directly over frozen R1.4 primitives and remains hard-blocked inactive while `GAP-5C-1..GAP-5C-4` stay open. |

### Open Blocking Qualification Gaps (`qualificationGapsOpen: true`)

- **`GAP-5C-1`:** `rho=0.80` `PeakJobCommitBytes` unverified inside `V6WatchdogBroker.exe` (`--max-old-space-size=128`). Stage 3 `E-Q3` tested only `V/0.20/D` (`164.60 MiB / 192 MiB`, `27.40 MiB` headroom); `rho=0.80` (~4x arrivals) has not been measured.
- **`GAP-5C-2`:** `stage5-offline-worker.mjs` (`5df25f1c...`) has no live V6 smoke yet (Stage 3 `E-Q3` ran `stage3-eq3-worker.mjs`), and its stdout JSON omits top-level `profileFitHash`/`rateAnchorFitHash` expected by frozen `r1.4/runner.mjs:1767-1778` (Stage 5C validates `record.fitHash` + envelope + `recordHash` and rejects any present mismatched top-level fields).
- **`GAP-5C-3`:** 252-role 2-slot wall-time budget risk under one cold `V6WatchdogBroker.exe` per role (`~1.77-2.5 s/role` => `~446-630 s` vs `2 x 225 s = 450 s` effective work window after `75 s` reserves).
- **`GAP-5C-4`:** Live during-slot host RAM (`>= 1,536 MiB`), AC (`Online`), and monitor gap (`<= 1,000 ms`) enforcement across a `300 s` multi-role offline slot under `V6WatchdogBroker.exe` has not yet been live-qualified.

## 3. Stage 5C R1 Verification Results

Verifier: [run-stage5c-r1-verify.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-stage5c-offline-r1/run-stage5c-r1-verify.mjs) (`--max-old-space-size=256`, `--test-concurrency=1`, unchanged `180/30/120 s` limits, `hostFreeMiBAtStart: 2,050.9 MiB`):

- **Syntax checks:** `5/5` `.mjs` PASS
- **Regression suite (`stage5c-offline-r1.tap`):** **`13/13 PASS`** (`148,057.092 ms <= 180,000 ms`, `0` fail/skip/todo)
- **Behavioral mutations (`mutations-stage5c-r1.json`):** **`24/24 BEHAVIORAL`** (`baselineElapsedMs: 145,148.7 ms <= 180,000 ms`, `totalWallMs: 330,896.3 ms`, `0` survivors, `0` non-behavioral). Initial `23/24` run (`s5c-run-skip-continuation-check` `TARGET_AMBIGUOUS_2`) retained as `mutations-stage5c-r1-run1.json`.
- **CLI fail-closed checks:** `--verify-only` PASS (`runnerActive: false`, `liveExecutionAuthorized: false`, `qualificationGapsOpen: true`, `offlineReceiptsInactive: true`, `livePathExecutes: false`); `--batch offline-1`, `--batch offline-2`, and `--batch fit-1` all exit `1` fail-closed; `runs/` absent.
- **Outside-sandbox read-only `--verify-only --manifest` (`C:\Users\mubas\stressforge-stage5-bin\staged-manifest.json`):**
  - Default P14 (`exec-r1-p14`): `ok: true`, `manifestVerified: true`, `nativeArtifactsVerified: 5`, `pinnedFilesVerified: 43`, `v2SourcesVerified: 2`, `offlineReceiptsInactive: true`, `livePathExecutes: false`.
  - R3 (`exec-r3-p14` + `confirmatory-r3`): `ok: true`, `manifestVerified: true`, `nativeArtifactsVerified: 5`, `pinnedFilesVerified: 43`, `v2SourcesVerified: 2`, `offlineReceiptsInactive: true`, `studyCheck.capturesCount: 26`, `studyCheck.monitorsCount: 26`, `studyCheck.storageAdmitted: true`, `headroomBytes: 37,763,959` (`36.01 MiB`), `livePathExecutes: false`.
- **Preservation:** `preservation.ok: true` (`[]` failures across P12 `37/37` + inactive, P14 `43/43` + `runs/` absent, `exec-r2-p14`, `exec-r3-p14` `4/4`, `confirmatory-r1` `14` captures, `confirmatory-r2` `attempt.fit-1.json`, `confirmatory-r3` `26/26` + `5/5` attempts/summaries/proposals + `records/`/`admitted/` empty + lock absent, Stage 5A R1/R1.1/R1.1-live/R1.2/R1.2-live, `r1.4/` `18/18`, `stage5-prep-r1/` `9/9`, Stage 2A/2B/3, Design R10, `OwnedHostTreeV6.cs`, V6 DLL, `native/` clean, `binding.mjs` `155/155`, `verify-design.mjs` `27/27` & `45/45`, `912` followup records + slot-3 absent).

## 4. Artifact SHA-256 Hashes

| File | SHA-256 |
|---|---|
| `stage5c-offline-slot-core.mjs` | `75413b821c7763b74ce20da0258abd270d461faebc36f174a32a7834b94840b9` |
| `stage5c-offline-runner.mjs` | `6adad32404712d638c6bc4626d203c7661a701916dfd375ed2d00e44058f046f` |
| `stage5c-offline-r1.test.mjs` | `18dc3ecab949882c228b460a2c2183248463630182c25353621e431744acc24c` |
| `mutation-check-stage5c-r1.mjs` | `ad0501855d74cd8832920c298a6e66eef9823769ed5e00cc6b8dde4923b1b2eb` |
| `run-stage5c-r1-verify.mjs` | `2a49c4c65fc765724067d6a6f9ffa4704f07c17a0a7d718cc36086546375f841` |
| `stage5c-offline-r1.tap` | `0a2400b48a3d346d6aa78285dc7aacc1896e4c1366f2f3b0bed08d204eec8740` |
| `mutations-stage5c-r1.json` | `49c79be4226a7f06b8ff480e2f4402f45ff340a1c8d24442297177c4d40d84c8` |
| `mutations-stage5c-r1-run1.json` | `55dad4c0c9097c4b8c2dd4853f0e6abe2ff19c7a93cecc696a7473cce3b487da` |
| `verification.json` | `2ef94b69a8c50bf83ef34e7ae2fc8afbafa94cfd81d3c7c28e567642bea9d618` |

## 5. Readiness & Next Step

**Ready for independent read-only review** as an inactive source-only candidate. **Do not activate `offline-1` or `offline-2` yet.** Before authorizing live offline prediction execution, separately authorize closing `GAP-5C-1..GAP-5C-4` (bounded disposable smoke of `stage5-offline-worker.mjs` at `rho=0.80` measuring `PeakJobCommitBytes` and wall time inside `V6WatchdogBroker.exe`, stdout frame alignment decision, and during-slot host RAM/AC/gap monitoring qualification).
