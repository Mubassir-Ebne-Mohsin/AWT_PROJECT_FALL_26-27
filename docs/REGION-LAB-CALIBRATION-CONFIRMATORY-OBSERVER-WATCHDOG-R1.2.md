# PASS — SOURCE-ONLY R1.2 PARENT WATCHDOG & RUNNER VERIFIED WITH SYNTHETIC DOUBLES

**Candidate:** [`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/)  
**Date:** 2026-12-28  
**Takeover Provenance:** Implemented by Codex (stopped after `mutations-run3.json` 27/27 `BEHAVIORAL`); finalized and independently verified read-only by Antigravity under owner-authorized Option 1 takeover with zero edits to Codex's R1.2 candidate source files.  
**Verification Evidence:** [`docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2/verification.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2/verification.json) (`f080962214fad76f0a00e29d4551cdec65f30621aa86cbacabe8533c0b4c082a`)  
**Frozen P12 Packet:** [`docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json) (`a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c`, inactive, `authorized: false`, `attemptsAuthorized: 0`)  
**Boundaries:** `liveOsEnforcement: UNVERIFIED` · `liveProducerCompatibility: UNVERIFIED` · `realEngineInvoked: false` · `realProcessesSpawned: false` · `jobObjectsCreated: false`

---

## 1. Defect Remediation Summary (vs R1.1)

| R1 Review Defect | R1.2 Change | Status |
|---|---|---|
| **D1 — Uninterruptible synchronous engine call & missing parent watchdog** | Added [`parent-watchdog.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/parent-watchdog.mjs) (`observeOwnedRole`) and `runSupervisedOfflineSlot` in [`runner.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/runner.mjs) with synthetic-only port/scheduler guards (`SYNTHETIC_PORT_REQUIRED`, `R12_SYNTHETIC_ONLY`, `PARENT_DISPATCH_FORBIDDEN`). Models suspended assignment before resume, independent parent `45,000 ms` work deadline (never extended by progress events or early wakeups), bounded `30,000 ms` cleanup deadline anchored to `Math.min(now, workEnd)`, stale-token filtering, bounded exit frame check (`<= 2 MiB`), `tree` emptiness/release proof, and final `port.verify()` veto. Live `runConfirmatoryOfflineSlot` disables non-dry-run execution (`R12_LIVE_OFFLINE_DISABLED`). | **Synthetic protocol verified; live OS wiring `UNVERIFIED`** |
| **D2a — Offline slot `300,000 ms` wall bypass** | `makeSlotClock(source).assertOpen()` enforced before preflight attempt consumption (plus `reserveOfflineWallMs` check), before/after every role dispatch, persistence write, final scan, observer reconciliation, `continuation-grant.json` pre-commit check, and post-rename return. Deadline faults after attempt start retain `study.lock.json` and return `FAILED` / `eligibleForContinuation: false`. | **PASS (synthetic)** |
| **D2b — Backward/`NaN` clock bypass** | `makeSlotClock(source)` latches `SLOT_CLOCK_INVALID` on any non-finite, negative, or backward clock reading (`value >= 0 && value >= last`) and verifies `Number.isFinite(end) && end > origin`. | **PASS (synthetic)** |
| **D3 — Unbounded `spawnSync` in followup parent** | Not used or imported by R1.2; `parent-watchdog.mjs` contains zero process/spawn APIs. | **Isolated / not reused** |
| **D4 — Negative durations, missing `timedOut`/`terminationError`, `90 s` cleanup cap** | `validateV6OutcomeAndCleanup` in [`runner.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/runner.mjs) requires finite `>= 0` durations/gaps, `timedOut === false`, `terminationError === 0`, and `rootExited === true && jobEmptyVerified === true`. Isolated [`v6-host-adapter.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/v6-host-adapter.mjs) enforces `timeouts.cleanupMs` integer `1..30000`, `timedOut === false`, `terminationError === 0`, `cleanupDurationMs <= budget`, and `cleanupProof.exitCode === 0 && cleanupProof.signal === null`. [`contract.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/contract.mjs) repinned to local `./v6-host-adapter.mjs`. | **PASS (synthetic)** |

---

## 2. Verification Results

All Node runs used `--max-old-space-size=256`, `--test-concurrency=1`, and unchanged `180,000 / 30,000 / 120,000 ms` timeouts.

