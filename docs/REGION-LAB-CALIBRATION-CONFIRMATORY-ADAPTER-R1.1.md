# PASS — SOURCE-ONLY ADAPTER R1.1 VERIFIED WITH SYNTHETIC TEST DOUBLES

**Date:** 2026-12-27  
**Isolated Candidate Namespace:** `calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/`  
**Audit Directory:** `docs/audit/region-lab-calibration-confirmatory-adapter-r1.1/`  
**Verification JSON:** [`verification.json`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-adapter-r1.1/verification.json) (SHA-256 `5b3af5d7b1965ddbb020d8d0fca914500b5bc827a8a11f5f08718fab842bba81`)

> **Scope & authorization boundary:** Source-only correction verified exclusively with synthetic test doubles (`realEngineInvoked: false`). All 8 files in `service-variability-confirmatory-r1-p13/` (R2.1 + Adapter R1), frozen **P12** (`rl-sv-confirmatory-r1-p12`), **R1**, **R2**, **R2.1**, **Adapter R1**, and Stage 8/9 evidence remain byte-for-byte intact and inactive (`authorized: false`, `attemptsAuthorized: 0`). **Live producer compatibility remains `UNVERIFIED`.** No real engine binding, predictions, physical execution, native loading, packet activation, commits, or pushes were performed.

---

## Pre-Fix Reproductions vs R1.1 Fixes ([`repro-r1-defects.json`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-adapter-r1.1/repro-r1-defects.json))

All four R1 defects were reproduced against untouched `service-variability-confirmatory-r1-p13/` (`allReproduced: true`):

| Defect | Untouched R1 Reproduction | R1.1 Fix (`service-variability-confirmatory-r1-p13-r1.1/`) | Regressions & Mutations |
|---|---|---|---|
| **1a. Pooled-key override in `ablationFitHashes`** | `ablationFitHashes: { 'fit-4x-pooled\|C': altHash }` consumed attempt and persisted `recordedFitHash: d57b6b25...` (the overridden alt hash). | `buildExpectedFitHashMap` in [`runner.mjs`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/runner.mjs) validates `lockedFitC`/`lockedFitV` (`family`, `fitTier`, primary flags, `fitHash`), rejects any pooled key with `ABLATION_POOLED_KEY_OVERRIDE_FORBIDDEN`, and rejects unknown keys or invalid hashes. | Test 6; `AM_13` |
| **1b. Unbound adapter vs runner fit hashes** | Valid-but-different adapter fits (`d57b6b25...`) consumed attempt, invoked engine (`engineCalls: 1`), and stamped runner's fitHash (`98284344...`) onto the saved record. | [`engine-adapter.mjs`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/engine-adapter.mjs) eagerly snapshots & validates fits into a private `Map`, exposes frozen `getFitBinding()`, rejects missing fits & per-dispatch `dispatchFitBinding` mismatches (`FIT_VALIDATION_ERROR`, 0 engine calls), and returns `profileFitHash`/`rateAnchorFitHash` on `SUCCESS`. [`runner.mjs`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/runner.mjs) reconstructs all 6 authoritative on-disk fits in preflight before attempt consumption, checks runner===disk & adapter===runner, passes `dispatchFitBinding`, and rejects forged post-outcome fit hashes. | Tests 5, 6; `AM_14`, `AM_15`, `AM_16` |
| **2a. Skipped final `binding.verify()` on error exits** | `verifyCalls: 1` (final check skipped) on `engine_throw`, `deadline_overrun`, `oversized_result`, and `serialization_throw_bigint`. | Wrapped `engine.simulateRegionalV2` with `engineEntered = true` and a `finally` block that ALWAYS executes `binding.verify()` on every exit (normal `SUCCESS`, engine throw, wall overrun, backward clock, oversized result, BigInt / circular / throwing `toJSON` serialization failures). Any final `binding.verify()` failure overwrites `pendingOutcome` so it strictly takes precedence over `SUCCESS`. | Test 7; `AM_08`, `AM_17`, `AM_18` |
| **2b. Invalid limit overrides accepted** | `maxInputBytes: ceiling+1`, `maxEngineEvents: NaN`, `maxEngineWallMs: -5`, and `maxResultBytes: Infinity` were all accepted (`true`). | Added `validateLimitOverride(name, value, ceiling)` requiring finite safe integer `1 <= value <= ceiling` in both `buildConfirmatoryScenario` and `createConfirmatoryEnginePredict` (`LIMIT_OVERRIDE_INVALID`), preserving stricter positive integer test limits. | Test 7; `AM_19`, `AM_20` |

---

## Test, Mutation & Original Timeout Compliance (All First-Run Clean)

