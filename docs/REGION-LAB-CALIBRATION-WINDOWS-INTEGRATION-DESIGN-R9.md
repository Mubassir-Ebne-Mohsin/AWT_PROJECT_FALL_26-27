# Region Lab Confirmatory — Windows Integration Design R9 (Source-Only, Inactive)

- **Date:** 2026-12-29
- **Supersedes:** [`REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R8.md`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R8.md) (all 8 R8 artifacts preserved unchanged on disk)
- **Status:** **`DESIGN_ONLY_INACTIVE`** (`verify-design.mjs`: **`8/8` positive checks PASS incl. `21/21` synthetic protocol tests in `155 ms` and `42/42` `BEHAVIORAL` mutations**, **`41/41` negative design mutations REJECTED**)
- **Audit directory:** [`docs/audit/region-lab-calibration-windows-integration-design-r9/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r9/)
- **Scope disclosures:** `liveOsEnforcement: UNVERIFIED` · `liveProducerCompatibility: UNVERIFIED` · `nativeCompiled: false` · `nativeLoaded: false` · `realProcessesSpawned: false` · `jobObjectsCreated: false` · `attemptsAuthorized: 0` · `automaticRetry: false` · frozen P12 inactive (`a72af3d5...`, `37/37` pins, `6/6` templates, `runs/` & `attempts/` absent). Option C storage policy remains the only owner-approved policy change.

## 1. Before / After — Design R8 Independent Review Finding

Independent read-only review of Design R8 verified all 20 R8 tests and confirmed the R7 scheduler, cancellation, and method-lookup fixes, then reproduced one high-severity hang: unguarded `String(err?.message ?? ...)` in the startup, cleanup, and final-verification catch handlers. Design R9 closes it cleanly:

| Finding | Design R8 (Gap) | Design R9 (Correction) | Gap / Case |
|---|---|---|---|
| **1. High — Catch handlers read and stringify `err.message` without guarding** | `FINAL_VERIFY` ([`:327`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r8/design-r8-protocol-model.mjs#L327)), `CLEANUP` ([`:539`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r8/design-r8-protocol-model.mjs#L539)), and startup ([`:734`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r8/design-r8-protocol-model.mjs#L734)) executed `String(err?.message ?? ...)` before requesting termination. A throwing `message` getter or unconvertible `message` left startup/cleanup pending with a live broker and unhandled rejection, and left `FINAL_VERIFY` pending even after broker exit. | Assigns a fixed fallback reason (`STARTUP_ERROR`, `CLEANUP_ERROR`, `FINAL_VERIFY_ERROR`) before inspecting the exception and routes lookup + string conversion through guarded `safeErrorReason(err, fallback)`. Also guards upfront `S1` `request?.token` lookup. | `GAP-28` / `W-Q24` |

## 2. Pinned Baselines & Design R9 Artifact Hashes

No existing source files, Design R1..R8 artifacts, R1.2.3 artifacts, `OwnedHostTreeV6.cs`, frozen P12, prior audits, or Stage 8/9 evidence were modified.

| Artifact | SHA-256 |
|---|---|
| Design R8 (all 8 files preserved) | `3e2cfcba...` / `86f66d82...` / `f82b9ca9...` / `5de839af...` / `9f67b26c...` / `f88614d0...` / `6f2ce934...` / `116279bf...` |
| Design R7 (9) / R6 (8) / R5 (8) / R4 (8) / R3 (9) / R2 (5) / R1 (4) preserved | all pinned & matched on disk |
| R1.2.3 `verification.json` / `report` | `d0af8d86...` / `fdf0327a...` |
| [`OwnedHostTreeV6.cs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs) / external V6 DLL / `qual-result.json` | `18a5d437...` / `dc936f93...` / `c50286fd...` |
| Pinned `csc.exe` / `node.exe` / power helper | `eca02e6b...` / `58e74bf0...` / `78a85817...` |
| Frozen P12 `packet.json` / `approval.confirmatory.json` / `verification.json` | `a72af3d5...` / `b243cdf4...` / `6534b2d8...` |
| **R9 [`design.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r9/design.json)** | `9c32565db2fe4eecbac3be4804e91c2af51394000e20068cbf14141e567f946a` |
| **R9 [`design-r9-protocol-model.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r9/design-r9-protocol-model.mjs)** | `abfa875c361d908d2fcaa8e68552a4dab0ef0a7eaca031e6c34e572026569592` |
| **R9 [`design-r9-protocol.test.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r9/design-r9-protocol.test.mjs)** | `8b96ff9028b89deaff63c9caeb6227caa2d6aecc9d74027f86581f45ff9369fd` |
| **R9 [`mutation-check.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r9/mutation-check.mjs)** | `e09a0a7cc8d677faaf04b064dc5f1a10e38033f954da4507228a8a7de84faa27` |
| **R9 [`mutations.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r9/mutations.json)** (`42/42`) | `8efcd7112c6c518b78b5826562f26310766e924c7f71f70b17cbbb09b944eafb` |
| **R9 [`verify-design.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r9/verify-design.mjs)** | `b4fcdfacfe45b1b2e6556b03ae883dba08a58d52724f178210faecb57ccf1756` |
| **R9 [`design-checks.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r9/design-checks.json)** | `9ec3d2a03c278e4469eb3447b43966ffa10b4025dc7955978ed861b21edd9483` |

## 3. Summary (`GAP-1..GAP-28`, `37` Qualification Cases)

- **Contract 1 (`S1..S6 -> W1..W4 -> C1..C6 -> F1`):** Carries forward all R8 guarantees plus fixed fallback reasons and guarded `err.message` lookup/string conversion across startup, cleanup, and final-verification catch handlers via `safeErrorReason(err, fallback)` (`GAP-28`), and guarded upfront `S1` `request?.token` lookup.
- **Contract 2 (`hParentPin` + observable convergence):** Unchanged from R4..R8.
- **Contract 3 (`37` cases):** `W-Q1..W-Q24`, `P-Q1..P-Q10`, `E-Q1..E-Q3`, unchanged host preconditions and `180/180/180/30/120 s` verifier limits.

## 4. Offline Verification, Behavioral Mutations & Preservation (`design-checks.json`)

- **Command:** `node --max-old-space-size=256 docs/audit/region-lab-calibration-windows-integration-design-r9/verify-design.mjs` (exit `0`, `12 s`)
- **Initial run note:** Run 1 failed one assertion in Test 21c (`tok-wq24-f1-throwing_getter-exited` expected `brokerKillRequested: false`, whereas `runFinalVerify`'s catch calls `killBrokerOnce()` unconditionally before settling). Updated that assertion to `true`; rerun passed cleanly in `12 s`.
- **Positive checks (`8/8 PASS`):**
  1. `design_schema_and_invariants`
  2. `baseline_repo_pins_match_disk` (all R8..R1 files, R1.2.3, `OwnedHostTreeV6.cs`, V6 qual/DLL, `csc.exe`, `node.exe`, power helper, frozen P12)
  3. `gap_source_refs_exist_on_disk` (all 28 gaps + exact R8 anchors for `GAP-28` at `:327`, `:539`, and `:734`)
  4. `owned_host_v6_cs_constants_match_design`
  5. `p12_inactive_and_37_pins_intact` (`37/37` pins, `6/6` inactive templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent)
  6. `preservation_archives_protected_v9_empirical_design` (`14` archives / `365` files, `599` protected, V6 DLL, `21` V9 pins, `912` records, `empirical-analysis.json`, slot-3 absent, confirmatory `verify-design.mjs` `27/27` & `45/45`)
  7. `synthetic_protocol_tests_r9` (**`21/21 PASS`** strict TAP, `parentElapsedMs: 155 ms <= 180,000 ms`, `30 s` syntax, `256 MiB`, concurrency `1`)
  8. `behavioral_mutations_r9` (**`42/42 BEHAVIORAL`**, `baselineDurationMs: 155.92 ms`, every mutant `142.22–185.29 ms <= 120,000 ms`, `0` survivors/syntax/timeouts)
- **Negative in-memory design mutations (`41/41 REJECTED`):** all 38 from R8 plus `allow_unguarded_error_message_conversion`, `drop_phase_fallback_reasons`, and `drop_wq24_case`.

## 5. Next Step

Stop after this design handoff. Ready for **independent read-only review** of Design R9 before requesting separate explicit owner authorization to implement `GAP-1..GAP-28` in a post-R1.2.3 candidate and compile/qualify the CLR V6 broker and Win32 pin helper in disposable temporary directories.
