# STRESSFORGE — Region Lab Calibration Confirmatory Stage 5D Final Evaluation R1

**Date:** 2026-12-30  
**Study:** `confirmatory-r3` (`packetId: rl-sv-confirmatory-r1-p14`, `packetSha256: 8e755d51f9c9f36f131c894cb2350ba30cfd77c84722d30549406dec7ee42db0`)  
**Evaluator:** Unmodified frozen `r1.4/evaluator.mjs` (`evaluateConfirmatoryPrimary` + `evaluateConfirmatoryDiagnostics`), read-only  
**Immutability:** `confirmatoryR3Untouched: true` (`353` files, identical recursive SHA-256 tree before & after evaluation)  
**Promotion status:** **`releaseAccepted: false`**, **`productionCalibrated: false`**

---

## 1. Registered Primary Confirmatory Verdict
| Field | Value |
|---|---|
| `studyComplete` | **`true`** (`7/7` authoritative batches verified) |
| `all26EngineeringValid` | **`true`** (`26/26` fresh captures: `8` fit + `18` held-out) |
| `distinctPrimaryRecordsValidCount` | **`36/36`** (`fit-4x-pooled` × `{C,V}` × `{0.20,0.50,0.80}` × `{M,D}` × `3` primary seeds) |
| `coverage.all252Succeeded` | **`true`** (`252/252` offline predictions `SUCCESS`, `0` errors) |
| **`candidateDPassCount / totalCandidateDChecks`** | **`51 / 54`** (registered gate requires `54 / 54`) |
| **`valueDecision`** | **`INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED`** |
| **`V (ρ=0.50, 0.80)` median p95 relative error (`M` → `D`)** | **`29.23%` → `4.90%`** (**`83.25%` relative reduction**) |
| **`confirmatoryNumericalAccepted`** | **`false`** (strict `54/54` gate enforced, zero rule changes) |
| **`releaseAccepted` / `productionCalibrated`** | **`false` / `false`** |

