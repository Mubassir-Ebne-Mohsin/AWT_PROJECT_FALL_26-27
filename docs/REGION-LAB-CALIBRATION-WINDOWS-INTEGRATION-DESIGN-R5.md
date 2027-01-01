# Region Lab Confirmatory — Windows Integration Design R5 (Source-Only, Inactive)

- **Date:** 2026-12-28
- **Supersedes:** [`REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R4.md`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R4.md) (all 8 R4 artifacts preserved unchanged on disk)
- **Status:** **`DESIGN_ONLY_INACTIVE`** (`verify-design.mjs`: **`8/8` positive checks PASS incl. `13/13` synthetic protocol tests in `257.44 ms` and `23/23` `BEHAVIORAL` mutations**, **`26/26` negative design mutations REJECTED**)
- **Audit directory:** [`docs/audit/region-lab-calibration-windows-integration-design-r5/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r5/)
- **Scope disclosures:** `liveOsEnforcement: UNVERIFIED` · `liveProducerCompatibility: UNVERIFIED` · `nativeCompiled: false` · `nativeLoaded: false` · `realProcessesSpawned: false` · `jobObjectsCreated: false` · `attemptsAuthorized: 0` · `automaticRetry: false` · frozen P12 inactive (`a72af3d5...`, `37/37` pins, `6/6` templates, `runs/` & `attempts/` absent). Option C storage policy remains the only owner-approved policy change.

## 1. Before / After — Design R4 Independent Review Findings

Independent read-only review of Design R4 verified all 10 R4 tests and all three R3 fixes, then reproduced two watchdog cases allowing continuation and one broker-termination mismatch. Design R5 resolves all three with focused synthetic regressions and `23/23` disposable-temp-dir behavioral code mutations:

| Finding | Design R4 (Gap) | Design R5 (Correction) | Gap / Case |
|---|---|---|---|
| **1. High — Job identity & resource limits** | S5 at [`design-r4-protocol-model.mjs:384`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r4/design-r4-protocol-model.mjs#L384) checked only `assignedBeforeResume`, `killOnClose`, and `token`; wrong `dllSha256` and `activeProcessLimit: 40` resumed and succeeded. | S5 enforces exact `dllSha256 === QUALIFIED_V6_DLL_SHA256` (`dc936f93...`) and all 5 V6 limits (`flags: 0x2308`, `killOnJobClose: true`, `jobCommitBytes: 268435456`, `processCommitBytes: 268435456`, `activeProcessLimit: 2`) **before** `resume()`. Test 7 covers 9 missing/wrong cases with `resumeCalls === 0`. | `GAP-18` / `W-Q14` |
| **2. High — Second exit overwrites first result** | `receive()` at [`design-r4-protocol-model.mjs:309`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r4/design-r4-protocol-model.mjs#L309) overwrote `result` and `bufferedEarlyExit` on a second matching exit before `resume()` ack and allowed continuation. | Tracks `exitCount` across `WORK` and `CLEANUP`. Any `exitCount > 1` (identical or conflicting, before or after `resume()` ack) immediately clears `result`/`bufferedEarlyExit`, fails with **`DUPLICATE_WORKER_EXIT`**, retains `study.lock.json`, blocks continuation, and terminates the broker. `settle()` also enforces `exitCount === 1`. | `GAP-19` / `W-Q15` |
| **3. Cleanup — Broker termination mismatch** | Failure paths (e.g., false or missing `resume()` ack) entered cleanup ([`:200`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r4/design-r4-protocol-model.mjs#L200)) and settled without calling `killBroker()` while the broker stayed alive. | Models explicit broker liveness via `port.isBrokerAlive()`. On every failure path, calls `killBroker()` if still alive; on clean `C5` release, rejects a still-alive broker with **`BROKER_STILL_ALIVE_AFTER_RELEASE`**. Reports `brokerAliveAtSettle` and `brokerTerminationVerified = !brokerAliveAtSettle` (unkillable broker reports `false` and retains lock). | `GAP-20` / `W-Q16` |

## 2. Pinned Baselines & Design R5 Artifact Hashes

No existing source files, Design R1/R2/R3/R4 artifacts, R1.2.3 artifacts, `OwnedHostTreeV6.cs`, frozen P12, prior audits, or Stage 8/9 evidence were modified.

| Artifact | SHA-256 |
|---|---|
| Design R4 (all 8 files preserved) | `5a778946...` / `25aa742d...` / `c8c3583c...` / `a7b30e21...` / `cf23e0e5...` / `4b3aab92...` / `1688c814...` / `acda888c...` |
| Design R3 (all 9 files preserved) | `b9a586f7...` / `115ab2ba...` / `b1aeebfa...` / `fec5caae...` / `db98ee0b...` / `25b88e2a...` / `f82bdf57...` / `125b9898...` / `b005f619...` |
| Design R2 (all 5 files preserved) / Design R1 (all 4 files preserved) | `80e42999...`..`e215ce37...` / `01ebacbd...`..`3f1c1e36...` |
| R1.2.3 `verification.json` / `report` | `d0af8d86...` / `fdf0327a...` |
| [`OwnedHostTreeV6.cs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs) / external V6 DLL / `qual-result.json` | `18a5d437...` / `dc936f93...` / `c50286fd...` |
| Pinned `csc.exe` / `node.exe` / power helper | `eca02e6b...` / `58e74bf0...` / `78a85817...` |
| Frozen P12 `packet.json` / `approval.confirmatory.json` / `verification.json` | `a72af3d5...` / `b243cdf4...` / `6534b2d8...` |
| **R5 [`design.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r5/design.json)** | `064797ec7f2b0986e055c2149c1eb2f54d7cc6d7626cb52cdfde6820bd160e2b` |
| **R5 [`design-r5-protocol-model.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r5/design-r5-protocol-model.mjs)** | `aba3814a4aa087a3d2b89623a2dfa551dbd24367cadb742274d23ad3ffd3e5d2` |
| **R5 [`design-r5-protocol.test.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r5/design-r5-protocol.test.mjs)** | `897d4f17cd4dc38cee2605740a7ab9a4e853819bbb55ab25875ca47d6149f7b8` |
| **R5 [`mutation-check.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r5/mutation-check.mjs)** | `89e5a5b5fffb3efddd513b9e1e199b4764a3b4f92d34e554f06509c59aaeb131` |
| **R5 [`mutations.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r5/mutations.json)** (`23/23`) | `514b86c5431c338dfb109c640c5a1e1d14a3a84b91387169fc317c6375114532` |
| **R5 [`verify-design.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r5/verify-design.mjs)** | `7cb286c9984c6eed09c72d0f523a536504337add3f3e4be4467dc6ac0cbfd7d3` |
| **R5 [`design-checks.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r5/design-checks.json)** | `a91e6882267a4a1530f362872d2a5570283a5458ed9eb04fee599713a21b8ef1` |

## 3. Summary of Contracts (`S1..S6 -> W1..W4 -> C1..C6 -> F1` + `hParentPin`)

- **Contract 1 (`windowsParentWatchdogAndV6Containment`):** Pre-armed `workEnd` deadline before `await port.verify()` / `openSuspended()`, deadline rechecks before `openSuspended()` and `resume()`, exact `QUALIFIED_V6_DLL_SHA256` and all 5 V6 limits checked before `resume()` (`GAP-18`), explicit `resumeStatus` gate (`GAP-16`), single matching-exit enforcement rejecting duplicates (`GAP-19`), `C1..C6` broker-close-before-temp-removal and session-only `release()` (`GAP-11`), bounded `FINAL_VERIFY` deadline `finalVerifyEnd <= clock.end` (`GAP-15`), and explicit `port.isBrokerAlive()` termination/exit verification on every path (`GAP-20`).
- **Contract 2 (`windowsProtectedFilePinProvider`):** Unchanged from R4 — `CreateFileW(GENERIC_READ, FILE_SHARE_READ, OPEN_EXISTING, FILE_FLAG_OPEN_REPARSE_POINT | FILE_ATTRIBUTE_NORMAL)`, `DuplicateHandle` (`hParentPin`) keeping `EBUSY` lock alive across `unlinkSync`, re-ordered collection re-hash before `IMMEDIATELY_BEFORE_UNLINK`, observable conservative post-unlink outcome `POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED`, and non-swallowed `pin.release()` failure handling.
- **Contract 3 (`29` qualification cases, `GAP-1..GAP-20`):** `W-Q1..W-Q16`, `P-Q1..P-Q10`, `E-Q1..E-Q3`, unchanged host preconditions and `180/180/180/30/120 s` verifier limits.

## 4. Offline Verification, Behavioral Mutations & Preservation (`design-checks.json`)

- **Command:** `node --max-old-space-size=256 docs/audit/region-lab-calibration-windows-integration-design-r5/verify-design.mjs` (final run clean, exit `0`)
- **Initial run note & fix:** The initial `verify-design.mjs` run timed out inside `mutation-check.mjs` (`ETIMEDOUT` at `180 s`). A 3-second disposable diagnostic isolated two test gaps in the new R5 test additions: (1) Test 7 (`W-Q14`) awaited `p` with no fake-timer fallback when `wd-skip-dll-hash-check` or `wd-skip-v6-limits-check` allowed `resume()` to execute; (2) shortened Test 11 (`P-Q10`) dropped the `rawDeleted`/`reservationRetained` assertions, letting `pin-claim-raw-preserved-after-phase1b` and `pin-drop-reservation-on-phase1b` survive. Fixed both in `design-r5-protocol.test.mjs`; final run completed in `12 s` with `23/23 BEHAVIORAL` and `0` survivors/timeouts.
- **Positive checks (`8/8 PASS`):**
  1. `design_schema_and_invariants`
  2. `baseline_repo_pins_match_disk` (all 8 R4, 9 R3, 5 R2, 4 R1 files, R1.2.3, `OwnedHostTreeV6.cs`, V6 qual/DLL, `csc.exe`, `node.exe`, power helper, frozen P12)
  3. `gap_source_refs_exist_on_disk` (all 20 gaps + exact anchors for `GAP-18..GAP-20`)
  4. `owned_host_v6_cs_constants_match_design`
  5. `p12_inactive_and_37_pins_intact` (`37/37` pins, `6/6` inactive templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent)
  6. `preservation_archives_protected_v9_empirical_design` (`14` archives / `365` files, `599` protected, V6 DLL, `21` V9 pins, `912` records, `empirical-analysis.json`, slot-3 absent, confirmatory `verify-design.mjs` `27/27` & `45/45`)
  7. `synthetic_protocol_tests_r5` (**`13/13 PASS`** strict TAP, `parentElapsedMs: 257.44 ms <= 180,000 ms`, `30 s` syntax, `256 MiB`, concurrency `1`)
  8. `behavioral_mutations_r5` (**`23/23 BEHAVIORAL`**, `baselineDurationMs: 247.41 ms`, every mutant `174.80–251.81 ms <= 120,000 ms`, `0` survivors/syntax/timeouts)
- **Negative in-memory design mutations (`26/26 REJECTED`):** all 22 from R4 plus `skip_dll_hash_verification`, `skip_v6_limits_verification`, `allow_duplicate_matching_exit`, and `allow_live_broker_on_failure`.

## 5. Next Step

Stop after this design handoff. Ready for **independent read-only review** of Design R5 before requesting separate authorization to implement `GAP-1..GAP-20` in a post-R1.2.3 candidate and compile/qualify the CLR V6 broker and Win32 pin helper in disposable temporary directories.
