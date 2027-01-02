# Region Lab Confirmatory — Windows Integration Design R4 (Source-Only, Inactive)

- **Date:** 2026-12-28
- **Supersedes:** [`REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R3.md`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R3.md) (all 9 R3 artifacts preserved unchanged on disk)
- **Status:** **`DESIGN_ONLY_INACTIVE`** (`verify-design.mjs`: **`8/8` positive checks PASS incl. `10/10` synthetic protocol tests in `256.54 ms` and `18/18` `BEHAVIORAL` mutations**, **`22/22` negative design mutations REJECTED**)
- **Audit directory:** [`docs/audit/region-lab-calibration-windows-integration-design-r4/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r4/)
- **Scope disclosures:** `liveOsEnforcement: UNVERIFIED` · `liveProducerCompatibility: UNVERIFIED` · `nativeCompiled: false` · `nativeLoaded: false` · `realProcessesSpawned: false` · `jobObjectsCreated: false` · `attemptsAuthorized: 0` · `automaticRetry: false` · frozen P12 inactive (`a72af3d5...`, `37/37` pins, `6/6` templates, `runs/` & `attempts/` absent). Option C storage policy remains the only owner-approved policy change.

## 1. Before / After — Design R3 Independent Review Findings

Independent read-only review of Design R3 reproduced two high-severity watchdog findings and noted one observable-classification clarification in the pin model. Design R4 resolves all three cleanly with focused regressions and `18/18` disposable-temp-dir behavioral code mutations:

| Finding | Design R3 (Gap) | Design R4 (Correction) | Gap / Case |
|---|---|---|---|
| **1. High — Final verification can exceed deadline** | [`design-r3-protocol-model.mjs:62`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r3/design-r3-protocol-model.mjs#L62) called `disarm()` (`:67`) before awaiting `port.verify()` (`:73`) and never rechecked `cleanupEnd` / `300 s` `clock.end` afterward. A stalled `F1` hung with no timer, and a late `F1` past `300 s` returned `ok: true`. | Run `F1` in bounded state **`FINAL_VERIFY`** before `DONE`/`settle()`, keeping an independent deadline timer armed at **`finalVerifyEnd = Math.min(clock.end, cleanupEnd ?? (workEnd + 30000))`**. Both stalled and late (`> finalVerifyEnd` or `> clock.end`) results fail closed with **`FINAL_BINDING_DEADLINE_EXCEEDED`**, `studyLockRetained: true`, `eligibleForContinuation: false`. | `GAP-15` / `W-Q12` |
| **2. High — Valid exit can bypass `resume()` confirmation** | R3 set `state = 'WORK'` before `await job.resume(receive)` (`:343`), so `receive()` (`:256`) accepted a valid exit delivered while `resume()` was still pending and allowed continuation without the required `true` ack. | Track explicit **`resumeStatus`** (`'PENDING' \| 'CONFIRMED' \| 'FAILED'`). Buffer valid early exits received while `resume()` is pending under original `workEnd`. Require **both** `resumeStatus === 'CONFIRMED'` (`<= workEnd`) **and** `validExitReceived === true` before entering clean cleanup or reporting `ok: true`. Test pending (`RESUME_ACK_TIMEOUT`), `false` (`RESUME_FAILED`), rejected (`RESUME_FAILED`), late `> workEnd` (`RESUME_ACK_DEADLINE_EXCEEDED`), and timely `<= workEnd` acks. | `GAP-16` / `W-Q13` |
| **3. Clarification — Pin model branched on unobservable crash label** | [`design-r3-protocol-model.mjs:498`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r3/design-r3-protocol-model.mjs#L498) branched on the injected `faultPhase` label to emit distinct outcomes for helper death immediately before vs immediately after `unlinkSync`, although both are first detected at `AFTER_UNLINK`. | Zero `faultPhase` branching in parent classification. Both cases emit the **single conservative outcome `POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED`** (`rawDeleted: true`, reservation + lock retained, `disposed: false`, `manualAuditRequired: true`, `FAILED`, zero grant). `hParentPin` OS-lock survival (`EBUSY` on concurrent `unlink`/`rename`/`write`) is verified separately via harness telemetry. | `GAP-17` / `P-Q10` |

## 2. Pinned Baselines & Design R4 Artifact Hashes

No existing source files, Design R1/R2/R3 artifacts, R1.2.3 artifacts, `OwnedHostTreeV6.cs`, frozen P12, prior audits, or Stage 8/9 evidence were modified.

| Artifact | SHA-256 |
|---|---|
| Design R3 (all 9 files preserved) | `b9a586f7...` / `115ab2ba...` / `b1aeebfa...` / `fec5caae...` / `db98ee0b...` / `25b88e2a...` / `f82bdf57...` / `125b9898...` / `b005f619...` |
| Design R2 (all 5 files preserved) | `80e42999...` / `7f7f62a8...` / `5a3ebba3...` / `de9948e5...` / `e215ce37...` |
| Design R1 (all 4 files preserved) | `01ebacbd...` / `6b6d24d4...` / `78be6e17...` / `3f1c1e36...` |
| R1.2.3 [`verification.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.3/verification.json) / [`report`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/REGION-LAB-CALIBRATION-CONFIRMATORY-OBSERVER-WATCHDOG-R1.2.3.md) | `d0af8d86...` / `fdf0327a...` |
| [`OwnedHostTreeV6.cs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs) / external V6 DLL / `qual-result.json` | `18a5d437...` / `dc936f93...` / `c50286fd...` |
| Pinned `csc.exe` / `node.exe` / power helper | `eca02e6b...` / `58e74bf0...` / `78a85817...` |
| Frozen P12 `packet.json` / `approval.confirmatory.json` / `verification.json` | `a72af3d5...` / `b243cdf4...` / `6534b2d8...` |
| **R4 [`design.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r4/design.json)** | `25aa742d65bf7fca4906330a9318ff054293af242a5f3f6bf94837d371820487` |
| **R4 [`design-r4-protocol-model.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r4/design-r4-protocol-model.mjs)** | `c8c3583cfc1b5a0391c32047da49bc654d71bb965ca41417b42f98502ece28ea` |
| **R4 [`design-r4-protocol.test.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r4/design-r4-protocol.test.mjs)** | `a7b30e21d0e5bd5f041d5949d94f9a089bd5067aef3b95e45f6bc35d2bf58f19` |
| **R4 [`mutation-check.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r4/mutation-check.mjs)** | `cf23e0e5f17101d6f44cf6c8f6bd2aa3466d0fc4ee644e0c346446a19e5232a5` |
| **R4 [`mutations.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r4/mutations.json)** (`18/18`) | `4b3aab921170e444c3f0cac16de956a3e8de112d33085a75f77930b9be16b365` |
| **R4 [`verify-design.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r4/verify-design.mjs)** | `1688c814f65594b5513edc5864d9af56e6ef3ebc882aadab9be2dcea4b4a95a8` |
| **R4 [`design-checks.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r4/design-checks.json)** | `acda888c8c565b9bdc3a128098ec6759489482bb8f0b63acced08642f81e413a` |

