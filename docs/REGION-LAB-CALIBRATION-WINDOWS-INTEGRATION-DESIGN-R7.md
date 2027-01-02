# Region Lab Confirmatory — Windows Integration Design R7 (Source-Only, Inactive)

- **Date:** 2026-12-29
- **Supersedes:** [`REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R6.md`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R6.md) (all 8 R6 artifacts preserved unchanged on disk)
- **Status:** **`DESIGN_ONLY_INACTIVE`** (`verify-design.mjs`: **`8/8` positive checks PASS incl. `18/18` synthetic protocol tests in `235.55 ms` and `32/32` `BEHAVIORAL` mutations**, **`34/34` negative design mutations REJECTED**)
- **Audit directory:** [`docs/audit/region-lab-calibration-windows-integration-design-r7/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r7/)
- **Scope disclosures:** `liveOsEnforcement: UNVERIFIED` · `liveProducerCompatibility: UNVERIFIED` · `nativeCompiled: false` · `nativeLoaded: false` · `realProcessesSpawned: false` · `jobObjectsCreated: false` · `attemptsAuthorized: 0` · `automaticRetry: false` · frozen P12 inactive (`a72af3d5...`, `37/37` pins, `6/6` templates, `runs/` & `attempts/` absent). Option C storage policy remains the only owner-approved policy change.

## 1. Before / After — Design R6 Read-Only Self-Audit Findings

The adversarial read-only self-audit of Design R6 passed all 15 existing R6 tests, then reproduced two high-severity defects and one medium defense-in-depth gap in memory. Design R7 resolves all three with targeted synthetic regressions and `32/32` disposable-temp-dir behavioral code mutations:

| Finding | Design R6 (Gap) | Design R7 (Correction) | Gap / Case |
|---|---|---|---|
| **1. High — Invalid/backward clock readings and mutable `clock.end`** | [`design-r6-protocol-model.mjs:41`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r6/design-r6-protocol-model.mjs#L41) read `clock.nowMs()` and `clock.end` without type/finiteness/monotonicity checks. `NaN`, `null`, backward steps (`45000 → 500`), and `clock.end = Infinity` bypassed deadlines and returned `ok: true`, `eligibleForContinuation: true`. | Validates `typeof clock?.nowMs === 'function'` and finite numeric `clock.end`/`start` synchronously in `S1` (throwing **`OBSERVER_CLOCK_INVALID`** with `0` port/scheduler calls), captures immutable **`slotEnd`** once, routes every subsequent read through latched monotonic **`readClock()`**, includes `clockInvalid: clockFault`, and fails closed in `settle()` retaining `study.lock.json`. | `GAP-23` / `W-Q19` |
| **2. High — Synchronous throw inside `FINAL_VERIFY` deadlocks** | If `clock.nowMs()` or `scheduler.at()` threw after `state = 'FINAL_VERIFY'` ([`:205`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r6/design-r6-protocol-model.mjs#L205)), the exception unwound into `enterCleanup()`'s catch, which re-called `runFinalVerify()` and returned immediately, leaving the outer promise unsettled forever (`settledB: false`). | Wraps the entire `runFinalVerify()` body in an outer `try/catch` that calls best-effort `requestTerminateTree()`, `killBrokerOnce()`, and `settle(false, ...)` on any thrown error, preventing re-entry deadlock. | `GAP-24` / `W-Q20` |
| **3. Medium — S5 rejection skips `job.terminateTree()`** | On S5 rejection (e.g. `limits.killOnJobClose: false`), [`design-r6-protocol-model.mjs:559`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r6/design-r6-protocol-model.mjs#L559) called `killBrokerOnce()` without first calling `job.terminateTree()` (`terminateCalls: 0`). Without `KILL_ON_JOB_CLOSE`, killing the broker alone does not terminate the suspended child on Windows. | Wraps `job.terminateTree()` in `try/catch` inside `requestTerminateTree()`, records the primary startup error reason before cleanup, and invokes `requestTerminateTree()` before `killBrokerOnce()` on `S3`/`S5` deadlines, startup `catch`, and timer-callback failures. | `GAP-25` / `W-Q21` |

## 2. Pinned Baselines & Design R7 Artifact Hashes

No existing source files, Design R1..R6 artifacts, R1.2.3 artifacts, `OwnedHostTreeV6.cs`, frozen P12, prior audits, or Stage 8/9 evidence were modified.

| Artifact | SHA-256 |
|---|---|
| Design R6 (all 8 files preserved) | `b1daceee...` / `8fa65902...` / `b390da7c...` / `aeff4b8e...` / `8277744c...` / `3d28e1fe...` / `541a6f00...` / `5738fd0e...` |
| Design R5 (8) / R4 (8) / R3 (9) / R2 (5) / R1 (4) preserved | all pinned & matched on disk |
| R1.2.3 `verification.json` / `report` | `d0af8d86...` / `fdf0327a...` |
| [`OwnedHostTreeV6.cs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs) / external V6 DLL / `qual-result.json` | `18a5d437...` / `dc936f93...` / `c50286fd...` |
| Pinned `csc.exe` / `node.exe` / power helper | `eca02e6b...` / `58e74bf0...` / `78a85817...` |
| Frozen P12 `packet.json` / `approval.confirmatory.json` / `verification.json` | `a72af3d5...` / `b243cdf4...` / `6534b2d8...` |
| **R7 [`design.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r7/design.json)** | `8a7a6f40cd04d75dc96a56923ecf40328c4ee13cadf8a9b8123a375fab8fd177` |
| **R7 [`design-r7-protocol-model.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r7/design-r7-protocol-model.mjs)** | `5bba24db7b65938d5cfa47caf1a2245a043615b6dec8bf32e1aece3ffeb37758` |
| **R7 [`design-r7-protocol.test.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r7/design-r7-protocol.test.mjs)** | `964c59ae898ed9b47612fce9ad65ea29e0cdb9f39f03aa646a2c9fc0a75b72bf` |
| **R7 [`mutation-check.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r7/mutation-check.mjs)** | `a78c0ca5dedbc6640d03fe818ebc8dece6af085525f5709660e2815a34a194ce` |
| **R7 [`mutations.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r7/mutations.json)** (`32/32`) | `c4c3f8a0aca3f8d7c3e48c6d10b9e92077a5f00bef77e4c7539ed715d8557286` |
| **R7 [`mutations-run1.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r7/mutations-run1.json)** (`31/32`, retained) | `75a495800e997b5403a2cfd4fe2bf7a4600e4bda97e7b4bda40b3ab1e0e7f07e` |
| **R7 [`verify-design.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r7/verify-design.mjs)** | `fe738e137c73af5234257e46c9c3b8a7b91f04ff142e98addd93847662240599` |
| **R7 [`design-checks.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r7/design-checks.json)** | `fc4330e5f9180a25469d62e8629a258a4cac03d2439aa682da43d307e4aab6ca` |

