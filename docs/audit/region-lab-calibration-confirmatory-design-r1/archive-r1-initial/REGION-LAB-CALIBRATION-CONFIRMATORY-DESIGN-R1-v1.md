# Region Lab Calibration Decision & Confirmatory Study Design R1

**Date:** 2026-12-26  
**Status:** `PROPOSED_DESIGN_ONLY_NOT_EXECUTABLE_OR_REGISTERED` (documentation & non-executable design data only — **zero** new predictions, physical captures, probes, native builds/loads, receipt activations, commits, or pushes)  
**Design JSON:** `docs/audit/region-lab-calibration-confirmatory-design-r1/design.json` (`3239772757959c7e1b56165cb63228ec28fe4bca4b00b591af65e57ad30c6ac5`)  
**Verifier:** `docs/audit/region-lab-calibration-confirmatory-design-r1/verify-design.mjs` (`3d644f7726fee515ab1cbc59caaa59fa500dc36dbd5d0dedfbad73f46fea3034`)  
**Checks Record:** `docs/audit/region-lab-calibration-confirmatory-design-r1/design-checks.json` (`abfd2644365f102d5bd7fcdf2fedce90e59579a1d349bce773b26cf8e526fc10`)  
**Authorizations:** ALL `false` / `0` (`authorizedPhysicalCaptures: 0`, `authorizedProbes: 0`, `attemptsAuthorized: 0`, `newOfflinePredictions: false`)

---

## 1. Formal Calibration Decision & Empirical Basis

| Evidence Artifact | SHA-256 |
| --- | --- |
| `campaign-report.json` (`campaign-r2`) | `cb3395f6a390a07fdc184d826299659fb55e8062d8b5ad081095d6e9a34abbdc` |
| `docs/audit/region-lab-calibration-followup-design-r1/design.json` | `d6b1da79d4701c5bd333c842901c051d162605f1ed728b429783bee716e8a1c8` |
| `docs/audit/region-lab-calibration-followup-exec-r1/packet.json` (`v9`) | `353f304e07410e852582e25cc829b40572d976933c665efc6f0419f1ca1c13c2` |
| `docs/audit/region-lab-calibration-followup-exec-r1/slot-2-verified-outcome.json` | `8827c981df247d36bf326594305ad6231c41c642f5d3366fa31d22240c2e7797` |
| `docs/audit/region-lab-calibration-followup-analysis-r1/empirical-analysis.json` | `267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d` |
| `docs/REGION-LAB-CALIBRATION-FOLLOWUP-EMPIRICAL-REPORT-R1.md` (revised) | `5e94cd038790cc6b86c50e7977c26bc3372c5433b9f5002b26d0a5b1b4acfd08` |
| Rules hash (`R2_RULES_SHA256`) | `475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005` |

**Decision: `RETAIN_PILOT_EVIDENCE_NOT_ACCEPTED_DESIGN_CONFIRMATORY_STUDY`.**

1. **Historical `campaign-r2` verdict preserved unchanged:** `engineeringValid: true`, `valueDecision: "INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED"`, `numericalAccepted: false`, `releaseAccepted: false`, `productionCalibrated: false`. None of the 3 registered misses (`heldout/C/0.80/2`, `heldout/V/0.20/1`, `heldout/V/0.80/3`) are erased or reclassified.
2. **Follow-up R1 offline study complete (Slot 3 not needed):** Slots 1 and 2 retained all **912 / 912** planned records with zero failed, missing, or duplicate records (`108/108` legacy parity, `228/228` paired constant controls, independently reproduced by Codex in memory).
3. **Diagnostic findings driving this confirmatory design:**
   - **Constant service at 80% load (`heldout/C/0.80/2`):** Changing the simulation seed accounted for **> 99%** of finite-grid variation (`99.4%` p50, `99.5%` p95 at `L=32`). Only **8/32** combinations passed at each block length. More fitting samples alone are unlikely to resolve this case.
   - **Variable service at 80% load (`heldout/V/0.80/3`):** Measured `p95` was **213.59 ms**, below every nominal prediction (**222.20–302.05 ms**). The fitting sample accounted for **67.2%** of `p95` variation at `L=32` and **52.6%** at `L=128`. A larger, independently collected fitting sample is worth evaluating.
   - **Variable service at 20% load (`heldout/V/0.20/1`):** All **9/9** fresh nominal seeds and all **32/32** combinations at each block length passed. The original miss still counts under the registered rules.
4. **Standalone 6-probe timing-drift campaign: deferred (`DEFERRED_LOWER_PRIORITY_NOT_RULED_OUT`, `authorizedProbes: 0`).** Small per-request average overshoot shifts make standalone probes a lower priority, **not ruled out**: comparing per-request averages against end-to-end latency spreads cannot rule out timing drift because queueing at high utilization can amplify small service-time changes, and the original fit-first / family-load capture order confounded timing with load and session effects. This design interleaves family and load across batches instead.

---

