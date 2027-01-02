# Region Lab Confirmatory — Windows Integration Design R10 (Source-Only, Inactive)

- **Date:** 2026-12-29
- **Supersedes:** [`REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R9.md`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R9.md) (all 8 R9 artifacts preserved unchanged on disk)
- **Status:** **`DESIGN_ONLY_INACTIVE`** (`verify-design.mjs`: **`8/8` positive checks PASS incl. `22/22` synthetic protocol tests in `270.48 ms` and `43/43` `BEHAVIORAL` mutations**, **`43/43` negative design mutations REJECTED**)
- **Audit directory:** [`docs/audit/region-lab-calibration-windows-integration-design-r10/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r10/)
- **Scope disclosures:** `liveOsEnforcement: UNVERIFIED` · `liveProducerCompatibility: UNVERIFIED` · `nativeCompiled: false` · `nativeLoaded: false` · `realProcessesSpawned: false` · `jobObjectsCreated: false` · `attemptsAuthorized: 0` · `automaticRetry: false` · frozen P12 inactive (`a72af3d5...`, `37/37` pins, `6/6` templates, `runs/` & `attempts/` absent). Option C storage policy remains the only owner-approved policy change.

## 1. Before / After — Design R9 Termination-Policy Mismatch

Independent read-only review of Design R9 confirmed all 21 tests and 12 error-handling failure injections settled safely, retaining the lock with zero active timers or unhandled rejections. Design R10 resolves the single remaining termination-policy mismatch:

| Finding | Design R9 (Gap) | Design R10 (Correction) | Gap / Case |
|---|---|---|---|
| **1. Medium — Unconditional kill request on confirmed broker exit** | [`design-r9-protocol-model.mjs:164`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r9/design-r9-protocol-model.mjs#L164) called `port.killBroker()` without checking liveness first, issuing `1` kill request when `FINAL_VERIFY` threw after the broker had already exited. Test 21c had been changed to expect `brokerKillRequested: true`. | Checks `if (observeBrokerLiveness() === 'EXITED') return;` at the start of `killBrokerOnce()` before setting `brokerKillAttempted = true`. Skips kill request on confirmed `'EXITED'`, requests kill at most once for `'ALIVE'` or `'UNKNOWN'`, and independently verifies termination at `settle()`. Restores Test 21c assertion (`brokerKillRequested === false`, `killCalls === 0` on already-exited broker). | `GAP-29` / `W-Q25` |

## 2. Pinned Baselines & Design R10 Artifact Hashes

No existing source files, Design R1..R9 artifacts, R1.2.3 artifacts, `OwnedHostTreeV6.cs`, frozen P12, prior audits, or Stage 8/9 evidence were modified.

| Artifact | SHA-256 |
|---|---|
| Design R9 (all 8 files preserved) | `86d5ab8e...` / `9c32565d...` / `abfa875c...` / `8b96ff90...` / `e09a0a7c...` / `8efcd711...` / `b4fcdfac...` / `9ec3d2a0...` |
| Design R8 (8) / R7 (9) / R6 (8) / R5 (8) / R4 (8) / R3 (9) / R2 (5) / R1 (4) preserved | all pinned & matched on disk |
| R1.2.3 `verification.json` / `report` | `d0af8d86...` / `fdf0327a...` |
| [`OwnedHostTreeV6.cs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs) / external V6 DLL / `qual-result.json` | `18a5d437...` / `dc936f93...` / `c50286fd...` |
| Pinned `csc.exe` / `node.exe` / power helper | `eca02e6b...` / `58e74bf0...` / `78a85817...` |
| Frozen P12 `packet.json` / `approval.confirmatory.json` / `verification.json` | `a72af3d5...` / `b243cdf4...` / `6534b2d8...` |
| **R10 [`design.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r10/design.json)** | `d84e6ad18a89332e9885a51a86fea09bed28895a6c51a1dbaba243c725a9e23b` |
| **R10 [`design-r10-protocol-model.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r10/design-r10-protocol-model.mjs)** | `84cf35eb7eee7d6ba39078c19b269865792c96b6f70ec5278334de9dda183b8d` |
| **R10 [`design-r10-protocol.test.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r10/design-r10-protocol.test.mjs)** | `e98ed02124711f87ec2b095486ddbb6c0b74048ca50fbaf90784bb4edce9436b` |
| **R10 [`mutation-check.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r10/mutation-check.mjs)** | `803b3d07a74f5925426c3e21041dbfb8596be2acb1a7f5c8d5f5cc828fe55534` |
| **R10 [`mutations.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r10/mutations.json)** (`43/43`) | `bef5d95671748f5285db3a9dd5fdcf32172e34b0459c87d1c9ea1683a13dbad7` |
| **R10 [`verify-design.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r10/verify-design.mjs)** | `5a65181b58b03b4f640fcf531e0d6658b2bf73e9b3ba0b74e79e143b91e4388a` |
| **R10 [`design-checks.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r10/design-checks.json)** | `e834cc6eff7fc13a6773dd05e8659c2607638888d93184abcb8b11c6cf946e08` |

## 3. Summary (`GAP-1..GAP-29`, `38` Qualification Cases)

- **Contract 1 (`S1..S6 -> W1..W4 -> C1..C6 -> F1`):** Carries forward all R9 guarantees plus conditional `killBrokerOnce()` skipping kill requests on confirmed `'EXITED'`, requesting kill at most once for `'ALIVE'` or `'UNKNOWN'`, and independently verifying termination at `settle()` (`GAP-29`).
- **Contract 2 (`hParentPin` + observable convergence):** Unchanged from R4..R9.
- **Contract 3 (`38` cases):** `W-Q1..W-Q25`, `P-Q1..P-Q10`, `E-Q1..E-Q3`, unchanged host preconditions and `180/180/180/30/120 s` verifier limits.

## 4. Offline Verification, Behavioral Mutations & Preservation (`design-checks.json`)

- **Command:** `node --max-old-space-size=256 docs/audit/region-lab-calibration-windows-integration-design-r10/verify-design.mjs` (exit `0`, `22 s`)
- **Initial run note:** Run 1 hung on `wd-drop-final-verify-try-catch` (confirmed via 3 s disposable-temp diagnostic: `42/43` behavioral, `1` timeout) because Test 22's `runF1Throw()` awaited `p` directly without asserting `settled === true` after microtask flushes. Added the `settled === true` guard inside `runF1Throw()`; rerun passed cleanly in `22 s`.
- **Positive checks (`8/8 PASS`):**
  1. `design_schema_and_invariants`
  2. `baseline_repo_pins_match_disk` (all R9..R1 files, R1.2.3, `OwnedHostTreeV6.cs`, V6 qual/DLL, `csc.exe`, `node.exe`, power helper, frozen P12)
  3. `gap_source_refs_exist_on_disk` (all 29 gaps + exact R9 anchor for `GAP-29` at `:164`)
  4. `owned_host_v6_cs_constants_match_design`
  5. `p12_inactive_and_37_pins_intact` (`37/37` pins, `6/6` inactive templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent)
  6. `preservation_archives_protected_v9_empirical_design` (`14` archives / `365` files, `599` protected, V6 DLL, `21` V9 pins, `912` records, `empirical-analysis.json`, slot-3 absent, confirmatory `verify-design.mjs` `27/27` & `45/45`)
  7. `synthetic_protocol_tests_r10` (**`22/22 PASS`** strict TAP, `parentElapsedMs: 270.48 ms <= 180,000 ms`, `30 s` syntax, `256 MiB`, concurrency `1`)
  8. `behavioral_mutations_r10` (**`43/43 BEHAVIORAL`**, `baselineDurationMs: 294.5 ms`, every mutant `259.67–315.91 ms <= 120,000 ms`, `0` survivors/syntax/timeouts)
- **Negative in-memory design mutations (`43/43 REJECTED`):** all 41 from R9 plus `allow_unconditional_kill_on_exited_broker` and `drop_wq25_case`.

## 5. Next Step

Stop after this design handoff. Ready for **independent read-only review** of Design R10 before requesting separate explicit owner authorization to implement `GAP-1..GAP-29` in a post-R1.2.3 candidate and compile/qualify the CLR V6 broker and Win32 pin helper in disposable temporary directories.
