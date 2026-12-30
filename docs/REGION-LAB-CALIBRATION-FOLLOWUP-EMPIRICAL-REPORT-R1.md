# Region Lab Calibration Follow-Up Empirical Report R1

**Date:** 2026-12-26  
**Status:** `READ_ONLY_EMPIRICAL_ANALYSIS_COMPLETE` (NO new predictions, NO physical probes, NO gate changes, NO commits)  
**Flags:** `newPredictionsExecuted: 0` · `physicalExecuted: false` · `authorizedProbes: 0` · `numericalAccepted: false` · `releaseAccepted: false` · `productionCalibrated: false` · `acceptanceEffect: "NONE"` · `causalClaim: "NONE_DESCRIPTIVE_ONLY"`

> This report analyzes the 912 retained offline records produced by the authorized `rl-sv-followup-offline-exec-r9` screen (Slots 1 + 2) alongside all 20 frozen `campaign-r2` captures. It is a bounded sensitivity and timing-residual report — **not** a calibrated joint confidence interval, **not** a probability-of-acceptance estimate, and **not** a replacement acceptance gate. All original `campaign-r2` verdicts (`numericalAccepted: false`, `releaseAccepted: false`, `productionCalibrated: false`) remain unchanged.

---

## 1. Provenance & Integrity Verification

| Artifact | SHA-256 |
| --- | --- |
| `docs/audit/region-lab-calibration-followup-analysis-r1/empirical-analysis.json` | `267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d` (`analysisHash: 035d182fea8580ce2b11051d0200c6c1455271140d17380ffac46d6e49146e35`) |
| `docs/audit/region-lab-calibration-followup-exec-r1/slot-2-verified-outcome.json` | `8827c981df247d36bf326594305ad6231c41c642f5d3366fa31d22240c2e7797` (`proposalHash: b274ded29605c3f7a4adaeec8dd5344dee9bb83c6c19a15469f3b00f025cf199`) |
| `docs/audit/region-lab-calibration-followup-exec-r1/packet.json` | `353f304e07410e852582e25cc829b40572d976933c665efc6f0419f1ca1c13c2` (**21/21** pins verified) |
| `docs/audit/region-lab-calibration-followup-design-r1/design.json` | `d6b1da79d4701c5bd333c842901c051d162605f1ed728b429783bee716e8a1c8` |
| Rules hash (`R2_RULES_SHA256`) | `475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005` |
| `campaign-report.json` | `cb3395f6a390a07fdc184d826299659fb55e8062d8b5ad081095d6e9a34abbdc` |

Integrity checks run in `docs/audit/region-lab-calibration-followup-analysis-r1/run-empirical-analysis.mjs` (read-only, `--max-old-space-size=256`):
- **Retained records:** **912 / 912** loaded, `status: "SUCCESS"` (`0` ERROR), every `recordHash`, `scenarioHash`, `metricsFromRaw()`, root conservation, seed match, and non-physical flag verified.
- **Duplicate scenario grouping:** **912** role records correspond to **684** distinct scenarios and **228** duplicate C/M↔C/D pairs (**228 / 228** exact metric parity).
- **Historical parity:** **108 / 108** legacy-seed comparisons match `campaign-report.json` (`status`, `reasons`, and `p95RelativeError` with `maxLegacyP95RelativeErrorDiff: 0`).
- **Correlated comparison counts:** **432** Phase A comparisons + **2,304** Phase B comparisons (correlated across the 3 observations per family/load, not independent experiments).
- **Preservation:** **599 / 599** protected files + **1 / 1** external qualified V6 DLL + **21 / 21** packet pins verified; `runs/screen-r1/attempts/attempt.slot-3.json` absent.

---

## 2. Phase A — Nominal Public-Seed Sensitivity (144 roles, 12 seeds)

With the frozen point fits (`fit-C.json` / `fit-V.json`) and fixed exposures held constant, Candidate **D** across the 3 legacy seeds + 9 fresh prospective seeds:

| Family | Load (`ρ`) | `p50` Range (ms, 12 seeds) | `p95` Range (ms, 12 seeds) | Rep 1 Pass (L3, F9) | Rep 2 Pass (L3, F9) | Rep 3 Pass (L3, F9) |
| --- | --- | --- | --- | --- | --- | --- |
| C | 0.20 | `[25.23, 25.26]` | `[44.96, 48.20]` | 12/12 (3, 9) | 12/12 (3, 9) | 12/12 (3, 9) |
| C | 0.50 | `[25.50, 26.95]` | `[72.16, 79.73]` | 12/12 (3, 9) | 12/12 (3, 9) | 12/12 (3, 9) |
| C | 0.80 | `[53.70, 61.51]` | `[166.91, 203.77]` | 12/12 (3, 9) | **9/12 (1, 8)** | 12/12 (3, 9) |
| V | 0.20 | `[23.38, 24.59]` | `[59.69, 71.38]` | **11/12 (2, 9)** | 12/12 (3, 9) | 12/12 (3, 9) |
| V | 0.50 | `[30.17, 32.84]` | `[97.60, 117.19]` | 12/12 (3, 9) | 12/12 (3, 9) | 12/12 (3, 9) |
| V | 0.80 | `[58.22, 72.94]` | `[222.20, 302.05]` | 10/12 (3, 7) | 12/12 (3, 9) | **8/12 (2, 6)** |

### Paired `M - D` `p95RelativeError` across 12 nominal seeds (`V/0.50` & `V/0.80`)

| Held-out Cell | Median `lossM - lossD` | D Strictly Better | M Strictly Better |
| --- | --- | --- | --- |
| `heldout/V/0.50/1` | `+23.29%` | 12 / 12 | 0 / 12 |
| `heldout/V/0.50/2` | `+19.99%` | 12 / 12 | 0 / 12 |
| `heldout/V/0.50/3` | `+24.57%` | 12 / 12 | 0 / 12 |
| `heldout/V/0.80/1` | `+15.78%` | 11 / 12 | 1 / 12 |
| `heldout/V/0.80/2` | `+19.45%` | 12 / 12 | 0 / 12 |
| `heldout/V/0.80/3` | `-8.17%` | 4 / 12 | 8 / 12 |

`D` improves over `M` across nearly all high-load variable-service cells and seeds, except `heldout/V/0.80/3` where the measured `p95` (`213.588 ms`) falls below the entire 12-seed `D` range (`[222.20, 302.05] ms`), making the mean-only `M` model closer on 8/12 nominal seeds.

---

## 3. Phase B — Crossed Fitting-Only Perturbations × 4 Joint Seeds (768 roles)

All 24 complete `8 × 4` grids (`L = 32` and `L = 128`) satisfy the exact algebraic identity `fit + seed + interaction === total`. The `512`-root panel remains `INSUFFICIENT_BLOCKS` (`2` nominal fitting blocks for both `fit/C` and `fit/V`).

### Candidate D Finite-Grid Algebraic Decomposition (`FIT / SEED / INTERACTION`, % of total MS)

| Family | `ρ` | Block `L` | `u_eff` Range | `p50` Total (ms²) | `p50` Fit / Seed / Int (%) | `p95` Total (ms²) | `p95` Fit / Seed / Int (%) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C | 0.20 | 32 | `[0.200, 0.200]` | 0.00 | 93.3 / 6.5 / 0.2 | 1.68 | 0.1 / 99.8 / 0.1 |
| C | 0.20 | 128 | `[0.200, 0.200]` | 0.00 | 90.0 / 9.8 / 0.2 | 1.69 | 0.0 / 99.9 / 0.1 |
| C | 0.50 | 32 | `[0.500, 0.501]` | 0.60 | 0.8 / 99.2 / 0.1 | 11.42 | 0.1 / 99.9 / 0.0 |
| C | 0.50 | 128 | `[0.500, 0.500]` | 0.62 | 0.4 / 99.6 / 0.0 | 11.47 | 0.0 / 99.9 / 0.0 |
| C | 0.80 | 32 | `[0.799, 0.801]` | 5.46 | **0.6 / 99.4 / 0.0** | 70.52 | **0.4 / 99.5 / 0.0** |
| C | 0.80 | 128 | `[0.799, 0.801]` | 5.43 | **0.3 / 99.7 / 0.0** | 69.77 | **0.2 / 99.8 / 0.0** |
| V | 0.20 | 32 | `[0.194, 0.205]` | 0.19 | **94.2 / 5.0 / 0.8** | 8.69 | **64.9 / 34.7 / 0.4** |
| V | 0.20 | 128 | `[0.194, 0.203]` | 0.10 | **89.2 / 9.5 / 1.3** | 7.18 | **58.4 / 40.9 / 0.7** |
| V | 0.50 | 32 | `[0.484, 0.511]` | 1.95 | 47.9 / 51.6 / 0.5 | 67.01 | 35.9 / 63.9 / 0.2 |
| V | 0.50 | 128 | `[0.485, 0.507]` | 1.54 | 31.0 / 68.7 / 0.3 | 58.35 | 27.2 / 72.6 / 0.2 |
| V | 0.80 | 32 | `[0.775, 0.818]` | 50.78 | **75.1 / 24.5 / 0.4** | 1143.62 | **67.2 / 30.3 / 2.4** |
| V | 0.80 | 128 | `[0.776, 0.811]` | 32.19 | **60.7 / 38.7 / 0.5** | 809.84 | **52.6 / 45.2 / 2.2** |

