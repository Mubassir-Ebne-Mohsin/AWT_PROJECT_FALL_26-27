# Region Lab Service-Variability Calibration Campaign `r2` — Final 20-Cell Result

**Date:** 2026-12-25  
**Packet:** `rl-sv-p1-campaign-r2` (`e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6`)  
**Run ID:** `campaign-r2-20261225T094536Z`  
**`campaign-report.json` File SHA-256:** `cb3395f6a390a07fdc184d826299659fb55e8062d8b5ad081095d6e9a34abbdc`  
**`reportHash`:** `d7677df56e18e2796005ec6be6e5c23e9b64146a0d380fe8e5949b7aa0a0a87a`

## 1. Executive Verdict

| Status Field | Result | Notes |
| --- | --- | --- |
| `totalCells` | **`20/20`** | 2 fitting (`fit/C`, `fit/V`) + 18 held-out |
| `totalPredictions` | **`108`** | Real unchanged `v2/regional-engine-v2.ts` (`3` seeds × `2` candidates × `18` cells) |
| **`engineeringValid`** | **`true`** | `engineeringFailures: []` across all 20 physical cells |
| **`valueDecision`** | **`INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED`** | **`candidateDImprovedOverM: true`** |
| Mean median `p95` error (`M` vs `D`) | **`21.80%` → `6.06%`** | **`72.2%` relative reduction** (`0.72189`, far above `20%` gate) |
| **`numericalAccepted`** | **`false`** | `15/18` cells passed all 3 seeds (`50/54` = `92.6%` individual `D` seed checks vs `28/54` = `51.9%` for `M`); 3 cells missed by 1–2 seeds |
| `releaseAccepted` | **`false`** | Kept separate by design |
| `productionCalibrated` | **`false`** | No production profile auto-promoted |

## 2. 4-Batch Physical Execution Summary (~73.6 min total)

| Batch | Cells | Status | Duration | Prelaunch / Min RAM (MiB) | Cleanup |
| --- | --- | --- | --- | --- | --- |
| `fit` | 2 (`fit/C`, `fit/V`) | `PASS` | `8m 53s` | `2643.961` / `2342.238` | `tempDirectoryRemoved: true` |
| `heldout-1` | 6 (`C/0.20`, `C/0.50`) | `PASS` | `21m 33s` | `2569.441` / `2346.746` | `tempDirectoryRemoved: true` |
| `heldout-2` | 6 (`C/0.80`, `V/0.20`) | `PASS` | `21m 36s` | `2563.070` / `2270.750` | `tempDirectoryRemoved: true` |
| `heldout-3` (standalone PS5.1) | 6 (`V/0.50`, `V/0.80`) | `PASS` | `22m 11s` | `3174.465` / `3077.828` | `tempDirectoryRemoved: true` |

- **Final artifact size:** **`61.023 MiB`** (`63,986,934` bytes) / `64.00 MiB` cap (**`2.98 MiB` headroom**).
- **Frozen fits:** `fit-C.json` (`c04a6fe3...`, `mean: 20.151 ms`, `cv: 0.0320`, `stub: 5.043 ms`, `total/hold: 25.195 ms`); `fit-V.json` (`0e546211...`, `mean: 20.236 ms`, `cv: 0.7243`, `stub: 5.043 ms`, `total/hold: 25.279 ms`).
- **V6 Win32 Job containment:** `0x2308`, `256 MiB`, `ActiveProcessLimit=2`, peak commit `3.52–3.53 MiB`, `activeAfter: 0`, `pidsAfter: 0` across all 20 cells.

## 3. Final Batch `heldout-3` Physical Metrics (`29,411/29,411` Successes, `failures: []`)

| Cell | Successes | Throughput (rps) | `p50` (ms) | `p95` (ms) | `timerP99` / `timerMax` (ms) | Handshake RTT (ms) | `maxMonitorGap` (ms) | `captureHash` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `heldout/V/0.50/1` | `3730/3730` | `19.632` | `30.311` | `107.044` | `0.172` / `1.140` | `24.038` | `595` | `7c6ad13a...` |
| `heldout/V/0.50/2` | `3765/3765` | `19.816` | `31.250` | `103.356` | `0.198` / `2.805` | `0.076` | `576` | `61dc93f0...` |
| `heldout/V/0.50/3` | `3843/3843` | `20.226` | `32.393` | `112.627` | `0.169` / `1.078` | `0.079` | `584` | `546a2564...` |
| `heldout/V/0.80/1` | `6008/6008` | `31.621` | `62.202` | `243.823` | `0.126` / `1.119` | `0.071` | `590` | `3f38e906...` |
| `heldout/V/0.80/2` | `6058/6058` | `31.884` | `67.197` | `262.864` | `0.133` / `1.251` | `0.075` | `586` | `91d1cd17...` |
| `heldout/V/0.80/3` | `6007/6007` | `31.616` | `61.307` | `213.588` | `0.166` / `8.472` | `0.074` | `584` | `4d4ae36f...` |

## 4. Full 18-Cell Held-Out Comparison (`M` Mean-Only vs `D` Distribution)

