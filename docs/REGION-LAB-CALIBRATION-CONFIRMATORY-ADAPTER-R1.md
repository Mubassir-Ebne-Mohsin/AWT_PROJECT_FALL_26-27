# PASS — SOURCE-ONLY CONFIRMATORY ENGINE ADAPTER VERIFIED WITH SYNTHETIC TEST DOUBLES

**Date:** 2026-12-27  
**Adapter File:** [`engine-adapter.mjs`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/engine-adapter.mjs) (SHA-256 `735d83ec106eebdcc226e4a2f2d7402933c6b050e99728c9586ca2b143585e4d`)  
**Audit Directory:** `docs/audit/region-lab-calibration-confirmatory-adapter-r1/`  
**Verification JSON:** [`verification.json`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-adapter-r1/verification.json) (SHA-256 `a51b92649e6f9e71c51251442c961d38df1a4f4a52a0d94bcaeb003cbb2f01a0`)

> **Scope & authorization boundary:** Source-only implementation verified exclusively with synthetic test doubles (`realEngineInvoked: false`). All 7 pre-existing R2.1-verified P13 files, frozen **P12** (`rl-sv-confirmatory-r1-p12`), **R1**, **R2**, **R2.1**, and Stage 8/9 evidence remain byte-for-byte intact and inactive (`authorized: false`, `attemptsAuthorized: 0`). **Live producer compatibility remains `UNVERIFIED`.** No real engine calls, native loading, receipt activation, execution packet creation, predictions, physical workloads, commits, or pushes were performed.

---

## Contract Decisions Implemented

1. **Exact 252-role seed coverage (`validateConfirmatoryAdapterRole`):**
   - `fit-4x-pooled` accepts all 15 registered seeds (`3` primary + `12` diagnostic = **`180`** roles).
   - `fit-1x-seg1` and `fit-2x-seg1-2` accept only the `3` registered primary seeds (**`72`** roles).
   - Diagnostic seeds on `1x`/`2x`, unregistered seeds on `4x`, tampered `roleKey`, and mismatched role flags throw `SCENARIO_BUILD_ERROR`.
2. **Fit-4x rate anchor & parity (`buildConfirmatoryScenario`, `validateConfirmatoryTierFit`):**
   - Validates `version`, `family`, `fitTier`, exact `segmentIds`, `sourceCaptureHashes`, sample-count floor, positive finite means, CV/totalMean consistency, primary flags, and recomputed `fitHash`.
   - Anchors arrival rate (`rho * 1000 / rateAnchorFit4x.totalMeanMs`) and observation windows (`20 s` warmup, `189 s` C / `190 s` V measurement, `5 s` drain, `deadlineMs: 2000`, `waitingCapacity: 100`) to `fit-4x-pooled` across all three tiers so `1x`/`2x` ablations vary only the fitted service profile.
   - Preserves `C/M === C/D` constant-control parity and identical paired stub parameters (`stubCv >= 0.01` switch).
3. **Missing latency values (`extractConfirmatoryMetricsFromRaw`):**
   - Never substitutes `0` for `null` `p50Ms`, `p95Ms`, or `errorRateRatio` (`< 1,000` successes or `0` offered).
   - Fails closed with `PRODUCER_METRICS_INVALID`, retaining bounded `ERROR` records (`metrics: null`, `<= 748` B) and clearing `admitted/` markers cleanly.
4. **Canonical input identity (`computeCanonicalInputHash`):**
   - Computes sorted-key canonical `hash(adaptedInput)` — key-order invariant, value-sensitive, and never trusts non-canonical `raw.inputHash`.
5. **Preserved source, resource & error guards (`createConfirmatoryEnginePredict`, `mapConfirmatoryAdapterErrorCode`):**
   - Enforces `binding.verify()` before and after execution, `SCENARIO_BYTES <= 92,160` B, `estimateRegionalEventsV2 <= 2,000,000` before `simulateRegionalV2`, monotonic `0 <= wallMs <= 45,000` ms, `rawBytes <= 2,097,152` B, and root conservation.
   - Maps all 6 `FoundationError` codes onto P13's existing immutable 13-code allowlist (no widening of the 27 B / 748 B error bound; never reads arbitrary `err.message`):
     - `DEADLINE_EXCEEDED` → `ENGINE_WALL_EXCEEDED`
     - `CANCELLED` → `ENGINE_TIMEOUT`
     - `BUDGET_EXCEEDED` → `ENGINE_EVENT_LIMIT`
     - `INVALID_INPUT` / `UNSUPPORTED_CAPABILITY` → `ADAPTATION_ERROR`
     - `NUMERICAL_ERROR` → `ENGINE_ERROR`
     - All other thrown errors → `ENGINE_EXCEPTION_THROWN`

---

## Verification, Mutations & Retained Runs