### Paired `M - D` Loss-Difference Decomposition (`V/0.50` & `V/0.80`, `L = 32`)

| Held-out Cell | Median `lossM - lossD` | D Strictly Better | Fit / Seed / Int (%) |
| --- | --- | --- | --- |
| `heldout/V/0.50/1` | `+23.64%` | 32 / 32 | 39.2 / 18.6 / 42.2 |
| `heldout/V/0.50/2` | `+21.03%` | 32 / 32 | 45.7 / 22.7 / 31.7 |
| `heldout/V/0.50/3` | `+24.85%` | 32 / 32 | 9.6 / 63.0 / 27.4 |
| `heldout/V/0.80/1` | `+18.32%` | 28 / 32 | 63.7 / 7.8 / 28.5 |
| `heldout/V/0.80/2` | `+19.70%` | 30 / 32 | 42.4 / 3.2 / 54.4 |
| `heldout/V/0.80/3` | `+2.11%` | 18 / 32 | 74.5 / 22.0 / 3.5 |

### Focused View on the 3 Historically Failing Cells

| Cell | Measured `p50` / `p95` (ms) | Nominal D Pass (L3, F9) | `L=32` D `p50` Range (ms) | `L=32` D `p95` Range (ms) | `L=32` / `L=128` Pass | Dominant Share (`L=32`) |
| --- | --- | --- | --- | --- | --- | --- |
| `heldout/C/0.80/2` | `52.046` / `171.584` | 9/12 (1, 8) — 3 `P50` | `[56.563, 63.685]` | `[173.502, 198.056]` | 8/32 · 8/32 | **Seed** (`99.4%` p50, `99.5%` p95) |
| `heldout/V/0.20/1` | `24.071` / `75.065` | 11/12 (2, 9) — 1 `P95` | `[23.320, 24.898]` | `[61.474, 72.805]` | 32/32 · 32/32 | **Fit** (`94.2%` p50, `64.9%` p95) |
| `heldout/V/0.80/3` | `61.307` / `213.588` | 8/12 (2, 6) — 4 `P95`, 1 `P50` | `[56.476, 84.879]` | `[197.346, 321.796]` | 17/32 · 13/32 | **Fit** (`75.1%` p50, `67.2%` p95) + **Seed** (`24.5–30.3%`) |

*(These 8×4 ranges are strictly finite-grid exploratory summaries, not calibrated coverage intervals.)*

---

## 4. Phase C — Timing-Residual Analysis (All 20 Frozen `campaign-r2` Captures)

Across all 20 captures, `maxAbsHoldOverheadMeanMs === 0` (exact app + stub accounting, zero double-counting or unattributed hold overhead). `causalClaim: "NONE_DESCRIPTIVE_ONLY"`.

| Cell | `n` | App Ov (ms) | Stub Ov (ms) | Disp Lag (ms) | Queue Wait (ms) | Lag-1 A / S | `Q1 → Q4` App Ov (ms) | `512` Blocks |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `fit/C` | 1,270 | 0.149 | 0.043 | 0.089 | 1.65 | -0.009 / -0.028 | 0.156 → 0.125 | INSUF (2) |
| `fit/V` | 1,317 | 0.075 | 0.042 | 0.084 | 2.72 | +0.001 / -0.007 | 0.063 → 0.081 | INSUF (2) |
| `heldout/C/0.20/1..3` | 1,642–1,701 | 0.108–0.140 | 0.036–0.042 | 0.078–0.089 | 2.99–3.63 | +0.010..+0.063 / -0.008..+0.014 | mixed | INSUF (3) |
| `heldout/C/0.50/1..3` | 4,130–4,202 | 0.071–0.093 | 0.034–0.043 | 0.060–0.074 | 12.41–12.77 | -0.008..+0.043 / -0.009..+0.088 | slight down | ELIG (8) |
| `heldout/C/0.80/1..3` | 6,613–6,850 | 0.063–0.074 | 0.025–0.033 | 0.048–0.057 | 45.18–51.51 | -0.011..+0.016 / +0.005..+0.046 | mixed | ELIG (12–13) |
| `heldout/V/0.20/1..3` | 1,622–1,701 | 0.053–0.064 | 0.048–0.050 | 0.077–0.091 | 4.89–5.35 | -0.018..+0.095 / -0.018..+0.058 | slight down / flat | INSUF (3) |
| `heldout/V/0.50/1..3` | 4,112–4,289 | 0.012–0.013 | 0.009–0.011 | 0.013–0.015 | 15.67–17.90 | -0.004..+0.004 / -0.008..-0.004 | slight down / flat | ELIG (8) |
| `heldout/V/0.80/1..3` | 6,598–6,673 | 0.010–0.011 | 0.008–0.009 | 0.011–0.014 | 57.85–66.20 | -0.003..+0.055 / -0.001..+0.003 | slight down / flat | ELIG (12–13) |