## 2. Preserved Rules & Primary Confirmatory Acceptance Criteria

All **27** R1/R2 rule values are copied verbatim (`rulesSha256: 475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005`): throughput `10%`, `p50` `max(1 ms, 15%)`, `p95` `max(2 ms, 20%)`, error rate `max(0.01, 20%)`, `1,000`-success tail floor, `20%` improvement threshold, `0.05` material-gap floor, engine `45 s / 256 MiB / 2,000,000 events / 2-MiB result / 90-KiB input`.

**Locked Primary Gate (`primaryAcceptance`):**
- **Primary fit:** `fit-4x-pooled` — **4 independent fit segments per family** (`fit/{C,V}/1..4`, ~4,800 eligible samples per family). Every segment must individually pass `engineeringValid` and `minSuccesses >= 1000` before pooling; inter-segment consistency is reported. Held-out data must never enter any fit.
- **Primary prediction seeds (3 fresh, fixed prior to collection):**
  - `confirm-seed/0`: `2382576471`
  - `confirm-seed/1`: `511051075`
  - `confirm-seed/2`: `2371402243`
- **Strict pass mark:**
  - All **26 / 26** fresh captures `engineeringValid: true` (`failures: []`).
  - **54 / 54** Candidate **D** seed checks PASS across all **18** fresh held-out cells × 3 primary confirmatory seeds.
  - `valueDecision === "INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED"` (`>= 20%` mean median `p95` relative error reduction on the 6 `V/0.50` & `V/0.80` cells).
  - Exact `C/M ↔ C/D` constant-control parity.
- **Hard separation:**
  - `secondaryDiagnosticsCanOverridePrimary: false` (neither the 15-seed panel nor the `1x / 2x` fit ablation can convert a primary fail into a pass or pick a favorable fit/seed post hoc).
  - `historicalCampaignRewritten: false` (`campaign-r2` stays `numericalAccepted: false`).
  - Even if a future registered run passes this confirmatory study, **`passingSetsProductionCalibrated: false`** and **`passingSetsReleaseAccepted: false`** — production promotion remains a separate approval.

---

## 3. Fresh Seed Namespaces (Nonzero `uint32`, Disjoint from Prior Studies)

Derived deterministically from `SHA256("rl-sv-confirmatory-r1|" + key)` (first `uint32` little-endian), verified nonzero and collision-free against **every** seed in `campaign-r2`, `followup-r1`, and `confirmatory-r1`:
- **Primary confirmatory prediction seeds (`3`):** `2382576471`, `511051075`, `2371402243`.
- **Diagnostic seed panel (`12` additional, `15` total with primary):** `1760362066`, `1185420923`, `3706083664`, `390854353`, `1329600483`, `2295177586`, `3143045349`, `3168464306`, `1436604606`, `2952023639`, `1837386418`, `3249890613`.
- **Fresh physical stream seeds:** `8` fit segments (`fit-stream/{C,V}/{1..4}`) + `18` held-out captures (`heldout-stream/{C,V}/{0.20,0.50,0.80}/{1..3}`), recorded verbatim in `design.json`.

---

## 4. Fresh Physical Captures (26 Total, Interleaved De-Confounded Schedule)

Every capture stays strictly below the qualified V6 ceiling (`maxSingleCaptureWorkMs: 265,000 ms <= 300,000 ms`, `cleanupMaxMs: 30,000 ms`):

| Batch | Cells (Exact Execution Order) | Work / Cell | Planned Batch Work |
| --- | --- | --- | --- |
| `fit-1` | `fit/C/1`, `fit/V/1`, `fit/V/2`, `fit/C/2` | `265,000 ms` | `1,060,000 ms` (`17m 40s`) |
| `fit-2` | `fit/V/3`, `fit/C/3`, `fit/C/4`, `fit/V/4` | `265,000 ms` | `1,060,000 ms` (`17m 40s`) |
| `heldout-1` | `C/0.20/1`, `V/0.80/1`, `C/0.50/1`, `V/0.20/1`, `C/0.80/1`, `V/0.50/1` | `214,000` (C) / `215,000` (V) ms | `1,287,000 ms` (`21m 27s`) |
| `heldout-2` | `V/0.50/2`, `C/0.80/2`, `V/0.20/2`, `C/0.50/2`, `V/0.80/2`, `C/0.20/2` | `214,000` (C) / `215,000` (V) ms | `1,287,000 ms` (`21m 27s`) |
| `heldout-3` | `C/0.80/3`, `V/0.20/3`, `C/0.20/3`, `V/0.50/3`, `V/0.80/3`, `C/0.50/3` | `214,000` (C) / `215,000` (V) ms | `1,287,000 ms` (`21m 27s`) |

- **Total planned worker windows:** `5,981,000 ms` (`99m 41s`, excluding startup, checks, and cleanup).
- **Exact balance:** each fit batch contains 2 `C` + 2 `V` segments; each held-out batch contains every `(family, rho)` exactly once; across the 3 held-out batches, `early` (pos 0–1), `middle` (pos 2–3), and `late` (pos 4–5) slots each contain exactly **`3 C + 3 V`**.

