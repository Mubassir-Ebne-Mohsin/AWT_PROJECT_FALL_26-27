# STRESSFORGE — Region Lab Calibration Confirmatory Stage 5C Offline-Slot Runner R1.3

**Date:** 2026-12-30  
**Verdict:** `PASS_STAGE5C_OFFLINE_R1_3_OFFLINE_VERIFIED`  
**Status:** Source-only, **INACTIVE** (`active: false`, `liveExecutionAuthorized: false`, `qualificationGapsOpen: false`, `qualR2Verified: true`, `0/252` offline predictions, calibration verdict `PENDING`).  
**Scope:** Isolated revision under `docs/audit/region-lab-calibration-confirmatory-stage5c-offline-r1.3/`. Zero edits to Stage 5C R1/R1.1/R1.2, Qual R1/R2, `stage5-prep-r1/`, frozen `r1.4/`, `binding.mjs`, `V6WatchdogBroker.exe`, `confirmatory-r1`/`r2`/`r3`, `exec-r1`/`r2`/`r3-p14/`, P12, P14, Stage 2A/2B/3, Design R10, V6 DLL, `calibration/region-lab/native/`, or Stage 8/9 evidence.

---

## 1. What changed vs. approved Stage 5C R1.2 (`cc827a0e...`)
- **Pre-transpiled child worker R2 wiring:** `runStage5cOfflineSlot` runs full 155-file `verifyBaseline()` + `writeVerifiedV2TranspiledBundle` once in a parent-owned temp dir (always cleaned in `finally`), passes `v2BundleInfo` (`v2BundlePath`, `v2BundleSha256`) into every `role-spec.json`, launches `stage5-offline-worker-r2.mjs` (`bf2a6058...`, zero `typescript` / `binding.mjs` in child), and executes `verifyPostBaseline()` (155-file `verifyBaseline()`) after `duringHostMonitor.stop()` before `store.verifyStudyIntegrity()`.
- **Pinned Stage 5C Qual Probe R2 proof (`PASS_STAGE5C_QUAL_ALL_4_GAPS_CLOSED`):** `verifyStage5cFiles` pins and validates exact SHA-256 hashes of `stage5-offline-worker-r2.mjs`, `v2-pretranspiled-binding.mjs`, `v2-transpiled-bundle.mjs`, `attempt.stage5c-qual-r2.json`, and `stage5c-qual-r2-result.json`, verifying `overallVerdict`, `ok: true`, `failedGaps: []`, and `GAP-5C-1..GAP-5C-4` all `CLOSED_QUALIFIED`.
- **Fail-closed live gates preserved:** `v2BundleInfo` and `verifyPostBaseline` added to `FORBIDDEN_LIVE_KEYS`; live mode requires both inside `runStage5cOfflineSlotCore` (`V2_BUNDLE_INFO_REQUIRED_IN_LIVE_MODE`, `POST_BASELINE_VERIFIER_REQUIRED_IN_LIVE_MODE`); `STAGE5C_R1_3_STATUS.liveExecutionAuthorized` stays `false` (`STAGE5C_R1_3_RUNNER_INACTIVE_EXECUTION_DISABLED`).

---

## 2. Qualification Gaps (ALL `CLOSED_QUALIFIED`)
Evidence: `docs/audit/region-lab-calibration-confirmatory-stage5c-qual-r2/stage5c-qual-r2-result.json` (`6bb765f6affd54241d952e1775e72c8c37157a3f67deb126b246199356f02348`, run `s5c_q2_my9ykrck_21760aff`).

| Gap | Status | Live Evidence |
|---|---|---|
| `GAP-5C-1` | `CLOSED_QUALIFIED` | `maxPeakJobCommitBytes: 55,554,048 B` (**`52.98 MiB`** vs `192 MiB` ceiling → **`+139.02 MiB` headroom**) |
| `GAP-5C-2` | `CLOSED_QUALIFIED` | `8/8` live-qualified roles clean via `stage5-offline-worker-r2.mjs` (`maxCompactBytes: 906 B ≤ 1,074 B`, distinct ablation hashes verified, `0`-kill shutdown) |
| `GAP-5C-3` | `CLOSED_QUALIFIED` | `meanRoleMs: 1,096.87 ms`, `weightedProjected252WallMs: 276,412.08 ms` (**`276.41 s ≤ 420 s / 450 s`**, worst case `294.53 s`, `205 roles/slot`, `2` slots) |
| `GAP-5C-4` | `CLOSED_QUALIFIED` | `27` samples, `minFreeMiB: 3,406.34 MiB ≥ 1,536 MiB`, `maxGapMs: 548.12 ms ≤ 1,000 ms`, AC `Online` |
| `GAP-5C-5` | `CLOSED_IN_R1_1` | Unused pin-bridge worker thread removed |
| `GAP-5C-6` | `CLOSED_IN_R1_2` | Async periodic during-slot monitor with plain-text power parsing & clean stop/kill |

---

