# Region Lab Confirmatory — Windows Integration Design R3 (Source-Only, Inactive)

- **Date:** 2026-12-28
- **Supersedes:** [`REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R2.md`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R2.md) (preserved unchanged on disk)
- **Status:** **`DESIGN_ONLY_INACTIVE`** (`verify-design.mjs`: **`8/8` positive checks PASS incl. `8/8` synthetic protocol tests in `144.34 ms` and `14/14` `BEHAVIORAL` mutations**, **`18/18` negative design mutations REJECTED**)
- **Audit directory:** [`docs/audit/region-lab-calibration-windows-integration-design-r3/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r3/)
- **Scope disclosures:** `liveOsEnforcement: UNVERIFIED` · `liveProducerCompatibility: UNVERIFIED` · `nativeCompiled: false` · `nativeLoaded: false` · `realProcessesSpawned: false` · `jobObjectsCreated: false` · `attemptsAuthorized: 0` · `automaticRetry: false` · frozen P12 inactive (`a72af3d5...`, `37/37` pins, `6/6` templates, `runs/` & `attempts/` absent). Option C storage policy remains the only owner-approved policy change.

## 1. Before / After — Design R2 Independent Review Findings

Independent read-only review of Design R2 left two findings blocking Windows implementation. Design R3 closes both with a single continuous watchdog lifecycle, parent-owned `DuplicateHandle` lock survival across `unlinkSync`, re-ordered collection re-hashing, a four-phase pin-helper failure matrix, synthetic regressions, and `14/14` disposable-temp-dir behavioral code mutations:

| Finding | Design R2 (Gap) | Design R3 (Correction) | Gap / Case |
|---|---|---|---|
| **1. Watchdog test declares success too early & rejects async `verify()`** | Split startup/cleanup models; [`design-r2-protocol.test.mjs:54`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r2/design-r2-protocol.test.mjs#L54) called `port.verify()` without `await`, called `port.openSuspended()` (`:56`) even when verification finished after `workEnd`, and returned `ok: true` / `eligibleForContinuation: true` immediately upon `job.resume()` (`:68`), cancelling the deadline. | Single continuous **`S1..S6 -> W1..W3 -> C1..C6 -> F1`** lifecycle in `runUnifiedWatchdogLifecycle()`: `await port.verify()` (sync or async), recheck `clock.nowMs() < workEnd` **before** `openSuspended()` and **before** `resume()`, keep original `workEnd` timer armed after `resume()` until `exit` or `ENGINE_WALL_EXCEEDED`, execute `C1..C5` inside the same sequence, and run mandatory post-cleanup `F1` `await port.verify()`. | `GAP-13` / `W-Q11` |
| **2. Pin-helper crash timing gap between final check, re-hash, and `unlinkSync`** | [`storage-store.mjs:1562`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/storage-store.mjs#L1562) runs `verifyPinIntact('BEFORE_UNLINK')` before the slow re-open/SHA-256 re-hash (`:1563-1580`) and `unlinkSync` (`:1584`). Helper death dropped the OS lock, and R2's Phase 1 promised every pre-deletion crash preserved raw stdout. | **`DuplicateHandle` (`DUPLICATE_SAME_ACCESS`)** duplicates the helper's `CreateFileW(GENERIC_READ, FILE_SHARE_READ)` handle into the parent Node process as **`hParentPin`** during `acquireReadPin` (fail-closed if duplication fails). Re-order slow collection re-hash **before** `verifyPinIntact('IMMEDIATELY_BEFORE_UNLINK')`. Split Phase 1 into **Phase 1A** (crash before/during re-hash → raw preserved) and **Phase 1B** (crash immediately after final check before/during `unlinkSync` → `hParentPin` keeps collection OS-locked with `EBUSY`; raw stdout **never** claimed preserved; reservation + lock retained; `FAILED`; manual hash audit). | `GAP-14` / `P-Q10` |

## 2. Pinned Baselines & Design R3 Artifact Hashes

No existing source files, Design R1/R2 artifacts, R1.2.3 artifacts, `OwnedHostTreeV6.cs`, frozen P12, prior audits, or Stage 8/9 evidence were modified.

| Artifact | SHA-256 |
|---|---|
| Design R2 [`REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R2.md`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R2.md) (preserved) | `80e4299947bad5eb0ffcfefcecba7669aa8ed863f806fdd1b6d28f1ddabe0eb7` |
| Design R2 [`design.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r2/design.json) (preserved) | `7f7f62a8ed9ef0535457abc54bd61b998e035a29d0c7036f86fa7e9b37f539ce` |
| Design R2 [`design-r2-protocol.test.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r2/design-r2-protocol.test.mjs) (preserved) | `5a3ebba3b44ec7bca8a3db213d4c8ee7e37adc0bb04a3726ac5b61a60835eb35` |
| Design R2 [`verify-design.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r2/verify-design.mjs) (preserved) | `de9948e5267912e626332e573e8bb52ce1beb13a87d55ea51437922c0be3d921` |
| Design R2 [`design-checks.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r2/design-checks.json) (preserved) | `e215ce37397c51422bb34aab4e1bc56f566fc422227f71fa0739be63cb3e84ea` |
| Design R1 (all 4 files preserved) | `01ebacbd...` / `6b6d24d4...` / `78be6e17...` / `3f1c1e36...` |
| R1.2.3 [`verification.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.3/verification.json) / [`report`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/REGION-LAB-CALIBRATION-CONFIRMATORY-OBSERVER-WATCHDOG-R1.2.3.md) | `d0af8d86...` / `fdf0327a...` |
| [`OwnedHostTreeV6.cs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs) / external V6 DLL / `qual-result.json` | `18a5d437...` / `dc936f93...` / `c50286fd...` |
| Pinned `csc.exe` / `node.exe` / power helper | `eca02e6b...` / `58e74bf0...` / `78a85817...` |
| Frozen P12 `packet.json` / `approval.confirmatory.json` / `verification.json` | `a72af3d5...` / `b243cdf4...` / `6534b2d8...` |
| **R3 [`design.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r3/design.json)** | `115ab2ba36a842ec6530888a7ca0005e22efcc706dd5f63a4c609c2cbe441ad1` |
| **R3 [`design-r3-protocol-model.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r3/design-r3-protocol-model.mjs)** | `b1aeebfa5143f6264340b18089938be7ee9bed30c2b4518a927cd93c0eb153cb` |
| **R3 [`design-r3-protocol.test.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r3/design-r3-protocol.test.mjs)** | `fec5caaedae5b87b6d2cc12d8b62cf899476fa420b0c6ef5f226fc69012fd032` |
| **R3 [`mutation-check.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r3/mutation-check.mjs)** | `db98ee0be812f10463bda1a1f291ae79adef847f966d1d0e2688f70493dd31c0` |
| **R3 [`mutations.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r3/mutations.json)** (final `14/14`) | `25b88e2a796604d7339d31ecce79fa0312754c4752ff9b2b7ffd2fbab4414e7f` |
| **R3 [`mutations-run1.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r3/mutations-run1.json)** (initial `13/14`, retained) | `f82bdf573dedd5b6142a8a940c9cb49378e0bdb9e21777bb3514226aca48097a` |
| **R3 [`verify-design.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r3/verify-design.mjs)** | `125b9898be10f0e9f4625ba98be63b4d8207dd6f28ef9c5d6a292e24a7dc1828` |
| **R3 [`design-checks.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r3/design-checks.json)** | `b005f619233b9135ce7976e462ae44ac8ead4e9632d7d845d115e50c68c50c63` |

## 3. Contract 1 — Unified Continuous Lifecycle (`S1..S6 -> W1..W3 -> C1..C6 -> F1`)

All V6 containment parameters remain unchanged (`0x2308` / `KILL_ON_JOB_CLOSE`, `268,435,456` B commit cap, `--max-old-space-size=128`, `PeakJobCommitBytes <= 201,326,592` B / 192 MiB, `ActiveProcessLimit = 2`, strict 4-var env, `<= 32,766`-char argv, `NUL` stdin, `<= 2,097,152` B `event.frame`, `45,000 ms` work / `30,000 ms` cleanup, `WeakMap` live registration).

| Phase | Step | Owner | Rule |
|---|---|---|---|
| **Startup** | `S1` | Parent | Verify `clock.end - start >= 75,000`; compute `workEnd = Math.min(clock.end, start + 45,000)`. |
| **Startup** | `S2` | Parent | Enter `LAUNCHING` and arm independent `arm(workEnd)` **before** `port.verify()` / `openSuspended()`. |
| **Startup** | `S3` | Parent | `await port.verify()` (sync or async); recheck `done` and `clock.nowMs() < workEnd` **before** calling `openSuspended()`. Late verify kills broker, retains lock, returns `STARTUP_DEADLINE_EXCEEDED` without calling `openSuspended()`. |
| **Startup** | `S4` | Parent + Broker | `await port.openSuspended(...)` awaiting `suspended_ready`. Expiry kills broker (`KILL_ON_JOB_CLOSE`), retains lock, returns `STARTUP_DEADLINE_EXCEEDED`. |
| **Startup** | `S5` | Parent | Validate identity (`assignedBeforeResume`, `killOnClose`, `dllSha256`, `token`), V6 limit readback, `done === false`, and `clock.nowMs() < workEnd` **before** `resume()`. |
| **Startup** | `S6` | Parent | Transition `LAUNCHING -> WORK` keeping original `workEnd` timer armed; `await job.resume(receive)`. **Never** return `ok: true` or cancel `workEnd` on `resume()`. |
| **Work** | `W1` | Parent | Wait in `WORK` under original `workEnd`; ignore stale tokens and `progress` events without extending `workEnd`. |
| **Work** | `W2` | Parent | On `workEnd` expiry (including a resumed job that never exits), enter `CLEANUP` with `ENGINE_WALL_EXCEEDED`, call `terminateTree()`, arm `cleanupEnd = Math.min(now, workEnd) + 30,000`, never returning `ok: true`. |
| **Work** | `W3` | Parent | Valid matching-token `exit` (`now <= workEnd`, `exitCode === 0`, `signal === null`, `timedOut === false`, `terminationError === 0`, valid `<= 2 MiB` JSON `SUCCESS\|ERROR` frame) enters `CLEANUP` with `reason: null`. |
| **Cleanup** | `C1..C4` | Broker | `HasExited` (`C1`) → bounded stdout read & close stdio (`C2`) → `OwnedTree.CloseVerified()` closing `hJob`/`hProcess`/`hThread` (`C3`) → remove `ownedDirectory` + `stat+readdir` (`C4`, strictly after `C3`; parent rejects `tempRemoved && !nativeHandlesClosed`). |
| **Cleanup** | `C5` | Parent + Broker | After `complete(proof) === true` and within `cleanupEnd`, `await job.release()` finalizes session correlation only (`{ released: true, closedNativeHandles: false, deletedTempDir: false }`). |
| **Cleanup** | `C6` | Parent | Any disconnect before `C3`, between `C3`–`C4`, or between `C4`–`C5` (incl. pending `release()`) fails closed (`clean: false`), retains `study.lock.json`, blocks continuation and retry. |
| **Final** | `F1` | Parent | Mandatory post-cleanup `await port.verify()` even if earlier phases failed. Any failure/throw overrides to `{ ok: false, reason: 'FINAL_BINDING_FAILED', studyLockRetained: true, eligibleForContinuation: false, result: null }`. |

## 4. Contract 2 — Parent Handle Survival (`hParentPin`) & Four-Phase Pin Failure Matrix

- **Win32 survival mechanism:** During `acquireReadPin`, duplicate the helper's `CreateFileW(GENERIC_READ [0x80000000], FILE_SHARE_READ [0x00000001], OPEN_EXISTING [3], FILE_FLAG_OPEN_REPARSE_POINT | FILE_ATTRIBUTE_NORMAL [0x00200080])` handle into the parent Node process via `DuplicateHandle(..., DUPLICATE_SAME_ACCESS)` as **`hParentPin`**. Fail closed before `unlinkSync` if duplication fails. On clean `pin.release()`, close `hParentPin` via `DuplicateHandle(hParent, hParentPin, NULL, NULL, 0, FALSE, DUPLICATE_CLOSE_SOURCE)` (OS reclaims on parent exit after fail-closed abort).
- **Re-ordered pre-unlink sequence:** Move slow `lstatSync` + `openSync` + `readAllFromFd` + SHA-256 re-hash (`r1.2.3/storage-store.mjs:1563-1580`) **before** `verifyPinIntact('IMMEDIATELY_BEFORE_UNLINK')`, collapsing the undetected crash window to the immediate syscall interval.
- **Trust gate addition:** `TRUSTED_PIN_PROVIDERS` WeakMap now also requires `duplicatesHandleIntoParent === true`.

| Phase | Source Anchor (`r1.2.3/storage-store.mjs`) | OS Lock Survival | Raw Stdout State | `rawDeleted` | Cleanup Outcome | Reservation | `disposed` | `study.lock.json` | Batch / Grant | Manual Audit |
|---|---|---|---|---|---|---|---|---|---|---|
| **Phase 1A: Pre-final check** (`AFTER_OPEN`, during re-hash, `IMMEDIATELY_BEFORE_UNLINK`) | Line `1562` (before `unlinkSync`) | Helper + `hParentPin` | **`PRESERVED`** | `false` | `RAW_STILL_PRESENT` | Retained | `false` | Retained | `FAILED` / none | No |
| **Phase 1B: After final check, before/during `unlinkSync`** | Line `1584` | **`hParentPin` keeps collection `EBUSY`** | **Deleted or uncertain (never claimed preserved)** | `true` or `null` | `POST_UNLINK_PIN_HELPER_DEAD_PROTECTED_BY_PARENT_HANDLE` or `UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED` | Retained conservatively | `false` | Retained | `FAILED` / none | **Yes (disk hash audit)** |
| **Phase 2: Post-deletion** (`AFTER_UNLINK`, `AFTER_UNCERTAIN_UNLINK`, `AFTER_UNLINK_RECOVERY`) | Lines `1709`, `1775` | `hParentPin` if still held | **Deleted or uncertain (never claimed preserved)** | `true` or `null` | `POST_UNLINK_PIN_BREACHED_RAW_DELETED` or `UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED` | Retained conservatively | `false` | Retained | `FAILED` / none | **Yes (disk hash audit)** |
| **Phase 3: During `pin.release()`** | Line `1824` (**must not swallow**) | Helper force-killed | Unchanged by release error | Prior value | `pinReleaseFailed: true` | Prior value | Prior value (batch fails) | **Retained** | `FAILED` / `eligibleForContinuation: false` / none | **Yes** |

## 5. Complete Gap Matrix (`GAP-1`..`GAP-14`) & Qualification Cases (`24`)

`GAP-1..GAP-12` remain as documented in Design R2 (with `GAP-7`, `GAP-9`, `GAP-10`, `GAP-11`, `GAP-12` updated to link the new R3 cases), plus:

| ID | Severity | Area | Source Reference | Resolution Summary | Cases |
|---|---|---|---|---|---|
| **`GAP-13`** | **HIGH** | R2 test finishes early on `resume()` & rejects async `verify()` | [`design-r2-protocol.test.mjs:54`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r2/design-r2-protocol.test.mjs#L54) | Unified `S1..S6 -> W1..W3 -> C1..C6 -> F1` supporting async `port.verify()`, deadline rechecks before `openSuspended()`/`resume()`, no finish on `resume()`, mandatory `F1` | **`W-Q11`** |
| **`GAP-14`** | **CRITICAL** | Helper death window between final check, re-hash & `unlinkSync` | [`storage-store.mjs:1562`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/storage-store.mjs#L1562) | `DuplicateHandle` (`hParentPin`) keeps `FILE_SHARE_READ` lock alive across `unlinkSync`; re-order re-hash before `IMMEDIATELY_BEFORE_UNLINK`; honest Phase 1B semantics | **`P-Q10`** |

Qualification matrix (`24` cases, unchanged host preconditions: `x64`, `2,048/1,536 MiB`, `4` CPUs, `AC Online`, `500/1,000 ms` monitor, `64 MiB` cap, `automaticRetry: false`, `180/180/180/30/120 s`, `256 MiB`, concurrency `1`):
- **Watchdog / V6 (`W-Q1`..`W-Q11`):** `W-Q1`–`W-Q10` carried from R2; **`W-Q11`** continuous lifecycle, resumed non-exiting job hits `ENGINE_WALL_EXCEEDED`, async `port.verify()` timely & late (skips `openSuspended()`), late `openSuspended()` skips `resume()`, failing `F1` overrides to `FINAL_BINDING_FAILED`.
- **Win32 Pin (`P-Q1`..`P-Q10`):** `P-Q1`–`P-Q9` carried from R2 (`P-Q6` drops both `hPin` and `hParentPin`; `P-Q7` covers Phase 1A incl. re-hash & `DuplicateHandle` failure); **`P-Q10`** Phase 1B helper death immediately after `IMMEDIATELY_BEFORE_UNLINK` preserves `EBUSY` OS lock via `hParentPin` while failing closed without claiming raw stdout preserved.
- **Live Producer Smoke (`E-Q1`..`E-Q3`):** unchanged from R1/R2.

## 6. Offline Verification, Behavioral Mutations & Preservation (`design-checks.json`)

- **Command:** `node --max-old-space-size=256 docs/audit/region-lab-calibration-windows-integration-design-r3/verify-design.mjs`
- **Positive checks (`8/8 PASS`):**
  1. `design_schema_and_invariants`
  2. `baseline_repo_pins_match_disk` (all 5 R2 files, all 4 R1 files, R1.2.3, `OwnedHostTreeV6.cs`, V6 qual/DLL, `csc.exe`, `node.exe`, power helper, frozen P12)
  3. `gap_source_refs_exist_on_disk` (all 14 gaps + exact content anchors for `GAP-10..GAP-14`)
  4. `owned_host_v6_cs_constants_match_design`
  5. `p12_inactive_and_37_pins_intact` (`37/37` pins, `6/6` inactive templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent)
  6. `preservation_archives_protected_v9_empirical_design` (`14` archives / `365` files, `599` protected, V6 DLL, `21` V9 pins, `912` records, `empirical-analysis.json`, slot-3 absent, confirmatory `verify-design.mjs` `27/27` & `45/45`)
  7. `synthetic_protocol_tests_r3` (**`8/8 PASS`** strict TAP, `parentElapsedMs: 144.34 ms <= 180,000 ms`, `30 s` syntax, `256 MiB`, concurrency `1`)
  8. `behavioral_mutations_r3` (**`14/14 BEHAVIORAL`**, `baselineDurationMs: 144.73 ms`, every mutant `136–170 ms <= 120,000 ms`, `0` survivors/syntax/timeouts)
- **Initial failure retained & fixed:** First run (`mutations-run1.json`, `f82bdf57...`) scored `13/14` (`wd-drop-post-open-deadline` timed out at `120 s` because Test 3c awaited a fake timer that was never fired). Fixed Test 3c to flush microtasks and fire the active fake timer if still pending, and tightened the `pin-drop-reservation-on-phase1b` target needle to match the `AFTER_UNLINK` catch block specifically; final run scored `14/14 BEHAVIORAL`.
- **Negative in-memory design mutations (`18/18 REJECTED`):** all 14 from R2 plus `finish_on_resume_without_exit`, `allow_open_suspended_after_late_verify`, `disable_parent_handle_duplication`, and `hash_after_final_pre_unlink_check`.

## 7. Next Step

Stop after this design handoff. Ready for **independent read-only review** of Design R3 before requesting separate authorization to implement `GAP-1..GAP-14` in a post-R1.2.3 candidate and compile/qualify the CLR V6 broker and Win32 pin helper in disposable temporary directories.
