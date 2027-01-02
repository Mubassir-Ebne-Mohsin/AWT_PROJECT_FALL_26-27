# Region Lab Confirmatory — Windows Integration Design R6 (Source-Only, Inactive)

- **Date:** 2026-12-28
- **Supersedes:** [`REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R5.md`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R5.md) (all 8 R5 artifacts preserved unchanged on disk)
- **Status:** **`DESIGN_ONLY_INACTIVE`** (`verify-design.mjs`: **`8/8` positive checks PASS incl. `15/15` synthetic protocol tests in `190.62 ms` and `27/27` `BEHAVIORAL` mutations**, **`30/30` negative design mutations REJECTED**)
- **Audit directory:** [`docs/audit/region-lab-calibration-windows-integration-design-r6/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r6/)
- **Scope disclosures:** `liveOsEnforcement: UNVERIFIED` · `liveProducerCompatibility: UNVERIFIED` · `nativeCompiled: false` · `nativeLoaded: false` · `realProcessesSpawned: false` · `jobObjectsCreated: false` · `attemptsAuthorized: 0` · `automaticRetry: false` · frozen P12 inactive (`a72af3d5...`, `37/37` pins, `6/6` templates, `runs/` & `attempts/` absent). Option C storage policy remains the only owner-approved policy change.

## 1. Before / After — Design R5 Independent Review Findings

Independent read-only review of Design R5 verified all 13 R5 tests and all three R4 fixes, then reproduced two additional cases allowing continuation. Design R6 closes both cleanly with focused synthetic regressions and `27/27` disposable-temp-dir behavioral code mutations:

| Finding | Design R5 (Gap) | Design R6 (Correction) | Gap / Case |
|---|---|---|---|
| **1. High — Unknown broker status counts as confirmed exit** | [`design-r5-protocol-model.mjs:68`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r5/design-r5-protocol-model.mjs#L68) treated `isBrokerAlive()` returning `undefined` or `1`, and missing both `isBrokerAlive`/`killBroker`, as confirmed exit (`ok: true`, `brokerTerminationVerified: true`). | Strict 3-valued **`observeBrokerLiveness()`** returns `'EXITED'` **only** on explicit `isBrokerAlive() === false`, `'ALIVE'` on `=== true`, and `'UNKNOWN'` on missing, invalid, or throwing observations. Separates `brokerKillRequested` and `brokerKillFailed` from **`brokerTerminationVerified = (brokerStatusAtSettle === 'EXITED')`**. Fails closed with `BROKER_LIVENESS_UNVERIFIED` / `BROKER_TERMINATION_UNVERIFIED` and retains `study.lock.json`. | `GAP-21` / `W-Q17` |
| **2. High — Missing or empty session tokens pass** | Unlike R1.2.3 [`parent-watchdog.mjs:48`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/parent-watchdog.mjs#L48), R5 skipped upfront token validation; omitted or `""` tokens across request/job/exit passed S5 ([`:470`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r5/design-r5-protocol-model.mjs#L470)) and released the lock. | Validates `typeof request?.token === 'string' && request.token.trim().length > 0` synchronously before any `port` call (throwing **`OBSERVER_TOKEN_REQUIRED`** with `0` verify/launch/resume calls), captures `sessionToken` once, and uses it throughout `openSuspended()`, S5, and `receive()`. Mid-session mutation of `request.token` is ignored. | `GAP-22` / `W-Q18` |

## 2. Pinned Baselines & Design R6 Artifact Hashes

No existing source files, Design R1..R5 artifacts, R1.2.3 artifacts, `OwnedHostTreeV6.cs`, frozen P12, prior audits, or Stage 8/9 evidence were modified.

| Artifact | SHA-256 |
|---|---|
| Design R5 (all 8 files preserved) | `c02b708d...` / `064797ec...` / `aba3814a...` / `897d4f17...` / `89e5a5b5...` / `514b86c5...` / `7cb286c9...` / `a91e6882...` |
| Design R4 (8) / R3 (9) / R2 (5) / R1 (4) preserved | all pinned & matched on disk |
| R1.2.3 `verification.json` / `report` | `d0af8d86...` / `fdf0327a...` |
| [`OwnedHostTreeV6.cs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs) / external V6 DLL / `qual-result.json` | `18a5d437...` / `dc936f93...` / `c50286fd...` |
| Pinned `csc.exe` / `node.exe` / power helper | `eca02e6b...` / `58e74bf0...` / `78a85817...` |
| Frozen P12 `packet.json` / `approval.confirmatory.json` / `verification.json` | `a72af3d5...` / `b243cdf4...` / `6534b2d8...` |
| **R6 [`design.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r6/design.json)** | `8fa659023978ca8b4a9e15433baeadb7bf18f4f10d44349e3b5b3f93858d67eb` |
| **R6 [`design-r6-protocol-model.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r6/design-r6-protocol-model.mjs)** | `b390da7c75506262a029464b9acd7eafc80ce715e7dd3a3943ca5617f96a44a1` |
| **R6 [`design-r6-protocol.test.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r6/design-r6-protocol.test.mjs)** | `aeff4b8e50d7d6ceac69a8077a7decc2083260e91ddd18aad558bf5f288852f0` |
| **R6 [`mutation-check.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r6/mutation-check.mjs)** | `8277744c058650172587e176ea81e9a5f3d438e03fcd983fcea83bb011d7841e` |
| **R6 [`mutations.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r6/mutations.json)** (`27/27`) | `3d28e1fe20f7fa3fbc0d80e554e9cf096651c0962567a52d524faee5f9e303b7` |
| **R6 [`verify-design.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r6/verify-design.mjs)** | `541a6f009fc3365bbd5281d60e1785bc889eb528d7bfd90d469ad3d8b333c721` |
| **R6 [`design-checks.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r6/design-checks.json)** | `5738fd0e3f3b2c9ebfa98437eb3c7333ce64e1dcac819d28c91ba003641d74ba` |

## 3. Summary (`GAP-1..GAP-22`, `31` Qualification Cases)

- **Contract 1 (`S1..S6 -> W1..W4 -> C1..C6 -> F1`):** Upfront non-empty string `sessionToken` validation & capture (`GAP-22`), pre-armed `workEnd` before `await port.verify()`/`openSuspended()` (`GAP-10`/`GAP-13`), deadline rechecks before `openSuspended()`/`resume()`, exact `QUALIFIED_V6_DLL_SHA256` and all 5 V6 limits checked before `resume()` (`GAP-18`), explicit `resumeStatus` gate (`GAP-16`), single matching-exit enforcement (`GAP-19`), `C1..C6` broker-close-before-temp-removal and session-only `release()` (`GAP-11`), bounded `FINAL_VERIFY` deadline `finalVerifyEnd <= clock.end` (`GAP-15`), and strict 3-valued `observeBrokerLiveness()` separating kill request from confirmed termination (`GAP-20`/`GAP-21`).
- **Contract 2 (`hParentPin` + observable convergence):** Unchanged from R4/R5 — `CreateFileW(GENERIC_READ, FILE_SHARE_READ)`, `DuplicateHandle` (`hParentPin`), re-ordered re-hash before `IMMEDIATELY_BEFORE_UNLINK`, conservative post-unlink outcome `POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED`, and non-swallowed `pin.release()`.
- **Contract 3 (`31` cases):** `W-Q1..W-Q18`, `P-Q1..P-Q10`, `E-Q1..E-Q3`, unchanged host preconditions and `180/180/180/30/120 s` verifier limits.

## 4. Offline Verification, Behavioral Mutations & Preservation (`design-checks.json`)

- **Command:** `node --max-old-space-size=256 docs/audit/region-lab-calibration-windows-integration-design-r6/verify-design.mjs` (exit `0`, under `10 s`)
- **Initial run note:** The initial `verify-design.mjs` run exited on `GAP22_ANCHOR_DRIFT` (exact line of `job?.token !== request.token` in R5 model is `470`, not `463`). Updated `design.json` and `verify-design.mjs` before clean pass.
- **Positive checks (`8/8 PASS`):**
  1. `design_schema_and_invariants`
  2. `baseline_repo_pins_match_disk` (all R5/R4/R3/R2/R1 files, R1.2.3, `OwnedHostTreeV6.cs`, V6 qual/DLL, `csc.exe`, `node.exe`, power helper, frozen P12)
  3. `gap_source_refs_exist_on_disk` (all 22 gaps + exact anchors for `GAP-21` `:68` and `GAP-22` `:470`)
  4. `owned_host_v6_cs_constants_match_design`
  5. `p12_inactive_and_37_pins_intact` (`37/37` pins, `6/6` inactive templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent)
  6. `preservation_archives_protected_v9_empirical_design` (`14` archives / `365` files, `599` protected, V6 DLL, `21` V9 pins, `912` records, `empirical-analysis.json`, slot-3 absent, confirmatory `verify-design.mjs` `27/27` & `45/45`)
  7. `synthetic_protocol_tests_r6` (**`15/15 PASS`** strict TAP, `parentElapsedMs: 190.62 ms <= 180,000 ms`, `30 s` syntax, `256 MiB`, concurrency `1`)
  8. `behavioral_mutations_r6` (**`27/27 BEHAVIORAL`**, `baselineDurationMs: 140.66 ms`, every mutant `137.35–190.31 ms <= 120,000 ms`, `0` survivors/syntax/timeouts)
- **Negative in-memory design mutations (`30/30 REJECTED`):** all 26 from R5 plus `treat_unknown_broker_status_as_exited`, `conflate_kill_request_with_confirmed_exit`, `allow_empty_session_token`, and `drop_wq18_case`.

## 5. Next Step

Stop after this design handoff. Ready for **independent read-only review** of Design R6 before requesting separate authorization to implement `GAP-1..GAP-22` in a post-R1.2.3 candidate and compile/qualify the CLR V6 broker and Win32 pin helper in disposable temporary directories.
