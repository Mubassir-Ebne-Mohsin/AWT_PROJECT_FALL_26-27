# Region Lab Confirmatory — Windows Integration Design R8 (Source-Only, Inactive)

- **Date:** 2026-12-29
- **Supersedes:** [`REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R7.md`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R7.md) (all 9 R7 artifacts preserved unchanged on disk)
- **Status:** **`DESIGN_ONLY_INACTIVE`** (`verify-design.mjs`: **`8/8` positive checks PASS incl. `20/20` synthetic protocol tests in `280.77 ms` and `37/37` `BEHAVIORAL` mutations**, **`38/38` negative design mutations REJECTED**)
- **Audit directory:** [`docs/audit/region-lab-calibration-windows-integration-design-r8/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r8/)
- **Scope disclosures:** `liveOsEnforcement: UNVERIFIED` · `liveProducerCompatibility: UNVERIFIED` · `nativeCompiled: false` · `nativeLoaded: false` · `realProcessesSpawned: false` · `jobObjectsCreated: false` · `attemptsAuthorized: 0` · `automaticRetry: false` · frozen P12 inactive (`a72af3d5...`, `37/37` pins, `6/6` templates, `runs/` & `attempts/` absent). Option C storage policy remains the only owner-approved policy change.

## 1. Before / After — Design R7 Independent Review Findings

Independent read-only review of Design R7 verified all 18 R7 tests and 32/32 behavioral mutations, then reproduced both cleanup-timer failures and unprotected broker/tree property lookups. Design R8 resolves both findings in one clean, first-run-passing revision:

| Finding | Design R7 (Gap) | Design R8 (Correction) | Gap / Case |
|---|---|---|---|
| **1. High — Cleanup timer failure** | [`design-r7-protocol-model.mjs:383`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r7/design-r7-protocol-model.mjs#L383) called `arm(cleanupEnd)` outside the `try` block starting at `:385`, and `arm()` accepted non-function cancel handles (`123`). Scheduling throws, cancel throws, or non-function handles deadlocked the watchdog with no active timer, kept the broker alive, and leaked unhandled rejections. | Wraps the entire `enterCleanup()` body after `state = 'CLEANUP'` in `try/catch`, validates `typeof scheduleFn === 'function'` and `typeof stop === 'function'` in `arm()` (throwing `SCHEDULER_INVALID` / `SCHEDULER_CANCEL_INVALID`), and guards `disarm()` with `typeof stop === 'function'`. | `GAP-26` / `W-Q22` |
| **2. High — Broker and tree methods throw during lookup** | [`design-r7-protocol-model.mjs:118`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r7/design-r7-protocol-model.mjs#L118) checked `typeof port?.isBrokerAlive`, `typeof port?.killBroker`, and `typeof job.terminateTree` outside `try` blocks. Throwing getters deadlocked the watchdog, left the broker alive, and leaked unhandled rejections. | Performs a single property lookup inside `try/catch` and calls `fn.call(receiver)` for `clock.nowMs`, `port.isBrokerAlive`, `port.killBroker`, and `job.terminateTree` (and wraps `S1` `clock?.nowMs` / `clock?.end` lookup). Tracks `terminationAttempted` separately from `terminationRequested` and sets the primary `reason` before calling `requestTerminateTree()` on every failure path. | `GAP-27` / `W-Q23` |

## 2. Pinned Baselines & Design R8 Artifact Hashes

No existing source files, Design R1..R7 artifacts, R1.2.3 artifacts, `OwnedHostTreeV6.cs`, frozen P12, prior audits, or Stage 8/9 evidence were modified.

| Artifact | SHA-256 |
|---|---|
| Design R7 (all 9 files preserved, incl. `mutations-run1.json`) | `7d4ad80d...` / `8a7a6f40...` / `5bba24db...` / `964c59ae...` / `a78c0ca5...` / `c4c3f8a0...` / `75a49580...` / `fe738e13...` / `fc4330e5...` |
| Design R6 (8) / R5 (8) / R4 (8) / R3 (9) / R2 (5) / R1 (4) preserved | all pinned & matched on disk |
| R1.2.3 `verification.json` / `report` | `d0af8d86...` / `fdf0327a...` |
| [`OwnedHostTreeV6.cs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs) / external V6 DLL / `qual-result.json` | `18a5d437...` / `dc936f93...` / `c50286fd...` |
| Pinned `csc.exe` / `node.exe` / power helper | `eca02e6b...` / `58e74bf0...` / `78a85817...` |
| Frozen P12 `packet.json` / `approval.confirmatory.json` / `verification.json` | `a72af3d5...` / `b243cdf4...` / `6534b2d8...` |
| **R8 [`design.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r8/design.json)** | `86f66d822ecf2b70993669c3de25bcf89b2e96d2fe52c52a409073be0194ecbd` |
| **R8 [`design-r8-protocol-model.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r8/design-r8-protocol-model.mjs)** | `f82b9ca99f3796d60ccc431765b6d5ba2a8f87bd7874e5c14b3658368569583e` |
| **R8 [`design-r8-protocol.test.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r8/design-r8-protocol.test.mjs)** | `5de839af03c61fc53282abfd6c81d0ca51085bddff87c7f8d5a38b1a862cb2d7` |
| **R8 [`mutation-check.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r8/mutation-check.mjs)** | `9f67b26c4cd9ba33c7a69c8cfb157cabf7e23d323bc910fa91246686bf105c74` |
| **R8 [`mutations.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r8/mutations.json)** (`37/37`) | `f88614d0bdc8f545b844c71889f0b085913a0ff5b0043e26e2fc7bcfd7548de1` |
| **R8 [`verify-design.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r8/verify-design.mjs)** | `6f2ce9348253714fd31e70606d95f62af579cffe2c8d996e6a5eda822c753989` |
| **R8 [`design-checks.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r8/design-checks.json)** | `116279bff917da2e2c72b11256b98912f759f333c15ac0d1a1005e3a3795a033` |

## 3. Summary (`GAP-1..GAP-27`, `36` Qualification Cases)

- **Contract 1 (`S1..S6 -> W1..W4 -> C1..C6 -> F1`):** Carries forward all R7 guarantees plus fully wrapped `enterCleanup()` transition with immediate scheduler cancel-handle validation (`GAP-26`) and protected single property lookup + `fn.call(receiver)` for `clock.nowMs`, `port.isBrokerAlive`, `port.killBroker`, and `job.terminateTree` (`GAP-27`).
- **Contract 2 (`hParentPin` + observable convergence):** Unchanged from R4..R7 (`CreateFileW(GENERIC_READ, FILE_SHARE_READ)`, `DuplicateHandle` `hParentPin`, re-ordered re-hash before `IMMEDIATELY_BEFORE_UNLINK`, conservative post-unlink outcome `POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED`, non-swallowed `pin.release()`).
- **Contract 3 (`36` cases):** `W-Q1..W-Q23`, `P-Q1..P-Q10`, `E-Q1..E-Q3`, unchanged host preconditions and `180/180/180/30/120 s` verifier limits.

## 4. Offline Verification, Behavioral Mutations & Preservation (`design-checks.json`)

- **Command:** `node --max-old-space-size=256 docs/audit/region-lab-calibration-windows-integration-design-r8/verify-design.mjs` (**first run clean**, exit `0`, `17 s`)
- **Positive checks (`8/8 PASS`):**
  1. `design_schema_and_invariants`
  2. `baseline_repo_pins_match_disk` (all R7/R6/R5/R4/R3/R2/R1 files, R1.2.3, `OwnedHostTreeV6.cs`, V6 qual/DLL, `csc.exe`, `node.exe`, power helper, frozen P12)
  3. `gap_source_refs_exist_on_disk` (all 27 gaps + exact R7 anchors for `GAP-26` `:383`/`:385` and `GAP-27` `:118`)
  4. `owned_host_v6_cs_constants_match_design`
  5. `p12_inactive_and_37_pins_intact` (`37/37` pins, `6/6` inactive templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent)
  6. `preservation_archives_protected_v9_empirical_design` (`14` archives / `365` files, `599` protected, V6 DLL, `21` V9 pins, `912` records, `empirical-analysis.json`, slot-3 absent, confirmatory `verify-design.mjs` `27/27` & `45/45`)
  7. `synthetic_protocol_tests_r8` (**`20/20 PASS`** strict TAP, `parentElapsedMs: 280.77 ms <= 180,000 ms`, `30 s` syntax, `256 MiB`, concurrency `1`)
  8. `behavioral_mutations_r8` (**`37/37 BEHAVIORAL`**, `baselineDurationMs: 251.66 ms`, every mutant `210.93–296.69 ms <= 120,000 ms`, `0` survivors/syntax/timeouts)
- **Negative in-memory design mutations (`38/38 REJECTED`):** all 34 from R7 plus `allow_unwrapped_cleanup_arm`, `allow_invalid_scheduler_cancel_handle`, `allow_unprotected_broker_method_lookup`, and `drop_wq23_case`.

## 5. Next Step

Stop after this design handoff. Ready for **independent read-only review** of Design R8 before requesting separate explicit owner authorization to implement `GAP-1..GAP-27` in a post-R1.2.3 candidate and compile/qualify the CLR V6 broker and Win32 pin helper in disposable temporary directories.