| Cell | Measured `p50` / `p95` (ms) | `rps` | `M` Seeds | `D` Seeds | `M` Med `p95` Err | `D` Med `p95` Err | `D` Fail Reasons |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `heldout/C/0.20/1` | `25.04` / `46.26` | `7.905` | `PASS/PASS/PASS` | `PASS/PASS/PASS` | `1.44%` | `1.44%` | — |
| `heldout/C/0.20/2` | `25.04` / `47.86` | `7.873` | `PASS/PASS/PASS` | `PASS/PASS/PASS` | `1.97%` | `1.97%` | — |
| `heldout/C/0.20/3` | `25.04` / `47.36` | `8.037` | `PASS/PASS/PASS` | `PASS/PASS/PASS` | `0.93%` | `0.93%` | — |
| `heldout/C/0.50/1` | `26.23` / `76.47` | `19.841` | `PASS/PASS/PASS` | `PASS/PASS/PASS` | `1.46%` | `1.46%` | — |
| `heldout/C/0.50/2` | `26.99` / `75.89` | `20.265` | `PASS/PASS/PASS` | `PASS/PASS/PASS` | `1.46%` | `1.46%` | — |
| `heldout/C/0.50/3` | `26.99` / `78.52` | `19.709` | `PASS/PASS/PASS` | `PASS/PASS/PASS` | `1.94%` | `1.94%` | — |
| `heldout/C/0.80/1` | `55.78` / `188.34` | `32.608` | `PASS/PASS/PASS` | `PASS/PASS/PASS` | `6.72%` | `6.72%` | — |
| `heldout/C/0.80/2` | `52.05` / `171.58` | `31.444` | `PASS/FAIL/FAIL` | `PASS/FAIL/FAIL` | `17.14%` | `17.14%` | `P50` |
| `heldout/C/0.80/3` | `54.71` / `181.18` | `31.899` | `PASS/PASS/PASS` | `PASS/PASS/PASS` | `10.94%` | `10.94%` | — |
| `heldout/V/0.20/1` | `24.07` / `75.06` | `8.032` | `FAIL/FAIL/FAIL` | `PASS/FAIL/PASS` | `37.32%` | `13.81%` | `P95` |
| `heldout/V/0.20/2` | `23.46` / `71.65` | `7.695` | `FAIL/FAIL/FAIL` | `PASS/PASS/PASS` | `34.33%` | `9.70%` | — |
| `heldout/V/0.20/3` | `23.83` / `70.80` | `8.095` | `FAIL/FAIL/FAIL` | `PASS/PASS/PASS` | `33.55%` | `8.62%` | — |
| `heldout/V/0.50/1` | `30.31` / `107.04` | `19.632` | `FAIL/FAIL/FAIL` | `PASS/PASS/PASS` | `27.88%` | `3.01%` | — |
| `heldout/V/0.50/2` | `31.25` / `103.36` | `19.816` | `FAIL/FAIL/FAIL` | `PASS/PASS/PASS` | `25.31%` | `1.74%` | — |
| `heldout/V/0.50/3` | `32.39` / `112.63` | `20.226` | `FAIL/FAIL/FAIL` | `PASS/PASS/PASS` | `31.46%` | `7.81%` | — |
| `heldout/V/0.80/1` | `62.20` / `243.82` | `31.621` | `PASS/PASS/FAIL` | `PASS/PASS/PASS` | `17.28%` | `2.32%` | — |
| `heldout/V/0.80/2` | `67.20` / `262.86` | `31.884` | `FAIL/FAIL/FAIL` | `PASS/PASS/PASS` | `23.27%` | `6.85%` | — |
| `heldout/V/0.80/3` | `61.31` / `213.59` | `31.616` | `PASS/PASS/PASS` | `PASS/FAIL/PASS` | `5.57%` | `14.64%` | `P95` |

### Key Scientific Takeaway
- **Constant-service parity (`heldout/C/*`):** `M` and `D` matched identically across all 27 seed checks (`1–2%` error at `ρ = 0.20/0.50`; natural sampling variance at `ρ = 0.80`).
- **Variable-service improvement (`heldout/V/*`):** Candidate `M` (mean-only) failed **22/27** seed checks with `25–37%` `p95` error across `ρ = 0.20/0.50`. Candidate `D` (fitted lognormal) passed **25/27** seed checks (`92.6%` across all 18 cells) and cut high-load (`0.50/0.80`) mean median `p95` error from **`21.80%` to `6.06%`** — a **`72.2%` reduction**.
- **Strict honesty preserved:** Because 3/18 cells missed the strict all-3-seed gate (`heldout/C/0.80/2` `P50`, `heldout/V/0.20/1` `P95`, `heldout/V/0.80/3` `P95`), `numericalAccepted` remains `false`, `releaseAccepted` remains `false`, and `productionCalibrated` remains `false` under the pre-registered rules.

## 5. Post-Run Preservation Check

- `packetShaMatch`: `true` (`e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6`)
- `protectedFilesVerified`: **`224/224`** (`protectedFilesFailed: []`)
- `r1` evidence intact: `r1PacketIntact: true`, `r1AttemptIntact: true`, `r1ResultIntact: true`
- `v5DllIntact`: `true`, `v6DllIntact`: `true`, `v6CopiedToNative`: `false`
- `heldout3TempDirAbsent`: `true`

## 6. Next Owner Choices
1. **Commit & push** the complete `campaign-r1` + `campaign-r2` code, reports, and verified audit checkpoint (note: `runs/` is `61 MiB`, so confirm whether to commit raw `runs/` or only summaries/hashes/scripts).
2. **Decision on strict `numericalAccepted`:** Either retain the pilot as **`engineeringValid: true` + `INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED` (`72.2%` error cut) / `numericalAccepted: false`**, or pre-register a separate follow-up campaign with longer observation windows (reducing Poisson sampling noise at `ρ = 0.80`).