## 3. Contract 1 — Unified Lifecycle (`S1..S6 -> W1..W4 -> C1..C6 -> F1`)

All V6 containment parameters remain unchanged (`0x2308` / `KILL_ON_JOB_CLOSE`, `268,435,456` B commit cap, `--max-old-space-size=128`, `PeakJobCommitBytes <= 201,326,592` B / 192 MiB, `ActiveProcessLimit = 2`, strict 4-var env, `<= 32,766`-char argv, `NUL` stdin, `<= 2,097,152` B `event.frame`, `45,000 ms` work / `30,000 ms` cleanup, `300,000 ms` slot limit, `WeakMap` live registration).

- **`S1..S6` (Startup):** pre-arm `workEnd` before `await port.verify()` and `await port.openSuspended()`; recheck `clock.nowMs() < workEnd` before both `openSuspended()` and `resume()`; enter `WORK` with `resumeStatus = 'PENDING'` and original `workEnd` still armed.
- **`W1..W4` (Work + Resume Confirmation):**
  - `W1`: remain in `WORK` waiting for **both** `resumeStatus === 'CONFIRMED'` (`<= workEnd`) **and** valid matching-token exit; ignore stale tokens and `progress`.
  - `W2`: `workEnd` expiry enters `CLEANUP` with `ENGINE_WALL_EXCEEDED` (or `RESUME_ACK_TIMEOUT` if `resumeStatus !== 'CONFIRMED'`), calls `terminateTree()`, and caps `cleanupEnd = Math.min(clock.end, Math.min(now, workEnd) + 30,000)`.
  - `W3`: valid exit sets `validExitReceived = true`; enters clean cleanup immediately only if `resumeStatus === 'CONFIRMED'`, otherwise buffers the early exit under original `workEnd`.
  - `W4`: `await job.resume(receive)` rejects `false` or thrown/rejected with `RESUME_FAILED`, rejects late (`> workEnd`) with `RESUME_ACK_DEADLINE_EXCEEDED`, otherwise confirms `resumeStatus = 'CONFIRMED'` and releases any buffered valid early exit.