| Check | Result | Duration | Provenance |
|---|---|---|---|
| Syntax (`node --check` on all 10 `.mjs` files) | **10/10 PASS** | — | Antigravity |
| Inherited confirmatory suite (`candidate-final.tap`) | **47/47 PASS**, `0` fail, `0` skip | `122,720.94 ms` | Codex post-edit run (`newerThanAllCandidateSources: true`) |
| R1.2 watchdog suite (`watchdog-final.tap`, `W01`–`W18`) | **18/18 PASS**, `0` fail, `0` skip | `58,937.33 ms` | Antigravity final run |
| In-memory mutation suite (`mutations-run3.json`) | **27/27 `BEHAVIORAL`** (`0` survivors/timeouts/syntax) | `34,230 ms` baseline | Codex run (all 4 source SHA-256 hashes verified equal to disk) |
| Preservation (`verify-preservation.mjs`) | **PASS** (`changed: []`, `baseline.ok: true`) | — | Antigravity |

Retained earlier runs: `candidate-initial.tap`, `candidate-run2.tap`, `watchdog-initial.tap`, `watchdog-integration1.tap`, `watchdog-integration2.tap`, `watchdog-expand1.tap`, `watchdog-rescue.tap`, `mutations-run1.json`, `mutations.json`.

---

## 3. R1.2 Candidate SHA-256 Hashes

All files under [`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/):

| File | SHA-256 |
|---|---|
| `confirmatory.test.mjs` | `34928d0cff688fc8379e803dc90d843149b4a2d34822d468dbcf1e78a1169724` |
| `contract.mjs` | `61be234cff77fa7f7c21d33a6dcd89ed18e10e4db04766502ea77a6770b0e56e` |
| `engine-adapter.mjs` | `5d0b79981620f52662e7055e4ed906dd9db2b74cc8cbe384ad2ebba6199c3449` |
| `evaluator.mjs` | `8d139610dfc083f3df5a03b9231394f3aa7e69ca8acce12ff23b9d666f97b32d` |
| `parent-watchdog.mjs` | `39003f0505f64115c258c7408468d5602b0ce62df799061ebfd52b563db5ce75` |
| `planner.mjs` | `15c6cfe0facc5ac5246cfd72b6503a54cfb248dd84a666f4607c341216d82652` |
| `pooled-fit.mjs` | `ee72f3f28c277876ef4d2903b5df9f562647482fae7efca4ee66cd32f5f0571d` |
| `runner.mjs` | `96d9f347ca9480e7aa90acee779fb8a05c01c8392d9ab234c3c809e918de61b5` |
| `storage-store.mjs` | `eb88f0b8653d2426c815b7990e004e2a905fdb95f56eac868b9675abd0361430` |
| `v6-host-adapter.mjs` | `485952977ea98022cd45d9a101dd867269b2cc85ac2431d92c5c524e21e0dfda` |

Audit artifacts under [`docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2/) (all SHA-256 pinned in `verification.json` `f0809622...`): `baseline.json` (`415944ed...`), `candidate-final.tap` (`493d22eb...`), `watchdog-final.tap` (`08782a4f...`), `mutations-run3.json` (`77e07d10...`), `mutation-check.mjs` (`f0586d25...`), `verify-preservation.mjs` (`350831ff...`), `watchdog.test.mjs` (`7ce354dd...`), and all retained earlier runs.

---

## 4. Preservation

Verified identically against the R1 review baseline (`verify-preservation.mjs`):
- **`8/8`** R1.1 candidate files, **`10/10`** R1.1 audit files, **`17/17`** reviewed watchdog/engine sources, `changed: []`.
- Frozen P12: `packet.json` (`a72af3d5...`), `37/37` distinct pins, `6/6` inactive continuation templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent.
- **`14/14`** archives (`365` files, `0` bad), **`599/599`** protected files, external V6 DLL (`dc936f93...`), **`21/21`** V9 pins, **`912`** followup records, `empirical-analysis.json` (`267a4f27...`), `attempt.slot-3.json` absent, `verify-design.mjs` **`27/27`** checks & **`45/45`** invalid rejected.

---

## 5. Single Next Action

Independently review R1.2, and keep **live Windows V6 process-tree containment**, real-engine `simulateRegionalV2` execution, Windows non-deletable pin provider, fresh inactive packet generation, and execution approval on hold pending separate owner authorization.