---

## 5. Separate Diagnostic Checks (Non-Overriding)

### A. Fitting-Sample-Size Ablation (`1x` vs `2x` vs `4x`)
- `fit-1x-seg1` (`seg 1`, `~1,200` samples/family) — `ABLATION_BASELINE`
- `fit-2x-seg1-2` (`segs 1..2`, `~2,400` samples/family) — `ABLATION_INTERMEDIATE`
- `fit-4x-pooled` (`segs 1..4`, `~4,800` samples/family) — `PRIMARY_LOCKED_FIT`
- Evaluates `1x` and `2x` against the same 18 fresh held-out captures on the 3 primary confirmatory seeds (`72` extra offline records), plus inter-segment consistency across `fit/{C,V}/1..4`. Strictly `diagnosticOnly: true`, `canOverridePrimary: false`, `postHocBestFitSelectionForbidden: true`.

### B. 15-Seed Sensitivity Panel
- Evaluates the `3` primary + `12` disjoint diagnostic seeds (`15` total) on `fit-4x-pooled` (`180` offline records across `2 × 3 × 2 × 15`).
- Reports full finite-panel range, median, pass count, and paired `M - D` loss difference (highlighting `C/0.80` and `V/0.80`). Strictly `diagnosticOnly: true`, `canOverridePrimary: false`, `majoritySeedOverrideForbidden: true`.
- **Total offline records:** `180 + 72 = 252` across `6` logical batches of `42` (`256 MiB` Node old-space, `<= 300,000 ms` invocation).

### C. Session-Order Timing-Residual Audit
- Runs unchanged `computeTimingResiduals()` on all 26 fresh interleaved captures to inspect app/stub overshoot, dispatch lag, queue wait, hold overhead, quarters, and lag-1 autocorrelation across batch/session positions independently of family and load. `causalClaim: "NONE_DESCRIPTIVE_ONLY"`.

---

## 6. Laptop Resource & 64-MiB Storage Feasibility

All host/V6 bounds remain unchanged: `2048 MiB` before / `1536 MiB` during, `4` logical CPUs, AC `Online`, `500 ms` monitoring / `1000 ms` max gap, V6 Job flags `0x2308` / `256 MiB` commit / `ActiveProcessLimit: 2`, `300,000 ms` work / `30,000 ms` cleanup, `automaticRetry: false`, and **`64 MiB` (`67,108,864` bytes) cumulative cap**.

To fit `26` fresh captures + `252` offline records inside `64 MiB` with **zero data loss**, new confirmatory `collection.json` and `plan.json` files must use **compact canonical JSON** (`JSON.stringify` without indentation; measured directly on `campaign-r2`'s `heldout_V_0.80_2`: `collection.json` `-27.0%`, `plan.json` `-37.3%`):
- Projected 8 fit captures: `~7.00 MB`
- Projected 18 held-out captures: `~47.90 MB`
- Projected 252 offline records: `~2.52 MB`
- **Projected total:** **`~57.42 MB`** (`~54.76 MiB / 64.00 MiB`, leaving `~9.69 MB` / `~9.24 MiB` headroom)
- Pre-unit worst-case byte reservation remains mandatory; observed typical sizes are **not** a worst-case storage guarantee.

---

## 7. Consistency, Preservation & Next Stop Boundary

`docs/audit/region-lab-calibration-confirmatory-design-r1/verify-design.mjs` verified:
- **20 / 20** positive consistency checks PASS (inactive authorizations, exact 27-rule hash, strict 54/54 gate, nonzero/disjoint seed derivations, interleaved balance `early/middle/late = 3C+3V`, V6 ceiling, non-overriding ablation/seed checks, deferred-not-ruled-out probes, unchanged `64-MiB` / RAM bounds, work arithmetic, and disk-verified evidence hashes).
- **12 / 12** invalid-design mutations REJECTED (`authorization_active`, `probe_authorized_nonzero`, `weakened_ram_floor`, `raised_byte_cap`, `weakened_p95_rule`, `relaxed_primary_gate_53_of_54`, `majority_seed_override_allowed`, `best_fit_selection_allowed`, `prior_seed_reused`, `v6_work_ceiling_exceeded`, `heldout_enters_fit`, `probes_marked_ruled_out`).
- **Preservation:** **599 / 599** protected files + **1 / 1** external qualified V6 DLL + **21 / 21** `v9` packet pins + `empirical-analysis.json` (`267a4f27...`) intact; `attempt.slot-3.json` absent.

**Stop boundary:** Nothing in this design is implemented, registered, or authorized for execution. Implementing the separate confirmatory runner (compact-JSON writer + `4x` pooled fit validator + interleaved batch executor + offline tests + inactive packet) requires separate owner approval; executing any fresh physical batch requires its own explicit receipt activation afterward.