- **`C1..C6` (Cleanup):** broker confirms `HasExited` → bounded stdout/close → `OwnedTree.CloseVerified()` (`C3`) → remove `ownedDirectory` + `stat+readdir` (`C4`) → parent `await job.release()` session correlation only (`C5`). Out-of-order `C4`-before-`C3`, invalid `release()`, and disconnects `BEFORE_C3` / `BETWEEN_C3_AND_C4` / `BETWEEN_C4_AND_C5` fail closed.
- **`F1` (Bounded Final Verify):** runs in state `FINAL_VERIFY` before `DONE`/`settle()` with an independent timer armed at `finalVerifyEnd = Math.min(clock.end, cleanupEnd ?? (workEnd + 30,000))`. Stalled or late (`> finalVerifyEnd` or `> clock.end`) verification returns `FINAL_BINDING_DEADLINE_EXCEEDED`, retains `study.lock.json`, and blocks continuation. Final `settle()` also re-checks `resumeStatus === 'CONFIRMED' && validExitReceived === true`.

## 4. Contract 2 — Observable-Only Pin Failure Matrix & `hParentPin` Survival

`DuplicateHandle(..., DUPLICATE_SAME_ACCESS)` (`hParentPin`), fail-closed duplication check, and re-ordered collection re-hash before `verifyPinIntact('IMMEDIATELY_BEFORE_UNLINK')` remain identical to R3. Only parent classification changes (`observableConvergence`):

| Observable Condition | Cleanup Outcome | `rawDeleted` | Reservation / Lock | `disposed` / Grant | Manual Audit |
|---|---|---|---|---|---|
| Caught **before** `unlinkSync` (`AFTER_OPEN`, re-hash, `IMMEDIATELY_BEFORE_UNLINK`, or `DuplicateHandle` fail) | `RAW_STILL_PRESENT` | `false` | Retained / Retained | `false` / none | No |
| Clean `unlinkSync`, then `AFTER_UNLINK` sees helper unavailable (whether death was immediately **before** or **after** `unlinkSync`) | **`POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED`** | `true` | Retained conservatively / Retained | `false` / none | **Yes** |
| Post-deletion uncertain `unlinkSync` error | `UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED` | `null` | Retained conservatively / Retained | `false` / none | **Yes** |
| `pin.release()` throw or timeout (never swallowed) | Force-kill helper; `pinReleaseFailed: true` | Prior value | Prior / **Retained** | Prior (batch `FAILED`) / `eligibleForContinuation: false` | **Yes** |

