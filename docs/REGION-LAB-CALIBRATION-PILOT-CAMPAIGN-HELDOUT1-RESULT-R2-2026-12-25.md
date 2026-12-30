# Region Lab Calibration Campaign `r2` Batch `heldout-1` Result — PASS (`8/20` Campaign Cells Complete)

**Date:** 2026-12-25  
**Status:** `PASS` (`attemptConsumed: true`, `automaticRetry: false`, `releaseAccepted: false`, `productionCalibrated: false`)  
**Packet:** `rl-sv-p1-campaign-r2` (`e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6`)  
**Run ID:** `campaign-r2-20261225T094536Z`  
**Total Duration:** `1,293,061.474 ms` (`21m 34s`)

## 1. Host, Containment, & Cleanup Summary

| Metric | Value | Gate |
| --- | --- | --- |
| `prelaunchAvailableMiB` | `2569.441` | `>= 2048` PASS |
| `minDuringAvailableMiB` | `2346.746` | `>= 1536` PASS |
| `logicalCpus` | `12` | `>= 4` PASS |
| `acStatus` | `Online` | `Online` PASS |
| `limitsFlags` | `0x2308` (`256 MiB`, `ActiveProcessLimit=2`) | exact match PASS |
| `peakJobCommitBytes` | `3,690,496–3,702,784` (`3.52–3.53 MiB`) | `<= 256 MiB` PASS |
| `activeAfter` / `pidsAfter` | `0` / `0` (all 6 cells) | `0` / `0` PASS |
| `tempDirectoryRemoved` (`heldout-1`) | `true` (`heldout1TempDirAbsent: true`) | PASS |
| `totalRunMiB` (8/20 cells) | `15.557 MiB` | `<= 64 MiB` PASS |

## 2. Per-Cell Physical Metrics (`15,806/15,806` Successes, `failures: []`)

| Cell | Successes | Throughput (rps) | `p50` (ms) | `p95` (ms) | `timerP99` / `timerMax` (ms) | Handshake RTT (ms) | `maxMonitorGap` (ms) | `captureHash` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `heldout/C/0.20/1` | `1494/1494` | `7.905` | `25.042` | `46.256` | `1.357` / `8.299` | `2.202` | `616` | `bbbc6cdb...` |
| `heldout/C/0.20/2` | `1488/1488` | `7.873` | `25.044` | `47.862` | `1.502` / `5.846` | `0.076` | `613` | `c6a1cb6c...` |
| `heldout/C/0.20/3` | `1519/1519` | `8.037` | `25.038` | `47.360` | `1.364` / `8.838` | `0.079` | `605` | `da60f047...` |
| `heldout/C/0.50/1` | `3750/3750` | `19.841` | `26.231` | `76.468` | `1.219` / `7.989` | `0.079` | `620` | `b0312a8d...` |
| `heldout/C/0.50/2` | `3830/3830` | `20.265` | `26.986` | `75.892` | `1.113` / `7.927` | `0.165` | `589` | `b7b07dc2...` |
| `heldout/C/0.50/3` | `3725/3725` | `19.709` | `26.986` | `78.517` | `1.327` / `7.818` | `0.075` | `615` | `7a811db8...` |

All 6 cells: `failed: 0`, `unresolved: 0`, `failures: []`, `exitCode: 0`.

## 3. Artifact Size Projection Note (Important for `heldout-3`)

Measured total `runs/campaign-r2-20261225T094536Z` size after `8/20` cells: **`15.557 MiB`** (`~783.5 bytes/root` marginal slope, slightly higher on `V`-family floats: `fit_V` `889.3 bytes/root` vs `fit_C` `845.3 bytes/root`).
- Projected cumulative after `heldout-2` (`14/20` cells): **`~34.6 MiB`** (safe under `64 MiB`).
- Projected cumulative after `heldout-3` (`20/20` cells): **`~59.2–62.0 MiB`** (**tight under the `64 MiB` cap**; `Run-CalibrationCampaign-r2.ps1` checks total `runDir` size during each cell).

## 4. Post-Run Preservation Check

- `packetShaMatch`: `true` (`e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6`)
- `protectedFilesVerified`: `224/224` (`protectedFilesFailed: []`)
- `r1` evidence intact: `r1PacketIntact: true`, `r1AttemptIntact: true`, `r1ResultIntact: true`
- `v5DllIntact`: `true`, `v6DllIntact`: `true`, `v6CopiedToNative`: `false`
- `heldout1TempDirAbsent`: `true`

## 5. Next Step — Separate Owner Authorization

### Option A — Batch `heldout-2` only (~21.5 min)
> I authorize updating `approval.campaign.json` for packet `rl-sv-p1-campaign-r2` (`e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6`) to execute **batch `heldout-2` only** against run `campaign-r2-20261225T094536Z` (`authorizedBatches: ["fit", "heldout-1", "heldout-2"]`, `attemptsAuthorized: 3`, one attempt per batch, `automaticRetry: false`) under all unchanged V6/RAM/CPU/AC/monitor/300000-ms/64-MiB gates. I understand failures after `attempt.heldout-2.json` is created consume that batch attempt and `productionCalibrated` stays `false`.

### Option B — Both remaining batches (`heldout-2` and `heldout-3`, ~43 min total)
> I authorize updating `approval.campaign.json` for packet `rl-sv-p1-campaign-r2` (`e1f8e00855f6adecd53b01d238b3fb881572691eb65490f16931378560c6f2d6`) to execute **batches `heldout-2` and `heldout-3` sequentially** against run `campaign-r2-20261225T094536Z` (`authorizedBatches: ["fit", "heldout-1", "heldout-2", "heldout-3"]`, `attemptsAuthorized: 4`, one attempt per batch, `automaticRetry: false`) under all unchanged V6/RAM/CPU/AC/monitor/300000-ms/64-MiB gates. I understand failures after each `attempt.<batch>.json` is created consume that batch attempt, no V5 overwrite or native copy is permitted, and `productionCalibrated` stays `false`.