- **Synthetic Suite ([`adapter-tests.tap`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-adapter-r1/adapter-tests.tap)):** **`5/5` PASS**, `0` fail, `0` skipped, **`65,016.64` ms** (`--max-old-space-size=256 --test-concurrency=1`, `< 180,000` ms):
  1. Exact 252-role seed coverage (`180` + `72`), `fit-4x` rate anchor, C/M===C/D & V paired stub parity, diagnostic/unregistered seed rejection, `FIT_HASH_MISMATCH`, `FIT_CV_MISMATCH`, `FIT_FAMILY_MISMATCH`, `FIT_TIER_MISMATCH`.
  2. Canonical `inputHash` key-order invariance, value sensitivity, and override of non-canonical `raw.inputHash`.
  3. Missing latency values (`p95Ms: null` at `p50Ms: 30` and `p50Ms: 0`, plus `0`-offered nulls) → `PRODUCER_METRICS_INVALID`, retained bounded `ERROR` records (`<= 748` B) with `metrics: null`.
  4. Pre/post `binding.verify()`, `SCENARIO_BYTES`, `estimateRegionalEventsV2`, wall deadline + backward clock, `rawBytes > 2 MiB`, root conservation, all 6 `FoundationError` mappings, and 17,000-char secret exception isolation.
  5. End-to-end 2-slot synthetic P13 offline lifecycle reaching `252/252` retained outcomes (`249` `SUCCESS <= 1,074` B, `3` `ERROR <= 748` B), exact `fitHash` verification on reopen, and `study.lock.json` released.
  - Retained discovery runs (zero `engine-adapter.mjs` defects):
    - [`adapter-tests-run1.tap`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-adapter-r1/adapter-tests-run1.tap) (`8eba06d5...`): 2/5 pass — fixture bugs fixed (`meanMs + 1` triggered `FIT_CV_MISMATCH` before `FIT_HASH_MISMATCH`; Test 3 persisted 3 errors on clock jump; Test 5 clock jump inside `simulateFn` tripped adapter's wall-deadline guard).
    - [`adapter-tests-run2.tap`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-adapter-r1/adapter-tests-run2.tap) (`6b1b5c00...`): 4/5 pass — Test 3 & Test 5 passed `expectedFitHashByTierFamily` instead of `{ lockedFitC, lockedFitV, ablationFitHashes }` to `runConfirmatoryOfflineSlot`.
- **Mutation Suite ([`mutations.json`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-adapter-r1/mutations.json)):** **`12/12` `BEHAVIORAL`** (`AM_01`–`AM_12`), `0` survivors, `0` syntax/timeout/infra errors, `minTestsExecuted: 1`, `maxTestsExecuted: 1`, `totalTestsExecuted: 12`.
  - Original limits preserved: `baselineTimeoutMs: 180,000` (actual **`64,987` ms**), `syntaxTimeoutMs: 30,000`, `targetedTimeoutMs: 120,000`.
  - Retained [`mutations-run1.json`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-adapter-r1/mutations-run1.json) (`6c7b57e7...`): 11/12 `BEHAVIORAL` — `AM_06_COERCE_NULL_P95_TO_ZERO` survived only because `p95Ms: 0 < p50Ms: 30` failed `validateConfirmatoryOfflineMetrics`; adding the `p50Ms: 0, p95Ms: null` case to Test 3 killed `AM_06` cleanly.

---

## Artifact & Preservation Hashes

| File | SHA-256 |
|---|---|
| `engine-adapter.mjs` | `735d83ec106eebdcc226e4a2f2d7402933c6b050e99728c9586ca2b143585e4d` |
| `verification.json` | `a51b92649e6f9e71c51251442c961d38df1a4f4a52a0d94bcaeb003cbb2f01a0` |
| `adapter-tests.tap` | `7e2aad2f7e231e3cef92a9936f050fcd3c00e4b759f8d7f7d47e09cdb475934b` |
| `mutations.json` | `56e55050a227179ad81ce58a5b314a474d617406bbdb90093248e5dc298fab7e` |
| `adapter.test.mjs` | `8cd5f9d79e9797ae4465c033e9e86e56cb9f9dcc14534ffa41119f1f8833df63` |
| `mutation-check.mjs` | `f0da07c78b594de741820b15e251f1e1bfe86aee5781a8dafbfe4b8925c1df2a` |
| `run-adapter-verify.mjs` | `b348fbb29d6e81a717a7a3ffcb8d60a92f433c5c946c1ef32437c2f23df74b0` |
| `adapter-tests-run1.tap` (retained) | `8eba06d5cc08649be5b0aa5c86efdfa8856959c432a482b2abfaaf7ca1f3667e` |
| `adapter-tests-run2.tap` (retained) | `6b1b5c0092aef9c51d4a007f4c3cf16af3732bf4aa92fdc511cd0e61af1b1b0c` |
| `mutations-run1.json` (retained) | `6c7b57e7c648981e0837379019a00cbce1bc3fe4e3243e1e8d8441bb5ac33954` |

- **Before & after preservation (`beforeFrozen.ok === true`, `afterFrozen.ok === true`):**
  - Frozen P12 (`a72af3d5...`, `b243cdf4...`, `6534b2d8...`), 37/37 pins, 6/6 inactive templates, 0 authorized attempts, `runs/` & `attempts/` absent.
  - R1 (`160d7de7...` / `fee157c1...`), R2 (`7c38d8ed...` / `8d2472d5...`), R2.1 (`b567bbb4...` / `6673b865...`), and all **7/7** existing R2.1 P13 source files (`existingP13Bad: 0`) unchanged.
  - `14/14` archives (`365` files, `0` bad), `599/599` protected (`0` bad), V6 DLL (`dc936f93...`), `21/21` V9 pins, `912` records, `empirical-analysis.json` (`267a4f27...`), `attempt.slot-3.json` absent, `verify-design.mjs` `27/27` & `45/45`.

---

## Remaining Limitations & Next Step

- **`liveProducerCompatibility` remains `UNVERIFIED`:** only synthetic test doubles were exercised (`realEngineInvoked: false`).
- Wiring a real `createBinding()` call, live parent observer, Windows `FILE_SHARE_READ` pin provider, and any fresh inactive execution packet or single-record real-engine smoke check require separate owner authorization.