## 3. Summary (`GAP-1..GAP-25`, `34` Qualification Cases)

- **Contract 1 (`S1..S6 -> W1..W4 -> C1..C6 -> F1`):** Carries forward all R6 guarantees plus upfront & latched monotonic finite clock validation with immutable `slotEnd` (`GAP-23`), non-deadlocking `FINAL_VERIFY` outer `try/catch` (`GAP-24`), and best-effort `requestTerminateTree()` (catching throws) before `killBrokerOnce()` on startup/`S5` rejection (`GAP-25`).
- **Contract 2 (`hParentPin` + observable convergence):** Unchanged from R4/R5/R6 (`CreateFileW(GENERIC_READ, FILE_SHARE_READ)`, `DuplicateHandle` `hParentPin`, re-ordered re-hash before `IMMEDIATELY_BEFORE_UNLINK`, conservative post-unlink outcome `POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED`, non-swallowed `pin.release()`).
- **Contract 3 (`34` cases):** `W-Q1..W-Q21`, `P-Q1..P-Q10`, `E-Q1..E-Q3`, unchanged host preconditions and `180/180/180/30/120 s` verifier limits.

## 4. Offline Verification, Behavioral Mutations & Preservation (`design-checks.json`)

- **Command:** `node --max-old-space-size=256 docs/audit/region-lab-calibration-windows-integration-design-r7/verify-design.mjs` (exit `0`, `14 s`)
- **Initial failures retained & resolved:**
  1. First `verify-design.mjs` run failed 2 of 18 tests: (a) Test 16 `tok-wq19-mut-end` set `clock.set(originalEnd - 10)` before `VALID_EXIT`, hitting `ENGINE_WALL_EXCEEDED` before reaching `FINAL_VERIFY` (fixed to `1000 + 10000`); (b) Test 18 `tok-wq21-throw-term` surfaced `TREE_TERMINATION_FAILED` instead of `JOB_LIMITS_INVALID` because `requestTerminateTree()` ran before `reason ??= String(err?.message ?? 'STARTUP_ERROR')` in the startup `catch` block (fixed reason precedence in `design-r7-protocol-model.mjs` and aligned `wd-skip-s5-terminate-tree` needle).
  2. First mutation run timed out on `wd-skip-clock-finiteness-check` because Test 16 `badMidValues` did not deliver `VALID_EXIT` / fire fake timer when `NaN` bypassed the `afterVerify === null` check (fixed with exit + timer fallback).
  3. Next mutation run (`mutations-run1.json` `75a49580...`, retained) scored `31/32` with `wd-read-mutable-clock-end` surviving because `cleanupEnd < originalEnd` caught `originalEnd + 1` even when `clock.end` became `Infinity`. Added a downward `clock.end = 1500` immutability subtest to Test 16 (`W-Q19`), proving `slotEnd` captured in `S1` is honored during `FINAL_VERIFY`.