## 3. Artifact SHA-256 Manifest (`docs/audit/region-lab-calibration-confirmatory-stage5c-offline-r1.3/`)
| File | SHA-256 |
|---|---|
| `stage5c-offline-slot-core.mjs` | `f0d73a6ecfa36bedb8d8659f8a85a22b41dba287b6ac322b38534744aa656098` |
| `stage5c-offline-runner.mjs` | `d252f75804fc4132c24dc40c77e5757912b175fda7161c8e4b2264e7545140c1` |
| `stage5c-offline-r1.3.test.mjs` | `f04c2315c9fd5a913849c9a1967f8f79047f88379185f29867024b4ed1ffba9d` |
| `mutation-check-stage5c-r1.3.mjs` | `08dc90f08c206ba0b411f4b0f4ee9c4839cbeb025bb70c025c521834e5ed809c` |
| `run-stage5c-r1.3-verify.mjs` | `5a8d5f2339a9b34d9f3e27b019d3b494750ccf110eb031a22b54b0832ba69933` |
| `stage5c-offline-r1.3.tap` | `838c7a3dbf4ac51d954e00f9aa3102a56e3448bd134548e602890f241f115665` |
| `mutations-stage5c-r1.3.json` | `2701b04e62cf06eb1fb6fd7367af5d80e15d2133f10e69c6a31df01b3e8ea8a2` |
| `verification.json` | `1b27e1c4566db8fa111f38a032733dcabc8f8110a5a6b75f85226408091b906e` |

---

## 4. Offline Verification Summary
- **Syntax (`node --check`):** `5/5 PASS` (`freeMiB: 2,833.8`)
- **Strict TAP (`stage5c-offline-r1.3.test.mjs`, `256 MiB`, concurrency `1`, `180 s`):** **`21/21 PASS`** in `69,502.2 ms` (initial `S5C-21` smoke test fixed `createSyntheticTestObserver(clock)` positional arg and `stepMs: 40000` inside `maxEngineWallMs = 45,000 ms`)
- **Behavioral mutations (`mutation-check-stage5c-r1.3.mjs`):** **`44/44 BEHAVIORAL`** (`0` survivors, `0` non-behavioral, baseline `70,421.9 ms`, wall `237,721.5 ms`)
- **CLI fail-closed checks:** `--verify-only` PASS (`physicalBatchesVerified: 5`, `qualR2Verified: true`, `qualificationGapsOpen: false`, `liveExecutionAuthorized: false`, `offlineReceiptsInactive: true`); `--batch offline-1` / `offline-2` / `fit-1` fail closed; `runs/` absent
- **Outside-sandbox `--verify-only --manifest` against `exec-r3-p14/` + `confirmatory-r3`:** **PASS** (`ok: true`, `manifestVerified: true`, `nativeArtifactsVerified: 5`, `v2SourcesVerified: 2`, `qualR2Verified: true`, `physicalBatchesVerified: 5`, `planIdentityHash: 4842ee88...`, `36.01 MiB` headroom, `livePathExecutes: false`)
- **Preservation:** `preservation.ok: true` (`[]` failures across Stage 5C R1/R1.1/R1.2, Qual R1/R2, `confirmatory-r1`/`r2`/`r3`, `exec-r2`/`r3-p14/`, P12, P14, `r1.4/`, `stage5-prep-r1/`, Stage 5A R1..R1.2-live, Stage 2A/2B/3, Design R10, V6 DLL, `native/` clean, `binding.mjs` `155/155`, `verify-design.mjs` `27/27` & `45/45`, `912` records)

---

## 5. Next Step — Explicit Owner Authorization for Batch 6 (`offline-1` only)
To activate **only `offline-1`** in a separate live revision (`stage5c-offline-r1.3-live/`, leaving `stage5c-offline-r1.3/` permanently inactive as the frozen baseline), reply with:

> I authorize Stage 5C live execution of Batch 6 (`offline-1` only, `attemptsAuthorized: 6`, `authorizedOfflinePredictions: 252`, `automaticRetry: false`) on `confirmatory-r3` (`packetSha256: 8e755d51f9c9f36f131c894cb2350ba30cfd77c84722d30549406dec7ee42db0`) using Stage 5C R1.3 (`1b27e1c4566db8fa111f38a032733dcabc8f8110a5a6b75f85226408091b906e`), Qual R2 proof (`6bb765f6affd54241d952e1775e72c8c37157a3f67deb126b246199356f02348`), staged manifest `C:\Users\mubas\stressforge-stage5-bin\staged-manifest.json`, and `heldout-3 -> offline-1` proposal `79a9eb022f7eb0c46242ddb50864dcda5e67859fa9669c88322712e032bf5d6d` (`planIdentityHash: 4842ee88...`), updating `exec-r3-p14/approval.confirmatory.json` to include `"offline-1"` and approving `exec-r3-p14/continuation.heldout-3-to-offline.json` only. Keep `offline-2` inactive. Preserve all safety limits and prior evidence.
