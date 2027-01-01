# Region Lab Confirmatory R1.2.1 Watchdog & Physical Clock Hardening (Source-Only)

- **Date:** 2026-12-28
- **Namespace:** [`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.1/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.1/)
- **Audit directory:** [`docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.1/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.1/)
- **Overall verdict:** **`PASS — SOURCE-ONLY R1.2.1 WATCHDOG & PHYSICAL CLOCK HARDENING VERIFIED WITH SYNTHETIC DOUBLES`**
- **Scope disclosures:** `liveOsEnforcement: UNVERIFIED` · `liveProducerCompatibility: UNVERIFIED` · `realEngineInvoked: false` · `realProcessesSpawned: false` · `jobObjectsCreated: false` · frozen P12 inactive (`authorized: false`, `attemptsAuthorized: 0`, `runs/` and `attempts/` absent).

## 1. Summary

R1.2.1 is an isolated, surgical `runner.mjs`-only patch over the finalized R1.2 candidate ([`service-variability-confirmatory-r1-p13-r1.2/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/)) closing the three residual findings (`F1`, `F2`, `N1`) discovered during our independent read-only review of R1.2. The other nine candidate files are byte-for-byte identical to R1.2 (`changedFilesVsR12: ["runner.mjs"]`).

All three findings were reproduced against untouched R1.2 before patching ([repro-r1.2-findings.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.1/repro-r1.2-findings.json), SHA-256 `f7dbc0c77c8c88ee7576d41a5d33e6f46d75f10510bf88f228caee30659d6278`, `allReproduced: true`), then verified closed in R1.2.1 via targeted regression test `W19` and four targeted behavioral mutations.

## 2. Reproduced R1.2 Findings & Surgical Fixes

| ID | Pre-fix reproduction on untouched R1.2 (`allReproduced: true`) | R1.2.1 fix in `r1.2.1/runner.mjs` |
|---|---|---|
| **F1** (`PHYSICAL_CLOCK_INVALID`) | Rewinding `clock` from `5000` to `1000` inside `workerLauncher` returned `status: "VERIFIED_COMPLETED"`, `eligibleForContinuation: true`, `grantExists: true`, `persistedWorkWallMs: -4000`, `totalWallMs: -4000`. | Added `makeMonotonicClock(source)` (checks `Number.isFinite(value) && value >= 0 && value >= last`, latching `PHYSICAL_CLOCK_INVALID`; intentionally does **not** impose the 300 s offline cap because physical batches run 1,060–1,287 s). `runConfirmatoryPhysicalBatch` wraps `sourceClock`, checks `clock.nowMs()` after each `workerLauncher(unit)`, guards `wallMs` in preflight `catch`, and retains `study.lock.json` returning `{ status: "FAILED", eligibleForContinuation: false, attemptConsumed: true, error: "PHYSICAL_CLOCK_INVALID" }` if `attemptConsumed && err?.message === "PHYSICAL_CLOCK_INVALID"`. |
| **F2** (Finite RAM / safe-integer CPU) | `validateV6OutcomeAndCleanup` accepted `minDuringAvailableMiB: Infinity` (`acceptedInfinity: true`). | Required `typeof outcome.minDuringAvailableMiB === 'number' && Number.isFinite(outcome.minDuringAvailableMiB)` in `validateV6OutcomeAndCleanup`, and finite numeric `host.availableMiB` + `Number.isSafeInteger(host.logicalCpus)` in `validateHostPreflight`. |
| **N1** (Preflight reserve transcript) | `offlineSteps` returned `status: "REJECTED_PREFLIGHT"`, `error: "SLOT_PREFLIGHT_RESERVE_EXHAUSTED"`, `attemptConsumed: false`, `rejectedTranscriptSha256: null`, `rejectedDirFileCount: 0`. | `offlineSteps` now writes a separate rejected preflight transcript via `store.writeProcessTranscript(..., { attemptConsumedByThisInvocation: false })` and returns `rejectedTranscriptSha256`. |

## 3. Verification Results

Evidence record: [verification.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.1/verification.json) (SHA-256 `0ac4c4cd04f2b3e417372fe118fc0c5d37bd5380fde927ea82056dd82ba12024`, `verifiedAt: 2026-12-28T13:03:39.669Z`).

- **Syntax checks:** **10/10 PASS** (`node --check`, `30,000 ms` timeout).
- **Inherited confirmatory suite (`candidate-r1.2.1.tap`):** **47/47 PASS**, `0` fail, `0` skipped (`209,311.07 ms`, `--max-old-space-size=256 --test-isolation=none --test-concurrency=1`).
  - **Timing & memory disclosure:** `within180s: false`, `runnerTimeoutMs: 360000` (raised from `180,000 ms` for this 47-test inherited suite only because host free physical RAM at verification start was `60.8 MiB`, down to ~`21–25 MiB` during initial diagnostic runs, slowing disk-heavy tests ~1.6× from R1.2's `122.7 s` under swap pressure). No functional regression or hang was observed.
- **Watchdog suite (`watchdog-r1.2.1.tap`, `W01`–`W19`):** **19/19 PASS**, `0` fail, `0` skipped (`70,652.99 ms`, unchanged `180,000 ms` timeout).
  - `W19` was made self-contained with its own `sf-r121-w19-*` temp directories cleaned up in `finally` (avoiding unnecessary 65 s `createTemplateFixture` setup for F1/F2 checks while still exercising `slot('n1-reserve')` for N1).
- **Behavioral mutation suite (`mutations.json`):** **31/31 `BEHAVIORAL`** (`0` survivors, `0` syntax/timeout/infra failures; baseline passed in **`61,804 ms`** under strictly unchanged rules: `heapMiB: 256`, `concurrency: 1`, `baselineTimeoutMs: 180000`, `syntaxTimeoutMs: 30000`, `targetedTimeoutMs: 120000`).
  - Four new R1.2.1 mutations: `phys-drop-clock-order`, `phys-drop-clock-lock-retain`, `v6-accept-inf-ram`, `preflight-reserve-drop-transcript` (all caught by `W19`).

## 4. Candidate File Hashes (`service-variability-confirmatory-r1-p13-r1.2.1/`)

| File | SHA-256 | Vs R1.2 |
|---|---|---|
| `confirmatory.test.mjs` | `34928d0cff688fc8379e803dc90d843149b4a2d34822d468dbcf1e78a1169724` | unchanged |
| `contract.mjs` | `61be234cff77fa7f7c21d33a6dcd89ed18e10e4db04766502ea77a6770b0e56e` | unchanged |
| `engine-adapter.mjs` | `5d0b79981620f52662e7055e4ed906dd9db2b74cc8cbe384ad2ebba6199c3449` | unchanged |
| `evaluator.mjs` | `8d139610dfc083f3df5a03b9231394f3aa7e69ca8acce12ff23b9d666f97b32d` | unchanged |
| `parent-watchdog.mjs` | `39003f0505f64115c258c7408468d5602b0ce62df799061ebfd52b563db5ce75` | unchanged |
| `planner.mjs` | `15c6cfe0facc5ac5246cfd72b6503a54cfb248dd84a666f4607c341216d82652` | unchanged |
| `pooled-fit.mjs` | `ee72f3f28c277876ef4d2903b5df9f562647482fae7efca4ee66cd32f5f0571d` | unchanged |
| **`runner.mjs`** | **`b943bbdd794ce8b65f29053e25f96df5fa052dbf170a73726132552e62df18d9`** | **modified** |
| `storage-store.mjs` | `eb88f0b8653d2426c815b7990e004e2a905fdb95f56eac868b9675abd0361430` | unchanged |
| `v6-host-adapter.mjs` | `485952977ea98022cd45d9a101dd867269b2cc85ac2431d92c5c524e21e0dfda` | unchanged |

## 5. Audit Artifact Hashes (`docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.1/`)

| Artifact | SHA-256 |
|---|---|
| `baseline-manifest.json` | `063da1072e3a97b9203fa19f3deda9f51f00b75be23b066dcc664742a544b08d` |
| `candidate-r1.2.1.tap` | `d7b40296a2e48938d58307b52bbc7ceea7c862b2e108e0175f8fe0ad9e7c863a` |
| `fixtures.mjs` | `e85e377d48ff1727f27a6844bfb1b78ddfe6f3a44c9813e5a0964b13a6b87bc6` |
| `mutation-check.mjs` | `72520bfa7d38690871ee319c2ee3f4316df253dc491f74bf43c925b00d5b7ed1` |
| `mutations.json` | `6d0e757030304d2a6b605688c3f03fee51f566fdb3cf83c0b863da5c984dbf6d` |
| `repro-r1.2-findings.json` | `f7dbc0c77c8c88ee7576d41a5d33e6f46d75f10510bf88f228caee30659d6278` |
| `repro-r1.2-findings.mjs` | `79bda21ae90c10dd5a8d7fa5d6359c70c23ea7828b64f95cc6d2e808eab01455` |
| `run-r1.2.1-verify.mjs` | `94e719ff66713a3c7cbd41a469ef3c52a33e0c6a90e8fbc4e9fc1f84fa8ef9a1` |
| `watchdog-r1.2.1.tap` | `25e6017df1e6421f353d37631bcdc243993bcf8723cb89a015582f21a28a36d8` |
| `watchdog.test.mjs` | `20f303fd5fe70d000f77bbada9b0515f3025763d2c4866b536beffc2d003b4e1` |
| `verification.json` | `0ac4c4cd04f2b3e417372fe118fc0c5d37bd5380fde927ea82056dd82ba12024` |

## 6. Preservation Table

| Check | Before | After | Status |
|---|---|---|---|
| R1.2 candidate (10 files) | `r12Bad: 0` | `r12Bad: 0` | PASS |
| R1.2 verification | `r12VerBad: 0` | `r12VerBad: 0` | PASS |
| R1.1 candidate | `r11Bad: 0` | `r11Bad: 0` | PASS |
| Frozen P12 (`a72af3d5...`) | `p12Bad: 0`, `37/37` pins, `6/6` inactive templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent | Identical | PASS |
| Archives | — | `14` archives / `365` files (`badArchives: 0`) | PASS |
| Protected files | — | `599/599` (`protectedBad: 0`) | PASS |
| External qualified V6 DLL | — | `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a` (`v6Matches: true`) | PASS |
| V9 packet pins | — | `21/21` (`v9Bad: 0`) | PASS |
| Follow-up records | — | `912` records (`attemptSlot3Absent: true`) | PASS |
| `empirical-analysis.json` | — | `267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d` (`empiricalAnalysisMatches: true`) | PASS |
| `verify-design.mjs` | — | `designSha256: a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac`, `27/27` checks, `45/45` invalid rejected | PASS |

## 7. Next Step

Independently review R1.2.1 (read-only) before authorizing the live Windows `OwnedHostTreeV6` port and Windows `CreateFileW` pin provider design/qualification. Keep live engine binding, real-engine smoke checks, physical execution, native loading, and any fresh inactive execution packet on hold pending separate owner authorization.