- **R1.1 Confirmatory Suite ([`p13-r1.1-confirmatory.tap`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-adapter-r1.1/p13-r1.1-confirmatory.tap)):** **`47/47` PASS**, `0` fail, `0` skipped, **`153,398.91` ms** (`--max-old-space-size=256 --test-concurrency=1`, first run).
- **R1.1 Adapter Suite ([`adapter-r1.1-tests.tap`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-adapter-r1.1/adapter-r1.1-tests.tap)):** **`7/7` PASS**, `0` fail, `0` skipped, **`65,158.10` ms** (`< 180,000` ms, first run).
- **R1.1 Mutation Suite ([`mutations.json`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-adapter-r1.1/mutations.json)):** **`20/20` `BEHAVIORAL`** (`AM_01`–`AM_20`), `0` survivors, `0` syntax errors, `0` timeouts, `0` infra errors, `minTestsExecuted: 1`, `maxTestsExecuted: 1`, `totalTestsExecuted: 20`. Original timeouts preserved: `baselineTimeoutMs: 180,000` (actual **`64,507` ms**), `syntaxTimeoutMs: 30,000`, `targetedTimeoutMs: 120,000`.

---

## Candidate & Artifact Hashes

### Isolated R1.1 Candidate (`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/`)

| File | SHA-256 | Changed vs R1? |
|---|---|---|
| `contract.mjs` | `ab9ba06b7a6499d57d41f9ae7ed91508c6c72717b0af4425ce864c86b6be2d01` | No |
| `planner.mjs` | `15c6cfe0facc5ac5246cfd72b6503a54cfb248dd84a666f4607c341216d82652` | No |
| `pooled-fit.mjs` | `ee72f3f28c277876ef4d2903b5df9f562647482fae7efca4ee66cd32f5f0571d` | No |
| `evaluator.mjs` | `8d139610dfc083f3df5a03b9231394f3aa7e69ca8acce12ff23b9d666f97b32d` | No |
| `storage-store.mjs` | `eb88f0b8653d2426c815b7990e004e2a905fdb95f56eac868b9675abd0361430` | No |
| `runner.mjs` | `1235be8f48caedd38c4a8dbe08ca50ffe3f35d36a2262b54271c3a0b024c6f6f` | **YES** (from `6b3f8e1c...`) |
| `engine-adapter.mjs` | `5d0b79981620f52662e7055e4ed906dd9db2b74cc8cbe384ad2ebba6199c3449` | **YES** (from `735d83ec...`) |
| `confirmatory.test.mjs` | `116d697af461bb3c136de742cc335e108593f6be8a27a9f3097e95560e77778a` | No |

### R1.1 Audit Artifacts (`docs/audit/region-lab-calibration-confirmatory-adapter-r1.1/`)

| File | SHA-256 |
|---|---|
| `verification.json` | `5b3af5d7b1965ddbb020d8d0fca914500b5bc827a8a11f5f08718fab842bba81` |
| `baseline-manifest.json` | `e4ed44b48183e95ae24bcd76a68a3ee4db07feddfc942ea00d905f7466d1f3d4` |
| `repro-r1-defects.json` | `ca2d6dc512c950c6fcc2a70d538f3aff421b48ca0a309042e34ac2b490058ce7` |
| `p13-r1.1-confirmatory.tap` | `622f8bdf97693cca0906b6b9ba665d1648ff4c07c9033cb965a4265a5134ef16` |
| `adapter-r1.1-tests.tap` | `e6e697f9adce3dedc2765f70cf05c18030235a6be5190428e39d1f2b4e6e5647` |
| `mutations.json` | `8e8a0edc07d485eecfe5be1bbb0dccd6fe3609d6b1c3edc084b506975785fcf6` |
| `repro-r1-defects.mjs` | `917936fba5f34f3d3b92d31f669b79754ab7781f3b2fe88d329fad1e8a9b2604` |
| `adapter-r1.1.test.mjs` | `bd4cd5dee40653e34e693dcc92ba4e7efc53a4dc88e537d427edf124872cd8c3` |
| `mutation-check.mjs` | `7a212e4d6df3602d6636004edf744eb32924e7b1171d5ca093b657b1bc0a281c` |
| `run-adapter-r1.1-verify.mjs` | `77d652efbb405a0b034f09f9a6096de98032695e163d0389162ba56f4635f5aa` |

---

## Before / After Preservation Verification

- **`beforeFrozen.ok === true`, `afterFrozen.ok === true`:**
  - `11/11` frozen docs (`docBad: 0`): P12 (`a72af3d5...`, `b243cdf4...`, `6534b2d8...`), R1 (`160d7de7...`/`fee157c1...`), R2 (`7c38d8ed...`/`8d2472d5...`), R2.1 (`b567bbb4...`/`6673b865...`), Adapter R1 (`ee590733...`/`a51b9264...`).
  - `8/8` untouched files in `service-variability-confirmatory-r1-p13/` (`srcBad: 0`).
  - `37/37` P12 pins (`badPins: 0`), `6/6` inactive templates (`badTemplates: 0`), `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent.
- **Stage 8/9 & historical preservation:**
  - `14/14` archives (`365` files, `0` bad), `599/599` protected (`0` bad), V6 DLL (`dc936f93...`), `21/21` V9 pins (`0` bad), `912` follow-up records, `empirical-analysis.json` (`267a4f27...`), `attempt.slot-3.json` absent, `verify-design.mjs` `27/27` & `45/45`.

---

## Remaining Gaps & Next Step

- **`liveProducerCompatibility` remains `UNVERIFIED`:** only synthetic test doubles were exercised (`realEngineInvoked: false`).
- Real `createBinding()` wiring, live parent observer, Windows `FILE_SHARE_READ` pin provider, and any fresh inactive execution packet remain held for separate owner authorization.