**Fit vs held-out descriptive deltas:**
- **Family C:** held-out mean app overshoot `0.093 ms` vs `fit/C` `0.149 ms` (`Δ = -0.057 ms`); stub overshoot `0.035 ms` vs `0.043 ms` (`Δ = -0.007 ms`).
- **Family V:** held-out mean app overshoot `0.027 ms` vs `fit/V` `0.075 ms` (`Δ = -0.048 ms`); stub overshoot `0.023 ms` vs `0.042 ms` (`Δ = -0.019 ms`).
- **Session/batch observation (non-causal):** A ~5× reduction in app/stub overshoot and dispatch lag appears between `heldout/V/0.20` (`heldout-2`) and `heldout/V/0.50..0.80` (`heldout-3`), matching the lower `timerP99` observed in `heldout-3`. Because batch/session, load, and time are confounded, no causal mechanism is inferred. While the per-request average overshoot shifts are small (`~0.05–0.08 ms` per request), comparing per-request averages against end-to-end latency spreads (`5–125 ms`) **cannot rule out timing drift**, because queueing at high utilization (`ρ = 0.80`) nonlinearly amplifies small service-time changes.

---

## 5. Answers to the 3 Research Questions & Probe Recommendation

1. **Fixed-fit public-seed variation (Phase A) & the three historical misses:**
   - **Constant service at 80% load (`heldout/C/0.80/2`):** Changing the simulation seed accounted for **> 99%** of finite-grid variation (`99.4%` p50, `99.5%` p95 at `L=32`). Only **8/32** combinations passed at each block length (`9/12` nominal D; fresh 8/9, legacy 1/3). More fitting samples alone are unlikely to resolve this case.
   - **Variable service at 80% load (`heldout/V/0.80/3`):** Measured `p95` was **213.59 ms**, below every nominal prediction (`222.20–302.05 ms`; `8/12` nominal D, fresh 6/9, legacy 2/3). The fitting sample accounted for **67.2%** of `p95` variation at `L=32` and **52.6%** at `L=128` (`u_eff: [0.775, 0.818]`, `p95: [197.35, 321.80] ms` at `L=32`). A larger, independently collected fitting sample is worth evaluating.
   - **Variable service at 20% load (`heldout/V/0.20/1`):** All **9/9** fresh nominal seeds and all **32/32** combinations at each block length passed (`11/12` nominal D; legacy 2/3). The original miss still counts under the registered rules.
2. **Fitting-only profile perturbation & interaction (Phase B):**
   - For **Family C**, `fit` contributes `< 1%` of `p50`/`p95` finite-grid variation at `ρ = 0.50` and `0.80`; **> 99%** is `seed` variance (`u_eff` stays inside `[0.799, 0.801]`).
   - For **Family V**, fitting-only resampling (`n = 1,217` samples) dominates at `ρ = 0.20` (`64.9–94.2%` fit at `L=32`) and `ρ = 0.80` (`67.2–75.1%` fit at `L=32`), while `seed` still contributes `24.5–30.3%` at `ρ = 0.80`. Interaction is modest (`0.0–2.4%`) on raw metrics, though larger on paired `M - D` loss differences.
3. **Timing-residual variation & deferred physical drift probes (Phase C — revised):** Mean service overshoot shifted slightly downward between fit and later held-out captures (`-0.048` to `-0.057 ms` app, `-0.007` to `-0.019 ms` stub), with an observable step at the `heldout-2` → `heldout-3` batch boundary. Those small average shifts make the standalone 6-probe (`26m 30s`) physical drift campaign a **lower priority / deferred** (`authorizedProbes: 0`), **not ruled out**: comparing per-request averages against end-to-end latency spreads cannot rule out timing drift because queueing can amplify small service-time changes, and the original capture order confounds timing with load and session effects. Any follow-up confirmatory design should interleave family and load across batches to separate session position from load/family effects. See `docs/REGION-LAB-CALIBRATION-CONFIRMATORY-DESIGN-R1.md`.