- **Positive checks (`8/8 PASS`):**
  1. `design_schema_and_invariants`
  2. `baseline_repo_pins_match_disk` (all R6/R5/R4/R3/R2/R1 files, R1.2.3, `OwnedHostTreeV6.cs`, V6 qual/DLL, `csc.exe`, `node.exe`, power helper, frozen P12)
  3. `gap_source_refs_exist_on_disk` (all 25 gaps + exact R6 anchors for `GAP-23` `:41`, `GAP-24` `:205`, and `GAP-25` `:559`)
  4. `owned_host_v6_cs_constants_match_design`
  5. `p12_inactive_and_37_pins_intact` (`37/37` pins, `6/6` inactive templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent)
  6. `preservation_archives_protected_v9_empirical_design` (`14` archives / `365` files, `599` protected, V6 DLL, `21` V9 pins, `912` records, `empirical-analysis.json`, slot-3 absent, confirmatory `verify-design.mjs` `27/27` & `45/45`)
  7. `synthetic_protocol_tests_r7` (**`18/18 PASS`** strict TAP, `parentElapsedMs: 235.55 ms <= 180,000 ms`, `30 s` syntax, `256 MiB`, concurrency `1`)
  8. `behavioral_mutations_r7` (**`32/32 BEHAVIORAL`**, `baselineDurationMs: 238.44 ms`, every mutant `197.71–258.99 ms <= 120,000 ms`, `0` survivors/syntax/timeouts)
- **Negative in-memory design mutations (`34/34 REJECTED`):** all 30 from R6 plus `disable_monotonic_finite_clock`, `allow_mutable_slot_end`, `allow_final_verify_deadlock`, and `skip_startup_rejection_terminate_tree`.

## 5. Next Step

Stop after this design handoff. Ready for **independent read-only review** of Design R7 before requesting separate explicit owner authorization to implement `GAP-1..GAP-25` in a post-R1.2.3 candidate and compile/qualify the CLR V6 broker and Win32 pin helper in disposable temporary directories.