### Exact 3 primary check misses (all at `ρ = 0.80`, each on a single seed)
1. `heldout/C/0.80/1` · seed `2371402243` · **`P95`** *(constant-control parity holds: `C/M === C/D`, both `2/3`)*
2. `heldout/C/0.80/3` · seed `2371402243` · **`P95`** *(constant-control parity holds: `C/M === C/D`, both `2/3`)*
3. `heldout/V/0.80/3` · seed `511051075` · **`P50`** *(Candidate D passed `P95` here with `10.16%` error vs M's `29.95%`)*

---

## 2. Locked Fit Summary (Locked Before Held-Out Scoring)
| Family | Tier | Samples | App Mean (ms) | App SD (ms) | CV | Stub Mean (ms) | Total Mean (ms) | `fitHash` (prefix) |
|---|---|---:|---:|---:|---:|---:|---:|---|
| C | `fit-1x-seg1` | 1,172 | 20.0141 | 0.0599 | 0.0030 | 5.0055 | 25.0196 | `3c599f0c...` |
| C | `fit-2x-seg1-2` | 2,327 | 20.0134 | 0.0517 | 0.0026 | 5.0072 | 25.0206 | `faf920bc...` |
| C | **`fit-4x-pooled`** | **4,724** | **20.0139** | **0.0524** | **0.0026** | **5.0101** | **25.0240** | **`dbfaf3fd...`** |
| V | `fit-1x-seg1` | 1,248 | 19.6405 | 15.4032 | 0.7843 | 5.0067 | 24.6472 | `6f192e58...` |
| V | `fit-2x-seg1-2` | 2,448 | 19.9445 | 15.7537 | 0.7899 | 5.0071 | 24.9516 | `eff0821c...` |
| V | **`fit-4x-pooled`** | **4,793** | **19.8110** | **15.0761** | **0.7610** | **5.0083** | **24.8193** | **`4eaa8114...`** |

---

## 3. Per-Cell Held-Out Comparison (18 Cells; Median over 3 Primary Seeds)
| Cell | Meas p50 / p95 (ms) | M p50 / p95 (ms) | D p50 / p95 (ms) | M Pass | D Pass | p95 Rel Err M | p95 Rel Err D | D Fail |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| `heldout/C/0.20/1` | 25.03 / 45.06 | 25.05 / 46.92 | 25.05 / 46.92 | 3/3 | 3/3 | 4.13% | 4.13% | — |
| `heldout/C/0.20/2` | 25.03 / 44.83 | 25.05 / 46.92 | 25.05 / 46.92 | 3/3 | 3/3 | 4.67% | 4.67% | — |
| `heldout/C/0.20/3` | 25.02 / 46.90 | 25.05 / 46.92 | 25.05 / 46.92 | 3/3 | 3/3 | 0.06% | 0.06% | — |
| `heldout/C/0.50/1` | 25.37 / 72.58 | 25.23 / 73.11 | 25.23 / 73.11 | 3/3 | 3/3 | 1.16% | 1.16% | — |
| `heldout/C/0.50/2` | 25.13 / 73.73 | 25.23 / 73.11 | 25.23 / 73.11 | 3/3 | 3/3 | 2.70% | 2.70% | — |
| `heldout/C/0.50/3` | 26.80 / 81.76 | 25.23 / 73.11 | 25.23 / 73.11 | 3/3 | 3/3 | 10.59% | 10.59% | — |
| `heldout/C/0.80/1` | 58.66 / 197.28 | 53.16 / 177.92 | 53.16 / 177.92 | 2/3 | 2/3 | 9.81% | 9.81% | `2371402243:P95` |
| `heldout/C/0.80/2` | 53.81 / 188.81 | 53.16 / 177.92 | 53.16 / 177.92 | 3/3 | 3/3 | 5.76% | 5.76% | — |
| `heldout/C/0.80/3` | 58.45 / 200.26 | 53.16 / 177.92 | 53.16 / 177.92 | 2/3 | 2/3 | 11.15% | 11.15% | `2371402243:P95` |
| `heldout/V/0.20/1` | 23.97 / 72.42 | 24.82 / 46.62 | 23.42 / 63.18 | 0/3 | 3/3 | 35.62% | 12.76% | — |
| `heldout/V/0.20/2` | 24.06 / 71.85 | 24.82 / 46.62 | 23.42 / 63.18 | 0/3 | 3/3 | 35.11% | 12.07% | — |
| `heldout/V/0.20/3` | 23.65 / 69.80 | 24.82 / 46.62 | 23.42 / 63.18 | 0/3 | 3/3 | 33.21% | 9.48% | — |
| `heldout/V/0.50/1` | 30.67 / 102.18 | 24.82 / 72.84 | 31.29 / 105.82 | 0/3 | 3/3 | 28.71% | 3.57% | — |
| `heldout/V/0.50/2` | 31.49 / 109.84 | 24.82 / 72.84 | 31.29 / 105.82 | 0/3 | 3/3 | 33.69% | 3.66% | — |
| `heldout/V/0.50/3` | 31.86 / 110.44 | 24.82 / 72.84 | 31.29 / 105.82 | 0/3 | 3/3 | 34.05% | 4.18% | — |
| `heldout/V/0.80/1` | 64.07 / 223.93 | 52.56 / 175.93 | 63.66 / 225.63 | 1/3 | 3/3 | 21.44% | 0.76% | — |
| `heldout/V/0.80/2` | 66.23 / 242.73 | 52.56 / 175.93 | 63.66 / 225.63 | 0/3 | 3/3 | 27.52% | 7.05% | — |
| `heldout/V/0.80/3` | 72.81 / 251.14 | 52.56 / 175.93 | 63.66 / 225.63 | 0/3 | 2/3 | 29.95% | 10.16% | `511051075:P50` |

---

## 4. Non-Overriding Secondary Diagnostics (`diagnosticOnly: true`, `canOverridePrimary: false`)

### 15-seed panel stability (`18` cells × `15` seeds = `270` checks)
- **Candidate D:** **`258 / 270` (`95.6%`)** vs **Candidate M:** **`145 / 270` (`53.7%`)**
  - `C/0.20`: M `45/45`, D `45/45`
  - `C/0.50`: M `45/45`, D `45/45`
  - `C/0.80`: M `40/45`, D `40/45`
  - `V/0.20`: M `0/45`, D `45/45`
  - `V/0.50`: M `0/45`, D `45/45`
  - `V/0.80`: M `15/45`, D `38/45`

### Fit-tier ablation (`18` cells × `3` primary seeds = `54` checks per tier)
| Tier | M Pass | D Pass | V(0.50,0.80) p95 Err M | V(0.50,0.80) p95 Err D | Rel Reduction |
|---|---:|---:|---:|---:|---:|
| `fit-1x-seg1` | 25/54 | 51/54 | 30.71% | 5.24% | 82.93% |
| `fit-2x-seg1-2` | 26/54 | 51/54 | 27.76% | 4.32% | 84.42% |
| `fit-4x-pooled` | 26/54 | 51/54 | 29.23% | 4.90% | 83.25% |

### Timing-residual audit
Computed across all `26/26` fresh physical captures (`timingResidualCaptureCount: 26`, descriptive only, stored in full inside `final-evaluation-result.json`).

---

## 5. Artifact SHA-256 Manifest
- `docs/audit/region-lab-calibration-confirmatory-stage5d-eval-r1/run-stage5d-eval.mjs`: `e2e479f75082d324abc545c345da720ed16738e658f60d13193bfead76967b12`
- `docs/audit/region-lab-calibration-confirmatory-stage5d-eval-r1/final-evaluation-result.json`: `46be798f23ae44615116ec600b92843785f26fa510a6bf3a1db8653622d8b2cc`
- `final-evaluation.proposal.json` (input): `2ed612f95a9cbc6b2bbefff4b3a136dad7ecdac52dbea5ac3e2cd2761afe848f`
- `storeRecordsHash`: `3c74499b3a6e5d4e6a077d20b0fd95b6be82b10d1aa29b7014d6fafa58ea566a`
- `planIdentityHash`: `4842ee883919a92289bea735b7459f488763ecd512d667489b66dbc6cfbd074e`
- `confirmatory-r3` recursive snapshot: `353` files, **100% unchanged** before & after evaluation.

---

## 6. Interpretation & Governance
Under the pre-registered `54/54` rule, **`confirmatory-r3` does NOT pass `confirmatoryNumericalAccepted`** (`51/54`, missing `P95` on `C/0.80/1` and `C/0.80/3` for single seed `2371402243` and `P50` on `V/0.80/3` for single seed `511051075`). At the same time, it **strongly demonstrates the registered value claim** (`INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED`: **`83.25%` relative reduction** in high-load variable-service p95 error, **`258/270` vs `145/270`** on the 15-seed panel, and consistent **`51/54` / `82.9–84.4%`** across `1x`/`2x`/`4x` fit tiers). No threshold was weakened, no historical evidence was rewritten, and `releaseAccepted` / `productionCalibrated` remain strictly **`false`**.