## 5. Gap Matrix (`GAP-1`..`GAP-17`) & Qualification Matrix (`26` Cases)

`GAP-1..GAP-14` carry forward from R3 (with `GAP-9`, `GAP-12`, `GAP-13`, `GAP-14` updated for R4), plus:

| ID | Severity | Area | Source Reference | Resolution | Cases |
|---|---|---|---|---|---|
| **`GAP-15`** | **HIGH** | Final verify disarms timer before `await port.verify()` | [`design-r3-protocol-model.mjs:62`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r3/design-r3-protocol-model.mjs#L62) | Bounded `FINAL_VERIFY` state with independent timer `finalVerifyEnd = Math.min(clock.end, cleanupEnd ?? (workEnd + 30000))`; reject stalled/late verify | **`W-Q12`** |
| **`GAP-16`** | **HIGH** | Valid exit bypasses pending `job.resume()` ack | [`design-r3-protocol-model.mjs:256`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r3/design-r3-protocol-model.mjs#L256) | Explicit `resumeStatus` gate buffering early exits; require timely `true` ack + valid exit; fail pending/`false`/rejected/late | **`W-Q13`** |
| **`GAP-17`** | **MEDIUM** | Pin model branches on unobservable injected label | [`design-r3-protocol-model.mjs:498`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r3/design-r3-protocol-model.mjs#L498) | Single observable conservative outcome `POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED` | **`P-Q10`** |

Qualification matrix (`26` cases, unchanged host preconditions and `180/180/180/30/120 s` verifier limits): `W-Q1..W-Q13`, `P-Q1..P-Q10`, `E-Q1..E-Q3`.

## 6. Offline Verification, Behavioral Mutations & Preservation (`design-checks.json`)

- **Command:** `node --max-old-space-size=256 docs/audit/region-lab-calibration-windows-integration-design-r4/verify-design.mjs` (first run clean, exit `0`)
- **Positive checks (`8/8 PASS`):**
  1. `design_schema_and_invariants`
  2. `baseline_repo_pins_match_disk` (all 9 R3 files, all 5 R2 files, all 4 R1 files, R1.2.3, `OwnedHostTreeV6.cs`, V6 qual/DLL, `csc.exe`, `node.exe`, power helper, frozen P12)
  3. `gap_source_refs_exist_on_disk` (all 17 gaps + exact anchors for `GAP-10..GAP-17`)
  4. `owned_host_v6_cs_constants_match_design`
  5. `p12_inactive_and_37_pins_intact` (`37/37` pins, `6/6` inactive templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent)
  6. `preservation_archives_protected_v9_empirical_design` (`14` archives / `365` files, `599` protected, V6 DLL, `21` V9 pins, `912` records, `empirical-analysis.json`, slot-3 absent, confirmatory `verify-design.mjs` `27/27` & `45/45`)
  7. `synthetic_protocol_tests_r4` (**`10/10 PASS`** strict TAP, `parentElapsedMs: 256.54 ms <= 180,000 ms`, `30 s` syntax, `256 MiB`, concurrency `1`)
  8. `behavioral_mutations_r4` (**`18/18 BEHAVIORAL`**, `baselineDurationMs: 250.71 ms`, every mutant `210.47–248.97 ms <= 120,000 ms`, `0` survivors/syntax/timeouts)
- **Negative in-memory design mutations (`22/22 REJECTED`):** all 18 from R3 plus `disarm_timer_before_final_verify`, `accept_late_final_verify_result`, `allow_exit_without_resume_ack`, and `distinguish_phase1b_by_unobservable_label`.

## 7. Next Step

Stop after this design handoff. Ready for **independent read-only review** of Design R4 before requesting separate authorization to implement `GAP-1..GAP-17` in a post-R1.2.3 candidate and compile/qualify the CLR V6 broker and Win32 pin helper in disposable temporary directories.
